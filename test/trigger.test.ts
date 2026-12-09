import type { IDataObject, IWebhookFunctions } from 'n8n-workflow';
import { describe, expect, it, vi } from 'vitest';

import { signPayload } from '../nodes/SpeakkiTrigger/signature';
import { SpeakkiTrigger } from '../nodes/SpeakkiTrigger/SpeakkiTrigger.node';

const SECRET = `whsec_${Buffer.from('a-test-signing-secret').toString('base64')}`;

function deliver(options: {
	body: IDataObject;
	events: string[];
	sign?: boolean;
	verifySignature?: boolean;
	timestamp?: number;
	eventHeader?: string;
}) {
	const rawBody = JSON.stringify(options.body);
	const timestamp = String(options.timestamp ?? Math.floor(Date.now() / 1000));
	const webhookId = 'msg_2abc';
	const headers: IDataObject = {
		'webhook-id': webhookId,
		'webhook-timestamp': timestamp,
		'webhook-signature':
			options.sign === false
				? 'v1,invalid'
				: `v1,${signPayload(SECRET, webhookId, timestamp, rawBody)}`,
	};
	if (options.eventHeader) headers['speakki-event'] = options.eventHeader;
	const res = { status: vi.fn().mockReturnThis(), json: vi.fn().mockReturnThis() };
	const parameters: IDataObject = {
		events: options.events,
		options:
			options.verifySignature === undefined ? {} : { verifySignature: options.verifySignature },
	};
	const ctx = {
		getHeaderData: () => headers,
		getNodeParameter: (name: string, fallback?: unknown) => parameters[name] ?? fallback,
		getWorkflowStaticData: () => ({ webhookId: 'wh_1', secret: SECRET }),
		getRequestObject: () => ({ rawBody: Buffer.from(rawBody) }),
		getResponseObject: () => res,
		getBodyData: () => options.body,
		logger: { warn: vi.fn() },
		helpers: {
			returnJsonArray: (data: IDataObject) => [{ json: data }],
		},
	};
	const run = new SpeakkiTrigger().webhook.call(ctx as unknown as IWebhookFunctions);
	return { run, res, ctx };
}

const callEnded = { version: 1, event: 'call.ended', deliveryId: 'd-1', test: false };

describe('SpeakkiTrigger.webhook', () => {
	it('starts the workflow for a signed, subscribed event and adds webhookId', async () => {
		const { run } = deliver({ body: callEnded, events: ['call.ended'] });

		await expect(run).resolves.toEqual({
			workflowData: [[{ json: { ...callEnded, webhookId: 'msg_2abc' } }]],
		});
	});

	it('answers 401 and does not start the workflow for a bad signature', async () => {
		const { run, res, ctx } = deliver({ body: callEnded, events: ['call.ended'], sign: false });

		await expect(run).resolves.toEqual({ noWebhookResponse: true });
		expect(res.status).toHaveBeenCalledWith(401);
		expect(ctx.logger.warn).toHaveBeenCalled();
	});

	it('rejects old deliveries', async () => {
		const { run, res } = deliver({
			body: callEnded,
			events: ['call.ended'],
			timestamp: Math.floor(Date.now() / 1000) - 600,
		});

		await expect(run).resolves.toEqual({ noWebhookResponse: true });
		expect(res.status).toHaveBeenCalledWith(401);
	});

	it('skips the signature check when it is turned off', async () => {
		const { run } = deliver({
			body: callEnded,
			events: ['call.ended'],
			sign: false,
			verifySignature: false,
		});

		await expect(run).resolves.toHaveProperty('workflowData');
	});

	it('passes the snake_case body of outbound_call.finished through unchanged', async () => {
		const body = {
			event: 'outbound_call.finished',
			created_at: '2026-12-09T10:00:00.000Z',
			data: { id: 'call-1', status: 'completed', assistant_id: 'a-1' },
		};
		const { run } = deliver({ body, events: ['outbound_call.finished'] });

		await expect(run).resolves.toEqual({
			workflowData: [[{ json: { ...body, webhookId: 'msg_2abc' } }]],
		});
	});

	it('falls back to the speakki-event header when the body has no event', async () => {
		const body = { data: { id: 'x' } };
		const { run } = deliver({ body, events: ['call.ended'], eventHeader: 'call.ended' });

		await expect(run).resolves.toHaveProperty('workflowData');
	});

	it('ignores events that are not selected', async () => {
		const { run } = deliver({ body: callEnded, events: ['appointment.booked'] });

		await expect(run).resolves.toEqual({});
	});

	it('shows the calls:control and call actions notice for call.starting', () => {
		const notice = new SpeakkiTrigger().description.properties.find(
			(property) => property.name === 'callStartingActionsNotice',
		);
		expect(notice?.type).toBe('notice');
		expect(notice?.displayOptions?.show?.events).toEqual(['call.starting']);
		expect(notice?.displayName).toContain("'calls:control'");
		expect(notice?.displayName).toContain('allow call actions');
		expect(notice?.displayName).toContain('German and Austrian numbers');
	});

	it('responds with the last node only when call.starting is selected', () => {
		const [webhook] = new SpeakkiTrigger().description.webhooks ?? [];
		expect(webhook.responseMode).toContain('"lastNode"');
		expect(webhook.responseMode).toContain('includes("call.starting")');
		expect(webhook.responseData).toContain('"noData"');
	});
});
