import type { IHookFunctions } from 'n8n-workflow';
import { NodeApiError, NodeOperationError } from 'n8n-workflow';
import { describe, expect, it } from 'vitest';

import {
	checkWebhookExists,
	createSpeakkiWebhook,
	deleteSpeakkiWebhook,
} from '../nodes/SpeakkiTrigger/webhookLifecycle';
import { createContext, createWebhookServer, webhookObject } from './helpers';

const URL = 'https://n8n.example.com/webhook/abc/webhook';
const asHook = (ctx: unknown) => ctx as IHookFunctions;

const keyOf = (request: { options: { headers?: unknown } }) =>
	(request.options.headers as Record<string, string>)['Idempotency-Key'];

describe('create', () => {
	it('registers a webhook for all assistants and stores ID and secret', async () => {
		const server = createWebhookServer();
		const { ctx, requests, staticData } = createContext({
			handler: server.handler,
			parameters: {
				events: ['call.started', 'call.ended', 'call.ended'],
				options: { assistantIds: [] },
			},
		});

		await expect(createSpeakkiWebhook(asHook(ctx))).resolves.toBe(true);

		expect(requests).toHaveLength(1);
		const [{ credentialType, options }] = requests;
		expect(credentialType).toBe('speakkiApi');
		expect(options.method).toBe('POST');
		expect(options.baseURL).toBe('https://api.speakki.test');
		expect(options.url).toBe('/v1/webhooks');
		expect(options.body).toEqual({
			url: URL,
			events: ['call.ended', 'call.started'],
			name: 'n8n: Lead routing',
			all_assistants: true,
			source: 'n8n',
		});
		expect(keyOf(requests[0])).toMatch(/^n8n-[0-9a-f]{64}$/);
		expect(staticData.webhookId).toBe('wh_1');
		expect(staticData.secret).toMatch(/^whsec_/);
	});

	it('sends the selected assistants', async () => {
		const server = createWebhookServer();
		const { ctx, requests } = createContext({
			handler: server.handler,
			parameters: {
				events: ['call.ended'],
				options: { assistantIds: ['b-assistant', 'a-assistant'] },
			},
		});

		await createSpeakkiWebhook(asHook(ctx));

		expect(requests[0].options.body).toMatchObject({
			all_assistants: false,
			assistant_ids: ['a-assistant', 'b-assistant'],
		});
	});

	it('keeps the name within 60 characters', async () => {
		const server = createWebhookServer();
		const { ctx, requests } = createContext({
			handler: server.handler,
			parameters: { events: ['call.ended'] },
		});
		ctx.getWorkflow = () => ({ id: 'wf-1', name: 'x'.repeat(200), active: true });

		await createSpeakkiWebhook(asHook(ctx));

		expect((requests[0].options.body as { name: string }).name.length).toBe(60);
	});

	it('uses a stable Idempotency-Key per workflow, node and subscription', async () => {
		const keys: string[] = [];
		for (const events of [['call.ended'], ['call.ended'], ['call.started']]) {
			const { ctx, requests } = createContext({
				handler: createWebhookServer().handler,
				parameters: { events },
			});
			await createSpeakkiWebhook(asHook(ctx));
			keys.push(keyOf(requests[0]));
		}
		expect(keys[0]).toBe(keys[1]);
		expect(keys[2]).not.toBe(keys[0]);
	});

	it('uses a different Idempotency-Key per API key, without the key in clear text', async () => {
		const keys: string[] = [];
		for (const apiKey of ['spk_live_first', 'spk_live_second']) {
			const { ctx, requests } = createContext({
				handler: createWebhookServer().handler,
				parameters: { events: ['call.ended'] },
				apiKey,
			});
			await createSpeakkiWebhook(asHook(ctx));
			keys.push(keyOf(requests[0]));
		}
		expect(keys[0]).not.toBe(keys[1]);
		expect(keys.join()).not.toContain('spk_live');
	});

	it('explains when a replayed webhook belongs to a different API key', async () => {
		const server = createWebhookServer();
		const first = createContext({
			handler: server.handler,
			parameters: { events: ['call.ended'] },
		});
		await createSpeakkiWebhook(asHook(first.ctx));
		server.webhooks.get('wh_1')!.createdByOtherKey = true;

		const second = createContext({
			handler: server.handler,
			parameters: { events: ['call.ended'] },
		});
		const error = await createSpeakkiWebhook(asHook(second.ctx)).catch((e: unknown) => e);

		expect(error).toBeInstanceOf(NodeOperationError);
		expect((error as Error).message).toBe(
			'Speakki returned a webhook that n8n is not allowed to replace',
		);
	});

	it('keeps the stored secret when Speakki replays the same webhook (200)', async () => {
		const server = createWebhookServer();
		const first = createContext({
			handler: server.handler,
			parameters: { events: ['call.ended'] },
		});
		await createSpeakkiWebhook(asHook(first.ctx));
		const stored = { ...first.staticData };

		const second = createContext({
			handler: server.handler,
			parameters: { events: ['call.ended'] },
			staticData: { ...stored },
		});
		await expect(createSpeakkiWebhook(asHook(second.ctx))).resolves.toBe(true);

		expect(second.requests.map((r) => r.options.method)).toEqual(['POST']);
		expect(second.staticData).toEqual(stored);
		expect(server.webhooks.size).toBe(1);
	});

	it('deletes and recreates a replayed webhook when the secret is missing', async () => {
		const server = createWebhookServer();
		const first = createContext({
			handler: server.handler,
			parameters: { events: ['call.ended'] },
		});
		await createSpeakkiWebhook(asHook(first.ctx));

		// Static data lost, e.g. the first response never reached n8n.
		const second = createContext({
			handler: server.handler,
			parameters: { events: ['call.ended'] },
		});
		await expect(createSpeakkiWebhook(asHook(second.ctx))).resolves.toBe(true);

		expect(second.requests.map((r) => `${r.options.method} ${r.options.url}`)).toEqual([
			'POST /v1/webhooks',
			'DELETE /v1/webhooks/wh_1',
			'POST /v1/webhooks',
		]);
		expect(keyOf(second.requests[2])).toBe(keyOf(second.requests[0]));
		expect(second.staticData.webhookId).toBe('wh_2');
		expect(second.staticData.secret).toMatch(/^whsec_/);
		expect([...server.webhooks.keys()]).toEqual(['wh_2']);
	});

	it('explains a 409 conflict for call.starting with the names from details', async () => {
		const server = createWebhookServer();
		server.failCreateWith({
			statusCode: 409,
			body: {
				error: {
					code: 'conflict',
					message: 'call.starting ist für diesen Assistenten schon vergeben.',
					details: {
						endpoint_id: 'wh_other',
						endpoint_name: 'Make Lookup',
						assistant_name: 'Empfang',
					},
				},
			},
		});
		const { ctx, staticData } = createContext({
			handler: server.handler,
			parameters: { events: ['call.starting'], options: { assistantIds: ['a-assistant'] } },
		});

		const error = await createSpeakkiWebhook(asHook(ctx)).catch((e: unknown) => e);

		expect(error).toBeInstanceOf(NodeApiError);
		expect((error as NodeApiError).httpCode).toBe('409');
		expect((error as Error).message).toBe(
			"The Speakki webhook 'Make Lookup' already receives 'Call Starting' for the assistant 'Empfang'",
		);
		expect((error as NodeApiError).description).toContain('only one webhook per assistant');
		expect(staticData.webhookId).toBeUndefined();
	});

	it('explains 422 limit_reached', async () => {
		const server = createWebhookServer();
		server.failCreateWith({
			statusCode: 422,
			body: { error: { code: 'limit_reached', message: 'Höchstens 20 Webhooks je Organisation.' } },
		});
		const { ctx } = createContext({
			handler: server.handler,
			parameters: { events: ['call.ended'] },
		});

		const error = await createSpeakkiWebhook(asHook(ctx)).catch((e: unknown) => e);

		expect(error).toBeInstanceOf(NodeApiError);
		expect((error as NodeApiError).httpCode).toBe('422');
		expect((error as Error).message).toBe(
			'Your Speakki organization has reached the maximum number of webhooks',
		);
		expect((error as NodeApiError).description).toContain('up to 20 webhooks');
	});

	it('names the missing scope on 403 insufficient_scope', async () => {
		const server = createWebhookServer();
		server.failCreateWith({
			statusCode: 403,
			body: {
				error: {
					code: 'insufficient_scope',
					message: 'Diesem API-Schlüssel fehlt die Berechtigung „webhooks:write“.',
					details: { required_scope: 'webhooks:write' },
				},
			},
		});
		const { ctx } = createContext({
			handler: server.handler,
			parameters: { events: ['call.ended'] },
		});

		await expect(createSpeakkiWebhook(asHook(ctx))).rejects.toThrow(
			"The Speakki API key is missing the scope 'webhooks:write'",
		);
	});

	it('lists every missing scope and explains calls:control', async () => {
		const server = createWebhookServer();
		server.failCreateWith({
			statusCode: 403,
			body: {
				error: {
					code: 'insufficient_scope',
					message: 'Diesem API-Schlüssel fehlen die Berechtigungen „calls:read“, „calls:control“.',
					details: {
						required_scope: 'calls:read',
						missing_scopes: ['calls:read', 'calls:control'],
					},
				},
			},
		});
		const { ctx } = createContext({
			handler: server.handler,
			parameters: { events: ['call.starting'] },
		});

		const error = (await createSpeakkiWebhook(asHook(ctx)).catch(
			(e: unknown) => e,
		)) as NodeApiError;

		expect(error).toBeInstanceOf(NodeApiError);
		expect(error.message).toBe(
			"The Speakki API key is missing the scopes 'calls:read', 'calls:control'",
		);
		expect(error.description).toContain('Connections > Webhooks & API');
		expect(error.description).toContain("'calls:control' is needed for the Call Starting event");
	});

	it('fails when a 201 response has no secret', async () => {
		const server = createWebhookServer();
		server.failCreateWith({ statusCode: 201, body: webhookObject({ id: 'wh_x', url: URL }) });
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
		all_assistants: true,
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

	it('replaces a webhook that Speakki paused after failed deliveries', async () => {
		const server = createWebhookServer([{ ...existing, status: 'auto_paused' }]);
		const { ctx, staticData } = createContext({
			handler: server.handler,
			parameters: { events: ['call.ended'] },
			staticData: { webhookId: 'wh_7', secret: 'whsec_abc' },
		});

		await expect(checkWebhookExists(asHook(ctx))).resolves.toBe(false);
		expect(server.webhooks.has('wh_7')).toBe(false);
		expect(staticData).toEqual({});
	});

	it('keeps a webhook paused in the dashboard and logs a warning', async () => {
		const server = createWebhookServer([{ ...existing, status: 'paused', enabled: false }]);
		const { ctx } = createContext({
			handler: server.handler,
			parameters: { events: ['call.ended'] },
			staticData: { webhookId: 'wh_7', secret: 'whsec_abc' },
		});

		await expect(checkWebhookExists(asHook(ctx))).resolves.toBe(true);
		expect(ctx.logger.warn).toHaveBeenCalled();
	});

	it('replaces a stored webhook even if Speakki refuses to delete it', async () => {
		const server = createWebhookServer([{ ...existing, source: 'manual' }]);
		const { ctx, staticData } = createContext({
			handler: server.handler,
			parameters: { events: ['call.ended', 'call.started'] },
			staticData: { webhookId: 'wh_7', secret: 'whsec_abc' },
		});

		await expect(checkWebhookExists(asHook(ctx))).resolves.toBe(false);
		expect(server.webhooks.has('wh_7')).toBe(true);
		expect(staticData).toEqual({});
		expect(ctx.logger.warn).toHaveBeenCalled();
	});

	it('leaves webhooks from other sources alone', async () => {
		const manual = { ...existing, id: 'wh_manual', source: 'manual' };
		const server = createWebhookServer([manual]);
		const { ctx } = createContext({
			handler: server.handler,
			parameters: { events: ['call.ended'] },
		});

		await expect(checkWebhookExists(asHook(ctx))).resolves.toBe(false);
		expect([...server.webhooks.keys()]).toEqual(['wh_manual']);
	});

	it('removes orphaned webhooks for this URL when nothing is stored', async () => {
		const other = {
			...existing,
			id: 'wh_other',
			url: 'https://n8n.example.com/webhook/other/webhook',
		};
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
	it('leaves a webhook created in the dashboard alone and logs a warning', async () => {
		const server = createWebhookServer([
			{ id: 'wh_7', url: URL, events: ['call.ended'], source: 'manual' },
		]);
		const { ctx, staticData } = createContext({
			handler: server.handler,
			staticData: { webhookId: 'wh_7', secret: 'whsec_abc' },
		});

		await expect(deleteSpeakkiWebhook(asHook(ctx))).resolves.toBe(true);
		expect(server.webhooks.has('wh_7')).toBe(true);
		expect(staticData).toEqual({});
		expect(ctx.logger.warn).toHaveBeenCalled();
	});

	it('leaves a webhook created with a different API key alone and logs a warning', async () => {
		const server = createWebhookServer([
			{ id: 'wh_7', url: URL, events: ['call.ended'], createdByOtherKey: true },
		]);
		const { ctx, staticData } = createContext({
			handler: server.handler,
			staticData: { webhookId: 'wh_7', secret: 'whsec_abc' },
		});

		await expect(deleteSpeakkiWebhook(asHook(ctx))).resolves.toBe(true);
		expect(server.webhooks.has('wh_7')).toBe(true);
		expect(staticData).toEqual({});
		expect(ctx.logger.warn).toHaveBeenCalledWith(
			expect.stringContaining('different Speakki API key'),
			{ webhookId: 'wh_7' },
		);
	});

	it('still fails on other 403 responses', async () => {
		const server = createWebhookServer([{ id: 'wh_7', url: URL, events: ['call.ended'] }]);
		server.failDeleteWith({
			statusCode: 403,
			body: {
				error: {
					code: 'insufficient_scope',
					message: 'Diesem API-Schlüssel fehlt die Berechtigung „webhooks:write“.',
					details: { required_scope: 'webhooks:write' },
				},
			},
		});
		const { ctx, staticData } = createContext({
			handler: server.handler,
			staticData: { webhookId: 'wh_7', secret: 'whsec_abc' },
		});

		await expect(deleteSpeakkiWebhook(asHook(ctx))).resolves.toBe(false);
		expect(staticData.webhookId).toBe('wh_7');
		expect(ctx.logger.error).toHaveBeenCalled();
	});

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
