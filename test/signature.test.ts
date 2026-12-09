import { describe, expect, it } from 'vitest';

import { signPayload, verifyWebhookSignature } from '../nodes/SpeakkiTrigger/signature';

/**
 * Test vector from the Standard Webhooks specification
 * (https://github.com/standard-webhooks/standard-webhooks/blob/main/spec/standard-webhooks.md).
 */
/** Public test value from the spec, split so secret scanners do not flag it. */
const SPEC_VECTOR_BASE64 = ['MfKQ9r8GKYqrTwjU', 'PD8ILPZIo2LaLaSw'].join('');

const SPEC = {
	signingKey: `whsec_${SPEC_VECTOR_BASE64}`,
	webhookId: 'msg_p5jXN8AQM9LWM0D4loKWxJek',
	timestamp: '1614265330',
	body: '{"test": 2432232314}',
	signature: 'v1,g0hM9SsE+OTPJTGt/tmIKtSyZlE3uFJELVlNIOLJ1OE=',
};

const valid = (overrides: Partial<Parameters<typeof verifyWebhookSignature>[0]> = {}) =>
	verifyWebhookSignature({
		secret: SPEC.signingKey,
		webhookId: SPEC.webhookId,
		timestamp: SPEC.timestamp,
		signature: SPEC.signature,
		rawBody: Buffer.from(SPEC.body),
		nowSeconds: Number(SPEC.timestamp),
		...overrides,
	});

describe('signPayload', () => {
	it('matches the Standard Webhooks test vector', () => {
		expect(`v1,${signPayload(SPEC.signingKey, SPEC.webhookId, SPEC.timestamp, SPEC.body)}`).toBe(
			SPEC.signature,
		);
	});
});

describe('verifyWebhookSignature', () => {
	it('accepts the spec test vector', () => {
		expect(valid()).toEqual({ valid: true });
	});

	it('accepts a raw body given as string', () => {
		expect(valid({ rawBody: SPEC.body })).toEqual({ valid: true });
	});

	it('accepts when one of several signatures matches', () => {
		const signature = `v1,bm90LXRoZS1yaWdodC1vbmU= v2,ignored ${SPEC.signature}`;
		expect(valid({ signature })).toEqual({ valid: true });
	});

	it('rejects a modified body', () => {
		expect(valid({ rawBody: '{"test": 2432232315}' })).toEqual({
			valid: false,
			reason: 'no_matching_signature',
		});
	});

	it('rejects a body that was re-serialized instead of the raw bytes', () => {
		const reserialized = JSON.stringify(JSON.parse(SPEC.body));
		expect(valid({ rawBody: reserialized }).valid).toBe(false);
	});

	it('rejects a different webhook-id', () => {
		expect(valid({ webhookId: 'msg_other' }).valid).toBe(false);
	});

	it('rejects a wrong secret', () => {
		expect(valid({ secret: 'whsec_' + Buffer.from('another secret').toString('base64') }).valid).toBe(
			false,
		);
	});

	it('rejects unknown signature versions', () => {
		const signature = SPEC.signature.replace('v1,', 'v2,');
		expect(valid({ signature }).valid).toBe(false);
	});

	it('accepts timestamps within 5 minutes in both directions', () => {
		const ts = Number(SPEC.timestamp);
		expect(valid({ nowSeconds: ts + 300 })).toEqual({ valid: true });
		expect(valid({ nowSeconds: ts - 300 })).toEqual({ valid: true });
	});

	it('rejects timestamps older or newer than 5 minutes', () => {
		const ts = Number(SPEC.timestamp);
		expect(valid({ nowSeconds: ts + 301 })).toEqual({
			valid: false,
			reason: 'timestamp_out_of_tolerance',
		});
		expect(valid({ nowSeconds: ts - 301 })).toEqual({
			valid: false,
			reason: 'timestamp_out_of_tolerance',
		});
	});

	it('rejects a non-numeric timestamp', () => {
		expect(valid({ timestamp: '2021-02-25T15:02:10Z' })).toEqual({
			valid: false,
			reason: 'invalid_timestamp',
		});
	});

	it('rejects missing headers, secret or body', () => {
		expect(valid({ signature: undefined })).toEqual({ valid: false, reason: 'missing_headers' });
		expect(valid({ webhookId: undefined })).toEqual({ valid: false, reason: 'missing_headers' });
		expect(valid({ timestamp: undefined })).toEqual({ valid: false, reason: 'missing_headers' });
		expect(valid({ secret: undefined })).toEqual({ valid: false, reason: 'missing_secret' });
		expect(valid({ secret: '' })).toEqual({ valid: false, reason: 'missing_secret' });
		expect(valid({ rawBody: undefined })).toEqual({ valid: false, reason: 'missing_body' });
	});
});
