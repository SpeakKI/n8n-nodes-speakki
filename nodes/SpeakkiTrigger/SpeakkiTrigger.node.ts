import type {
	IDataObject,
	IHookFunctions,
	INodeType,
	INodeTypeDescription,
	IWebhookFunctions,
	IWebhookResponseData,
} from 'n8n-workflow';
import { NodeConnectionTypes } from 'n8n-workflow';

import { getWebhookAssistants } from '../shared/methods';
import { CALL_STARTING_EVENT, SPEAKKI_EVENTS } from './events';
import { verifyWebhookSignature } from './signature';
import {
	checkWebhookExists,
	createSpeakkiWebhook,
	deleteSpeakkiWebhook,
	type SpeakkiWebhookStaticData,
} from './webhookLifecycle';

/** Respond with the last node only when call.starting is selected. */
const RESPOND_WITH_LAST_NODE = `$parameter["respond"] === "lastNode" && ($parameter["events"] || []).includes("${CALL_STARTING_EVENT}")`;

function firstHeader(value: string | string[] | undefined): string | undefined {
	return Array.isArray(value) ? value[0] : value;
}

export class SpeakkiTrigger implements INodeType {
	description: INodeTypeDescription = {
		displayName: 'SpeakKI Trigger',
		name: 'speakkiTrigger',
		icon: { light: 'file:../../icons/speakki.svg', dark: 'file:../../icons/speakki.dark.svg' },
		group: ['trigger'],
		version: 1,
		subtitle: '={{($parameter["events"] || []).join(", ")}}',
		description:
			'Starts the workflow when calls, appointments or WhatsApp messages happen in SpeakKI',
		defaults: {
			name: 'SpeakKI Trigger',
		},
		inputs: [],
		outputs: [NodeConnectionTypes.Main],
		credentials: [
			{
				name: 'speakkiApi',
				required: true,
			},
		],
		webhooks: [
			{
				name: 'default',
				httpMethod: 'POST',
				path: 'webhook',
				responseMode: `={{${RESPOND_WITH_LAST_NODE} ? "lastNode" : "onReceived"}}`,
				responseData: `={{${RESPOND_WITH_LAST_NODE} ? "firstEntryJson" : "noData"}}`,
			},
		],
		properties: [
			{
				displayName: 'Events',
				name: 'events',
				type: 'multiOptions',
				required: true,
				default: [],
				options: SPEAKKI_EVENTS,
				description: 'The events that start the workflow',
			},
			{
				displayName:
					"SpeakKI waits for the response to 'Call Starting' before the call begins. Use a separate workflow for 'Call Starting' so other events do not slow it down.",
				name: 'callStartingMixedNotice',
				type: 'notice',
				default: '',
				displayOptions: {
					show: {
						events: [CALL_STARTING_EVENT],
					},
					hide: {
						events: [{ _cnd: { eq: CALL_STARTING_EVENT } }],
					},
				},
			},
			{
				displayName: 'Respond',
				name: 'respond',
				type: 'options',
				required: true,
				default: 'onReceived',
				options: [
					{
						name: 'Immediately',
						value: 'onReceived',
						description:
							'Answer with an empty 200 response right away. The call starts without extra data.',
					},
					{
						name: 'When Last Node Finishes',
						value: 'lastNode',
						description:
							'Answer with the JSON of the first item of the last node, for example variables, a greeting or an action to reject or forward the call',
					},
				],
				description: "How to answer SpeakKI's 'Call Starting' request",
				displayOptions: {
					show: {
						events: [CALL_STARTING_EVENT],
					},
				},
			},
			{
				displayName:
					'SpeakKI waits at most 4 seconds for the response. If the workflow is slower, fails or returns invalid data, the call starts normally without your data. See the README for the response format.',
				name: 'callStartingTimeoutNotice',
				type: 'notice',
				default: '',
				displayOptions: {
					show: {
						events: [CALL_STARTING_EVENT],
						respond: ['lastNode'],
					},
				},
			},
			{
				displayName:
					"'Call Starting' needs an API key with the scope 'calls:control'. SpeakKI ignores 'action' (reject or forward) until you allow call actions for this webhook once in the SpeakKI dashboard under Connections > Webhooks & API. SpeakKI remembers this for the workflow's production URL, so it stays on when n8n creates the webhook again, for example after deactivating and activating the workflow. Turning it off or deleting the webhook in the dashboard removes it. Calls can only be forwarded to German and Austrian numbers, never to special or emergency numbers.",
				name: 'callStartingActionsNotice',
				type: 'notice',
				default: '',
				displayOptions: {
					show: {
						events: [CALL_STARTING_EVENT],
					},
				},
			},
			{
				displayName: 'Options',
				name: 'options',
				type: 'collection',
				placeholder: 'Add Option',
				default: {},
				options: [
					{
						displayName: 'Assistant Names or IDs',
						name: 'assistantIds',
						type: 'multiOptions',
						default: [],
						typeOptions: {
							loadOptionsMethod: 'getWebhookAssistants',
						},
						description:
							'Only start the workflow for these assistants. Leave empty for all assistants. Choose from the list, or specify IDs using an <a href="https://docs.n8n.io/code/expressions/">expression</a>.',
					},
					{
						displayName: 'Verify Signature',
						name: 'verifySignature',
						type: 'boolean',
						default: true,
						description:
							'Whether to reject requests without a valid SpeakKI signature. Only turn this off for debugging.',
					},
				],
			},
		],
	};

	methods = {
		loadOptions: {
			getWebhookAssistants,
		},
	};

	webhookMethods = {
		default: {
			async checkExists(this: IHookFunctions): Promise<boolean> {
				return await checkWebhookExists(this);
			},
			async create(this: IHookFunctions): Promise<boolean> {
				return await createSpeakkiWebhook(this);
			},
			async delete(this: IHookFunctions): Promise<boolean> {
				return await deleteSpeakkiWebhook(this);
			},
		},
	};

	async webhook(this: IWebhookFunctions): Promise<IWebhookResponseData> {
		const headers = this.getHeaderData();
		const webhookId = firstHeader(headers['webhook-id']);
		const options = this.getNodeParameter('options', {}) as { verifySignature?: boolean };

		if (options.verifySignature !== false) {
			const staticData = this.getWorkflowStaticData('node') as SpeakkiWebhookStaticData;
			const result = verifyWebhookSignature({
				secret: staticData.secret,
				webhookId,
				timestamp: firstHeader(headers['webhook-timestamp']),
				signature: firstHeader(headers['webhook-signature']),
				rawBody: this.getRequestObject().rawBody,
			});
			if (!result.valid) {
				this.logger.warn(`SpeakKI Trigger rejected a request: ${result.reason}`);
				const res = this.getResponseObject();
				res.status(401).json({ message: 'Invalid signature' });
				return { noWebhookResponse: true };
			}
		}

		const body = this.getBodyData();
		const events = this.getNodeParameter('events', []) as string[];
		// Every body carries `event`; the `speakki-event` header is the fallback.
		const event =
			typeof body.event === 'string' ? body.event : firstHeader(headers['speakki-event']);
		if (event === undefined || !events.includes(event)) {
			return {};
		}

		const item: IDataObject = { ...body, webhookId: webhookId ?? null };
		return {
			workflowData: [this.helpers.returnJsonArray(item)],
		};
	}
}
