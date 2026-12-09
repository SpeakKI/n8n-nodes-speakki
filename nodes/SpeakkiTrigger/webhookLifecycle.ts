import { randomUUID } from 'crypto';
import type { IDataObject, IHookFunctions } from 'n8n-workflow';
import { NodeOperationError } from 'n8n-workflow';

import {
	buildApiError,
	createWebhook,
	deleteWebhook,
	getWebhook,
	listWebhooks,
	type CreateWebhookBody,
	type SpeakkiWebhook,
} from '../shared/SpeakkiApi';
import { CALL_STARTING_EVENT } from './events';

/** What the trigger keeps in `getWorkflowStaticData('node')`. */
export interface SpeakkiWebhookStaticData extends IDataObject {
	webhookId?: string;
	secret?: string;
}

const WEBHOOK_NAME_MAX = 100;

interface DesiredSubscription {
	url: string;
	events: string[];
	agentIds: string[];
}

function sorted(values: string[]): string[] {
	return [...new Set(values)].sort();
}

function sameList(a: string[] | undefined, b: string[]): boolean {
	const left = sorted(a ?? []);
	return left.length === b.length && left.every((value, index) => value === b[index]);
}

function getStaticData(ctx: IHookFunctions): SpeakkiWebhookStaticData {
	return ctx.getWorkflowStaticData('node') as SpeakkiWebhookStaticData;
}

function clearStaticData(data: SpeakkiWebhookStaticData) {
	delete data.webhookId;
	delete data.secret;
}

function getDesiredSubscription(ctx: IHookFunctions): DesiredSubscription {
	const url = ctx.getNodeWebhookUrl('default');
	if (!url) {
		throw new NodeOperationError(ctx.getNode(), 'n8n could not determine the webhook URL', {
			description: 'Check that the WEBHOOK_URL of your n8n instance is set and reachable.',
		});
	}
	const events = sorted((ctx.getNodeParameter('events', []) as string[]).filter(Boolean));
	if (events.length === 0) {
		throw new NodeOperationError(ctx.getNode(), 'No events selected', {
			description: "Select at least one event in the 'Events' parameter.",
		});
	}
	const agentIds = sorted((ctx.getNodeParameter('options.assistantIds', []) as string[]).filter(Boolean));
	return { url, events, agentIds };
}

function matchesSubscription(webhook: SpeakkiWebhook, desired: DesiredSubscription): boolean {
	if (webhook.url !== desired.url) return false;
	if (!sameList(webhook.events, desired.events)) return false;
	if (desired.agentIds.length === 0) return webhook.allAssistants !== false;
	return webhook.allAssistants !== true && sameList(webhook.agentIds, desired.agentIds);
}

/**
 * Removes webhooks that point at this node's URL but are unknown to it, e.g.
 * after the static data was lost. Their signing secret cannot be recovered.
 */
async function removeOrphanedWebhooks(ctx: IHookFunctions, url: string) {
	let webhooks: SpeakkiWebhook[];
	try {
		webhooks = await listWebhooks(ctx);
	} catch (error) {
		ctx.logger.warn('Speakki Trigger could not list existing webhooks', { error });
		return;
	}
	for (const webhook of webhooks) {
		if (webhook.url === url && (webhook.source === undefined || webhook.source === 'n8n')) {
			await deleteWebhook(ctx, webhook.id);
		}
	}
}

/** `webhookMethods.default.checkExists` */
export async function checkWebhookExists(ctx: IHookFunctions): Promise<boolean> {
	const data = getStaticData(ctx);
	const desired = getDesiredSubscription(ctx);

	if (!data.webhookId) {
		await removeOrphanedWebhooks(ctx, desired.url);
		return false;
	}

	const webhook = await getWebhook(ctx, data.webhookId);
	if (webhook === null) {
		clearStaticData(data);
		return false;
	}

	// Without the secret, or with outdated settings, start over with a new webhook.
	if (!data.secret || !matchesSubscription(webhook, desired)) {
		await deleteWebhook(ctx, webhook.id);
		clearStaticData(data);
		return false;
	}

	return true;
}

/** `webhookMethods.default.create` */
export async function createSpeakkiWebhook(ctx: IHookFunctions): Promise<boolean> {
	const data = getStaticData(ctx);
	const desired = getDesiredSubscription(ctx);
	const workflow = ctx.getWorkflow();
	const workflowLabel = workflow.name ?? `workflow ${workflow.id ?? ''}`.trim();

	const body: CreateWebhookBody = {
		name: `n8n: ${workflowLabel}`.slice(0, WEBHOOK_NAME_MAX),
		url: desired.url,
		events: desired.events,
		allAssistants: desired.agentIds.length === 0,
		source: 'n8n',
	};
	if (desired.agentIds.length > 0) body.agentIds = desired.agentIds;

	const result = await createWebhook(ctx, body, randomUUID());
	if (result.conflict) {
		if (desired.events.includes(CALL_STARTING_EVENT)) {
			throw new NodeOperationError(
				ctx.getNode(),
				"Another webhook already receives 'Call Starting' for one of the selected assistants",
				{
					description:
						'Speakki sends call.starting to only one webhook per assistant. Deactivate the other workflow that listens to call.starting, or remove its webhook in the Speakki dashboard, then activate this workflow again.',
				},
			);
		}
		throw buildApiError(ctx.getNode(), result.statusCode, result.body);
	}

	const { webhook } = result;
	if (!webhook?.id || !webhook.secret) {
		throw new NodeOperationError(
			ctx.getNode(),
			'Speakki did not return the webhook ID and signing secret',
			{ description: 'Try to activate the workflow again. If it keeps happening, contact Speakki support.' },
		);
	}

	data.webhookId = webhook.id;
	data.secret = webhook.secret;
	return true;
}

/** `webhookMethods.default.delete` */
export async function deleteSpeakkiWebhook(ctx: IHookFunctions): Promise<boolean> {
	const data = getStaticData(ctx);
	if (data.webhookId) {
		try {
			await deleteWebhook(ctx, data.webhookId);
		} catch (error) {
			// Keep the ID so the next activation can find and replace the webhook.
			ctx.logger.error('Speakki Trigger could not delete its webhook', { error });
			return false;
		}
	}
	clearStaticData(data);
	return true;
}
