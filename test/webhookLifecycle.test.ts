import type { IHookFunctions } from 'n8n-workflow';
import { NodeApiError, NodeOperationError } from 'n8n-workflow';
import { describe, expect, it } from 'vitest';

import {
	checkWebhookExists,
	createSpeakkiWebhook,
	deleteSpeakkiWebhook,
} from '../nodes/SpeakkiTrigger/webhookLifecycle';
import { createContext, createWebhookServer } from './helpers';

const URL = 'https://n8n.example.com/webhook/abc/webhook';
const asHook = (ctx: unknown) => ctx as IHookFunctions;

describe('create', () => {
	it('registers a webhook for all assistants and stores ID and secret', async () => {
		const server = createWebhookServer();
		const { ctx, requests, staticData } = createContext({
			handler: server.handler,
			parameters: { events: ['call.started', 'call.ended', 'call.ended'], options: { assistantIds: [] } },
		});

		await expect(createSpeakkiWebhook(asHook(ctx))).resolves.toBe(true);

		expect(requests).toHaveLength(1);
		const [{ credentialType, options }] = requests;
		expect(credentialType).toBe('speakkiApi');
		expect(options.method).toBe('POST');
		expect(options.baseURL).toBe('https://api.speakki.test');
		expect(options.url).toBe('/v1/webhooks');
		expect(options.body).toEqual({
			name: 'n8n: Lead routing',
			url: URL,
			events: ['call.ended', 'call.started'],
			allAssistants: true,
			source: 'n8n',
		});
		expect((options.headers as Record<string, string>)['Idempotency-Key']).toMatch(
			/^[0-9a-f-]{36}$/,
		);
		expect(staticData.webhookId).toBe('wh_1');
		expect(staticData.secret).toMatch(/^whsec_/);
	});

	it('sends the selected assistants', async () => {
		const server = createWebhookServer();
		const { ctx, requests } = createContext({
			handler: server.handler,
			parameters: { events: ['call.ended'], options: { assistantIds: ['b-assistant', 'a-assistant'] } },
		});

		await createSpeakkiWebhook(asHook(ctx));

		expect(requests[0].options.body).toMatchObject({
			allAssistants: false,
			agentIds: ['a-assistant', 'b-assistant'],
		});
	});

	it('explains a 409 for call.starting', async () => {
		const server = createWebhookServer();
		server.failCreateWith({
			statusCode: 409,
			body: { error: { code: 'conflict', message: 'call.starting ist schon vergeben.' } },
		});
		const { ctx, staticData } = createContext({
			handler: server.handler,
			parameters: { events: ['call.starting'], options: { assistantIds: ['a-assistant'] } },
		});

		const error = await createSpeakkiWebhook(asHook(ctx)).catch((e: unknown) => e);

		expect(error).toBeInstanceOf(NodeOperationError);
		expect((error as Error).message).toContain("Another webhook already receives 'Call Starting'");
		expect(staticData.webhookId).toBeUndefined();
	});

	it('passes other 409 responses on as API errors', async () => {
		const server = createWebhookServer();
		server.failCreateWith({ statusCode: 409, body: { error: { code: 'conflict', message: 'x' } } });
		const { ctx } = createContext({
			handler: server.handler,
			parameters: { events: ['call.ended'] },
		});

		const error = await createSpeakkiWebhook(asHook(ctx)).catch((e: unknown) => e);

		expect(error).toBeInstanceOf(NodeApiError);
		expect((error as NodeApiError).httpCode).toBe('409');
	});

	it('fails when the response has no secret', async () => {
		const server = createWebhookServer();
		server.failCreateWith({ statusCode: 201, body: { id: 'wh_x' } });
		const { ctx, staticData } = createContext({
			handler: server.handler,
			parameters: { events: ['call.ended'] },
		});

		await expect(createSpeakkiWebhook(asHook(ctx))).rejects.toThrow(
			'Speakki did not return the webhook ID and signing secret',
		);
		expect(staticData.webhookId).toBeUndefined();
	});

	it('requires at least one event', async () => {
		const { ctx } = createContext({
			handler: createWebhookServer().handler,
			parameters: { events: [] },
		});

		await expect(createSpeakkiWebhook(asHook(ctx))).rejects.toThrow('No events selected');
	});

	it('retries after HTTP 429', async () => {
		const server = createWebhookServer();
		let calls = 0;
		const { ctx, staticData } = createContext({
			handler: (request) => {
				calls += 1;
				if (calls === 1) {
					return {
						statusCode: 429,
						headers: { 'retry-after': '0' },
						body: { error: { code: 'rate_limited', message: 'Zu viele Anfragen.' } },
					};
				}
				return server.handler(request);
			},
			parameters: { events: ['call.ended'] },
		});

		await createSpeakkiWebhook(asHook(ctx));

		expect(calls).toBe(2);
		expect(staticData.webhookId).toBe('wh_1');
	});
});

