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
}) {
	const requests: RecordedRequest[] = [];
	const staticData: IDataObject = options.staticData ?? {};
	const parameters: IDataObject = options.parameters ?? {};

	const ctx = {
		getNode: () => NODE,
		getWorkflow: () => ({ id: 'wf-1', name: 'Lead routing', active: true }),
		getWorkflowStaticData: vi.fn(() => staticData),
		getNodeWebhookUrl: vi.fn(() => options.webhookUrl ?? 'https://n8n.example.com/webhook/abc/webhook'),
		getNodeParameter: vi.fn((name: string, fallback?: unknown) => {
			const value = name
				.split('.')
				.reduce<unknown>((current, key) => (current as IDataObject | undefined)?.[key], parameters);
			return value === undefined ? fallback : value;
		}),
		getCredentials: vi.fn(async () => ({
			apiKey: 'test-key',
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

/** In-memory Speakki webhook API. */
export function createWebhookServer(initial: IDataObject[] = []) {
	const webhooks = new Map<string, IDataObject>(initial.map((w) => [w.id as string, w]));
	let counter = 0;
	let createResponse: FakeResponse | undefined;
	let deleteResponse: FakeResponse | undefined;

	const handler: Handler = (request) => {
		const path = request.url;
		const method = request.method ?? 'GET';
		if (path === '/v1/webhooks' && method === 'GET') {
			return { statusCode: 200, body: { data: [...webhooks.values()], next_cursor: null } };
		}
		if (path === '/v1/webhooks' && method === 'POST') {
			if (createResponse) return createResponse;
			counter += 1;
			const body = request.body as IDataObject;
			const webhook = { id: `wh_${counter}`, ...body };
			webhooks.set(webhook.id, webhook);
			return { statusCode: 201, body: { ...webhook, secret: `whsec_${Buffer.from(`secret-${counter}`).toString('base64')}` } };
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
				return webhooks.delete(id) ? { statusCode: 204 } : notFound();
			}
		}
		return notFound();
	};

	return {
		handler,
		webhooks,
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
