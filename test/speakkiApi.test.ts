import type { IExecuteFunctions } from 'n8n-workflow';
import { NodeApiError } from 'n8n-workflow';
import { describe, expect, it } from 'vitest';

import {
	getMe,
	getWebhookSamples,
	getWhatsAppMediaLink,
	listConversations,
	listWebhookAssistants,
	retryDelayMs,
	speakkiApiRequestAllItems,
} from '../nodes/shared/SpeakkiApi';
import { createContext } from './helpers';

const asExecute = (ctx: unknown) => ctx as IExecuteFunctions;

describe('speakkiApiRequest', () => {
	it('maps Speakki error responses to an English NodeApiError', async () => {
		const { ctx } = createContext({
			handler: () => ({
				statusCode: 401,
				body: { error: { code: 'unauthorized', message: 'Der API-Schlüssel fehlt.' } },
			}),
		});

		const error = await getMe(asExecute(ctx)).catch((e: unknown) => e);

		expect(error).toBeInstanceOf(NodeApiError);
		expect((error as NodeApiError).message).toBe('The Speakki API key is missing or invalid');
		expect((error as NodeApiError).httpCode).toBe('401');
		expect((error as NodeApiError).description).toContain('Speakki says: Der API-Schlüssel fehlt.');
	});

	it('gives up after three retries on HTTP 429', async () => {
		let calls = 0;
		const { ctx } = createContext({
			handler: () => {
				calls += 1;
				return { statusCode: 429, headers: { 'Retry-After': '0' }, body: {} };
			},
		});

		await expect(getMe(asExecute(ctx))).rejects.toBeInstanceOf(NodeApiError);
		expect(calls).toBe(4);
	});
});

describe('endpoints', () => {
	it('reads GET /v1/me', async () => {
		const me = {
			organization: { id: 'org-1', name: 'Praxis Test' },
			api_key: {
				prefix: 'spk_live_ab12',
				name: 'n8n',
				scopes: ['webhooks:read', 'webhooks:write'],
			},
		};
		const { ctx, requests } = createContext({ handler: () => ({ statusCode: 200, body: me }) });

		await expect(getMe(asExecute(ctx))).resolves.toEqual(me);
		expect(requests[0].options.url).toBe('/v1/me');
	});

	it('loads the trigger assistants from GET /v1/webhooks/assistants without paging', async () => {
		const { ctx, requests } = createContext({
			handler: () => ({ statusCode: 200, body: { data: [{ id: 'a-1', name: 'Empfang' }] } }),
		});

		await expect(listWebhookAssistants(asExecute(ctx))).resolves.toEqual([
			{ id: 'a-1', name: 'Empfang' },
		]);
		expect(requests[0].options.url).toBe('/v1/webhooks/assistants');
		expect(requests[0].options.qs).toBeUndefined();
	});

	it('unwraps the samples list', async () => {
		const sample = { version: 1, event: 'call.ended', test: true };
		const { ctx, requests } = createContext({
			handler: () => ({ statusCode: 200, body: { data: [sample] } }),
		});

		await expect(getWebhookSamples(asExecute(ctx), 'call.ended')).resolves.toEqual([sample]);
		expect(requests[0].options.qs).toEqual({ event: 'call.ended' });
	});

	it('explains 410 media_expired', async () => {
		const { ctx } = createContext({
			handler: () => ({
				statusCode: 410,
				body: { error: { code: 'media_expired', message: 'Die Datei ist nicht mehr verfügbar.' } },
			}),
		});

		const error = await getWhatsAppMediaLink(asExecute(ctx), 'msg-1').catch((e: unknown) => e);

		expect(error).toBeInstanceOf(NodeApiError);
		expect((error as NodeApiError).httpCode).toBe('410');
		expect((error as Error).message).toBe('The WhatsApp media file is no longer available');
	});

	it('lists the accepted scopes when one of several is enough', async () => {
		const { ctx } = createContext({
			handler: () => ({
				statusCode: 403,
				body: {
					error: {
						code: 'insufficient_scope',
						message: 'Diesem API-Schlüssel fehlt eine der Berechtigungen.',
						details: {
							required_scope: 'webhooks:read',
							any_of_scopes: ['webhooks:read', 'webhooks:write'],
						},
					},
				},
			}),
		});

		await expect(listWebhookAssistants(asExecute(ctx))).rejects.toThrow(
			"The Speakki API key needs one of the scopes 'webhooks:read' or 'webhooks:write'",
		);
	});
});

describe('pagination', () => {
	const pages: Record<string, { data: Array<{ id: number }>; next_cursor: string | null }> = {
		first: { data: [{ id: 1 }, { id: 2 }], next_cursor: 'c2' },
		c2: { data: [{ id: 3 }, { id: 4 }], next_cursor: 'c3' },
		c3: { data: [{ id: 5 }], next_cursor: null },
	};

	const server = () =>
		createContext({
			handler: (request) => {
				const cursor = (request.qs?.cursor as string | undefined) ?? 'first';
				return { statusCode: 200, body: pages[cursor] };
			},
		});

	it('follows next_cursor until the last page', async () => {
		const { ctx, requests } = server();

		const items = await listConversations(asExecute(ctx), {
			direction: 'inbound',
			from: undefined,
		});

		expect(items.map((item) => item.id)).toEqual([1, 2, 3, 4, 5]);
		expect(requests.map((r) => r.options.qs)).toEqual([
			{ direction: 'inbound', limit: 100 },
			{ direction: 'inbound', limit: 100, cursor: 'c2' },
			{ direction: 'inbound', limit: 100, cursor: 'c3' },
		]);
	});

	it('stops once the limit is reached and asks only for what is missing', async () => {
		const { ctx, requests } = server();

		const items = await speakkiApiRequestAllItems(asExecute(ctx), '/v1/contacts', {}, { limit: 3 });

		expect(items).toHaveLength(3);
		expect(requests.map((r) => r.options.qs)).toEqual([{ limit: 3 }, { limit: 1, cursor: 'c2' }]);
	});
});

describe('retryDelayMs', () => {
	it('uses Retry-After and caps long waits', () => {
		expect(retryDelayMs('2', 0)).toBe(2000);
		expect(retryDelayMs('600', 0)).toBe(30_000);
		expect(retryDelayMs(undefined, 2)).toBe(4000);
	});
});
