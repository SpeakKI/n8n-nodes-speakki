import type { IDataObject, IHttpRequestOptions } from 'n8n-workflow';
import { vi } from 'vitest';

export interface RecordedRequest {
	credentialType: string;
	options: IHttpRequestOptions;
}

export interface FakeResponse {
	statusCode: number;
	body?: unknown;
	headers?: IDataObject;
}

export type Handler = (request: IHttpRequestOptions) => FakeResponse;

export const NODE = {
	id: 'node-1',
	name: 'Speakki Trigger',
	type: 'n8n-nodes-speakki.speakkiTrigger',
	typeVersion: 1,
	position: [0, 0] as [number, number],
	parameters: {},
};

/** Minimal stand-in for the n8n function contexts used by the nodes. */
export function createContext(options: {
	handler: Handler;
	parameters?: IDataObject;
	staticData?: IDataObject;
	webhookUrl?: string;
	baseUrl?: string;
	apiKey?: string;
}) {
	const requests: RecordedRequest[] = [];
	const staticData: IDataObject = options.staticData ?? {};
	const parameters: IDataObject = options.parameters ?? {};

	const ctx = {
		getNode: () => NODE,
		getWorkflow: () => ({ id: 'wf-1', name: 'Lead routing', active: true }),
		getWorkflowStaticData: vi.fn(() => staticData),
		getNodeWebhookUrl: vi.fn(
			() => options.webhookUrl ?? 'https://n8n.example.com/webhook/abc/webhook',
		),
		getNodeParameter: vi.fn((name: string, fallback?: unknown) => {
			const value = name
				.split('.')
				.reduce<unknown>((current, key) => (current as IDataObject | undefined)?.[key], parameters);
			return value === undefined ? fallback : value;
		}),
		getCredentials: vi.fn(async () => ({
			apiKey: options.apiKey ?? 'test-key',
			baseUrl: options.baseUrl ?? 'https://api.speakki.test/',
		})),
		logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn(), debug: vi.fn() },
		helpers: {
			httpRequestWithAuthentication: vi.fn(
				async (credentialType: string, requestOptions: IHttpRequestOptions) => {
					requests.push({ credentialType, options: requestOptions });
					const response = options.handler(requestOptions);
					return { headers: {}, statusMessage: '', ...response };
				},
			),
		},
	};

	return { ctx, requests, staticData };
}

/** A webhook object as `GET /v1/webhooks/:id` returns it. */
export function webhookObject(fields: IDataObject): IDataObject {
	return {
		name: 'n8n: test',
		events: [],
		all_assistants: true,
		assistant_ids: [],
		source: 'n8n',
		enabled: true,
		status: 'active',
		created_at: '2026-12-09T10:00:00.000Z',
		last_delivery_at: null,
		last_delivery_ok: null,
		last_delivery_status: null,
		...fields,
	};
}

/**
 * In-memory Speakki webhook API. Like the real one, a repeated
 * Idempotency-Key returns the existing webhook with 200 and without secret,
 * as long as that webhook exists.
 */
export function createWebhookServer(initial: IDataObject[] = []) {
	const webhooks = new Map<string, IDataObject>(
		initial.map((w) => [w.id as string, webhookObject(w)]),
	);
	const keys = new Map<string, string>();
	let counter = 0;
	let createResponse: FakeResponse | undefined;
	let deleteResponse: FakeResponse | undefined;

	const handler: Handler = (request) => {
		const path = request.url;
		const method = request.method ?? 'GET';
		if (path === '/v1/webhooks' && method === 'GET') {
			return { statusCode: 200, body: { data: [...webhooks.values()] } };
		}
		if (path === '/v1/webhooks' && method === 'POST') {
			if (createResponse) return createResponse;
			const key = (request.headers as IDataObject | undefined)?.['Idempotency-Key'] as
				| string
				| undefined;
			const replayId = key ? keys.get(key) : undefined;
			if (replayId && webhooks.has(replayId)) {
				return { statusCode: 200, body: webhooks.get(replayId) };
			}
			counter += 1;
			const body = request.body as IDataObject;
			const webhook = webhookObject({
				id: `wh_${counter}`,
				name: body.name,
				url: body.url,
				events: body.events,
				all_assistants: body.all_assistants ?? !body.assistant_ids,
				assistant_ids: body.assistant_ids ?? [],
				source: body.source,
			});
			webhooks.set(webhook.id as string, webhook);
			if (key) keys.set(key, webhook.id as string);
			return {
				statusCode: 201,
				body: {
					...webhook,
					secret: `whsec_${Buffer.from(`secret-${counter}`).toString('base64')}`,
				},
			};
		}
		const match = /^\/v1\/webhooks\/([^/]+)$/.exec(path);
		if (match) {
			const id = decodeURIComponent(match[1]);
			if (method === 'GET') {
				const webhook = webhooks.get(id);
				return webhook ? { statusCode: 200, body: webhook } : notFound();
			}
			if (method === 'DELETE') {
				if (deleteResponse) return deleteResponse;
				const existing = webhooks.get(id);
				if (existing?.createdByOtherKey === true) {
					return {
						statusCode: 403,
						body: {
							error: {
								code: 'managed_by_other_key',
								message: 'Dieser Webhook wurde mit einem anderen API-Schlüssel angelegt.',
							},
						},
					};
				}
				if (existing?.source === 'manual') {
					return {
						statusCode: 403,
						body: {
							error: {
								code: 'managed_in_dashboard',
								message: 'Dieser Webhook wurde im Dashboard angelegt.',
							},
						},
					};
				}
				return webhooks.delete(id) ? { statusCode: 200, body: { deleted: true } } : notFound();
			}
		}
		return notFound();
	};

	return {
		handler,
		webhooks,
		/** Pretend an earlier create with this key succeeded. */
		rememberKey: (key: string, id: string) => {
			keys.set(key, id);
		},
		failCreateWith: (response: FakeResponse) => {
			createResponse = response;
		},
		failDeleteWith: (response: FakeResponse) => {
			deleteResponse = response;
		},
	};
}

export function notFound(): FakeResponse {
	return { statusCode: 404, body: { error: { code: 'not_found', message: 'Nicht gefunden.' } } };
}
