import { createHash } from 'crypto';
import type { IDataObject, IHookFunctions } from 'n8n-workflow';
import { NodeOperationError } from 'n8n-workflow';

import {
	CREDENTIAL_TYPE,
	createWebhook,
	deleteWebhook,
	getWebhook,
	listWebhooks,
	WEBHOOK_NAME_MAX,
	type CreateWebhookBody,
	type CreateWebhookResult,
	type DeleteWebhookOutcome,
	type SpeakkiWebhook,
} from '../shared/SpeakkiApi';

/** What the trigger keeps in `getWorkflowStaticData('node')`. */
export interface SpeakkiWebhookStaticData extends IDataObject {
	webhookId?: string;
	secret?: string;
}

export interface DesiredSubscription {
	url: string;
	events: string[];
	assistantIds: string[];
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
	const assistantIds = sorted(
		(ctx.getNodeParameter('options.assistantIds', []) as string[]).filter(Boolean),
	);
	return { url, events, assistantIds };
}

function matchesSubscription(webhook: SpeakkiWebhook, desired: DesiredSubscription): boolean {
	if (webhook.url !== desired.url) return false;
	if (!sameList(webhook.events, desired.events)) return false;
	if (desired.assistantIds.length === 0) return webhook.all_assistants === true;
	return webhook.all_assistants !== true && sameList(webhook.assistant_ids, desired.assistantIds);
}

/**
 * Idempotency-Key for `POST /v1/webhooks`: stable for this workflow, node,
 * API key and subscription. A retried activation therefore never creates a
 * second webhook.
 * - The subscription is part of the key because SpeakKI answers a repeated
 *   key with the webhook it created first; changed settings need a new key.
 * - The API key is part of it (only as input to the hash) because only the
 *   key that created a webhook may delete it. After switching the credential
 *   a replay would return a webhook this key cannot replace.
 */
export async function webhookIdempotencyKey(
	ctx: IHookFunctions,
	desired: DesiredSubscription,
): Promise<string> {
	const credentials = await ctx.getCredentials(CREDENTIAL_TYPE);
	const apiKey = typeof credentials.apiKey === 'string' ? credentials.apiKey : '';
	const workflowId = ctx.getWorkflow().id ?? '';
	const nodeId = ctx.getNode().id ?? ctx.getNode().name;
	const fingerprint = [
		workflowId,
		nodeId,
		createHash('sha256').update(apiKey).digest('hex'),
		desired.url,
		desired.events.join(','),
		desired.assistantIds.join(','),
	].join('|');
	return `n8n-${createHash('sha256').update(fingerprint).digest('hex')}`;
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
		ctx.logger.warn('SpeakKI Trigger could not list existing webhooks', { error });
		return;
	}
	for (const webhook of webhooks) {
		if (webhook.url === url && webhook.source === 'n8n') {
			const outcome = await deleteWebhook(ctx, webhook.id);
			warnIfRefused(ctx, outcome, webhook.id);
		}
	}
}

/** SpeakKI refused to delete a webhook that n8n may not manage. */
function warnIfRefused(ctx: IHookFunctions, outcome: DeleteWebhookOutcome, webhookId: string) {
	if (outcome === 'managed_in_dashboard') {
		ctx.logger.warn(
			'SpeakKI Trigger left a webhook alone that was created in the SpeakKI dashboard. Delete it there if it is no longer needed.',
			{ webhookId },
		);
	} else if (outcome === 'managed_by_other_key') {
		ctx.logger.warn(
			'SpeakKI Trigger could not delete a webhook that was created with a different SpeakKI API key. Delete it in the SpeakKI dashboard under Connections > Webhooks & API, otherwise SpeakKI keeps sending events to it.',
			{ webhookId },
		);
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

	// Without the secret, with outdated settings, or paused by SpeakKI after
	// failed deliveries, start over with a new webhook.
	if (!data.secret || !matchesSubscription(webhook, desired) || webhook.status === 'auto_paused') {
		const outcome = await deleteWebhook(ctx, webhook.id);
		warnIfRefused(ctx, outcome, webhook.id);
		clearStaticData(data);
		return false;
	}

	if (webhook.status === 'paused') {
		ctx.logger.warn(
			'The SpeakKI webhook of this trigger is paused in the SpeakKI dashboard. Turn it on there to receive events.',
		);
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
		url: desired.url,
		events: desired.events,
		name: `n8n: ${workflowLabel}`.slice(0, WEBHOOK_NAME_MAX),
		all_assistants: desired.assistantIds.length === 0,
		source: 'n8n',
	};
	if (desired.assistantIds.length > 0) body.assistant_ids = desired.assistantIds;

	// 409 conflict (call.starting taken) and 422 limit_reached throw a NodeApiError.
	const key = await webhookIdempotencyKey(ctx, desired);
	let result: CreateWebhookResult = await createWebhook(ctx, body, key);

	if (!result.created && result.webhook?.id) {
		// Replay of an earlier create: SpeakKI does not send the secret again.
		if (data.secret && data.webhookId === result.webhook.id) {
			return true;
		}
		// Without the secret the signature cannot be checked. Deleting frees the
		// key, so the second request creates a new webhook with a new secret.
		const outcome = await deleteWebhook(ctx, result.webhook.id);
		if (outcome === 'managed_in_dashboard' || outcome === 'managed_by_other_key') {
			throw new NodeOperationError(
				ctx.getNode(),
				'SpeakKI returned a webhook that n8n is not allowed to replace',
				{
					description:
						'The webhook was created in the SpeakKI dashboard or with a different API key. Delete it in the SpeakKI dashboard under Connections > Webhooks & API, then activate this workflow again.',
				},
			);
		}
		clearStaticData(data);
		result = await createWebhook(ctx, body, key);
	}

	const { webhook } = result;
	if (!result.created || !webhook?.id || !webhook.secret) {
		throw new NodeOperationError(
			ctx.getNode(),
			'SpeakKI did not return the webhook ID and signing secret',
			{
				description:
					'Try to activate the workflow again. If it keeps happening, contact SpeakKI support.',
			},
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
			const outcome = await deleteWebhook(ctx, data.webhookId);
			warnIfRefused(ctx, outcome, data.webhookId);
		} catch (error) {
			// Keep the ID so the next activation can find and replace the webhook.
			ctx.logger.error('SpeakKI Trigger could not delete its webhook', { error });
			return false;
		}
	}
	clearStaticData(data);
	return true;
}