describe('checkExists', () => {
	const existing = {
		id: 'wh_7',
		url: URL,
		events: ['call.ended'],
		allAssistants: true,
		source: 'n8n',
	};

	it('returns true when the stored webhook still matches', async () => {
		const server = createWebhookServer([existing]);
		const { ctx, requests } = createContext({
			handler: server.handler,
			parameters: { events: ['call.ended'], options: { assistantIds: [] } },
			staticData: { webhookId: 'wh_7', secret: 'whsec_abc' },
		});

		await expect(checkWebhookExists(asHook(ctx))).resolves.toBe(true);
		expect(requests.map((r) => `${r.options.method} ${r.options.url}`)).toEqual([
			'GET /v1/webhooks/wh_7',
		]);
	});

	it('returns false and clears static data on 404', async () => {
		const server = createWebhookServer();
		const { ctx, staticData } = createContext({
			handler: server.handler,
			parameters: { events: ['call.ended'] },
			staticData: { webhookId: 'wh_gone', secret: 'whsec_abc' },
		});

		await expect(checkWebhookExists(asHook(ctx))).resolves.toBe(false);
		expect(staticData).toEqual({});
	});

	it('replaces the webhook when the events changed', async () => {
		const server = createWebhookServer([existing]);
		const { ctx, staticData } = createContext({
			handler: server.handler,
			parameters: { events: ['call.ended', 'appointment.booked'] },
			staticData: { webhookId: 'wh_7', secret: 'whsec_abc' },
		});

		await expect(checkWebhookExists(asHook(ctx))).resolves.toBe(false);
		expect(server.webhooks.has('wh_7')).toBe(false);
		expect(staticData).toEqual({});
	});

	it('replaces the webhook when the assistant filter changed', async () => {
		const server = createWebhookServer([existing]);
		const { ctx } = createContext({
			handler: server.handler,
			parameters: { events: ['call.ended'], options: { assistantIds: ['a-assistant'] } },
			staticData: { webhookId: 'wh_7', secret: 'whsec_abc' },
		});

		await expect(checkWebhookExists(asHook(ctx))).resolves.toBe(false);
		expect(server.webhooks.has('wh_7')).toBe(false);
	});

	it('removes orphaned webhooks for this URL when nothing is stored', async () => {
		const other = { ...existing, id: 'wh_other', url: 'https://n8n.example.com/webhook/other/webhook' };
		const server = createWebhookServer([existing, other]);
		const { ctx } = createContext({
			handler: server.handler,
			parameters: { events: ['call.ended'] },
		});

		await expect(checkWebhookExists(asHook(ctx))).resolves.toBe(false);
		expect([...server.webhooks.keys()]).toEqual(['wh_other']);
	});
});

describe('delete', () => {
	it('deletes the webhook and clears static data', async () => {
		const server = createWebhookServer([{ id: 'wh_7', url: URL, events: ['call.ended'] }]);
		const { ctx, staticData } = createContext({
			handler: server.handler,
			staticData: { webhookId: 'wh_7', secret: 'whsec_abc' },
		});

		await expect(deleteSpeakkiWebhook(asHook(ctx))).resolves.toBe(true);
		expect(server.webhooks.size).toBe(0);
		expect(staticData).toEqual({});
	});

	it('tolerates a webhook that is already gone', async () => {
		const { ctx, staticData } = createContext({
			handler: createWebhookServer().handler,
			staticData: { webhookId: 'wh_gone', secret: 'whsec_abc' },
		});

		await expect(deleteSpeakkiWebhook(asHook(ctx))).resolves.toBe(true);
		expect(staticData).toEqual({});
	});

	it('keeps the ID and logs when Speakki fails', async () => {
		const server = createWebhookServer([{ id: 'wh_7', url: URL, events: ['call.ended'] }]);
		server.failDeleteWith({
			statusCode: 500,
			body: { error: { code: 'internal_error', message: 'Interner Fehler.' } },
		});
		const { ctx, staticData } = createContext({
			handler: server.handler,
			staticData: { webhookId: 'wh_7', secret: 'whsec_abc' },
		});

		await expect(deleteSpeakkiWebhook(asHook(ctx))).resolves.toBe(false);
		expect(staticData.webhookId).toBe('wh_7');
		expect(ctx.logger.error).toHaveBeenCalled();
	});
});
