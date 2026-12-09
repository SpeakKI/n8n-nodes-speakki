/**
 * Signature check for Speakki webhook deliveries, following the Standard
 * Webhooks specification (https://www.standardwebhooks.com/).
 *
 * Signed content: `${webhook-id}.${webhook-timestamp}.${raw body}`
 * Algorithm:      HMAC-SHA256, key = base64-decoded part of the secret after `whsec_`
 * Header:         `webhook-signature: v1,<base64> [v1,<base64> ...]`
 */
import { createHmac, timingSafeEqual } from 'crypto';

export const SIGNATURE_TOLERANCE_SECONDS = 5 * 60;

const SECRET_PREFIX = 'whsec_';

export interface SignatureInput {
	secret: unknown;
	webhookId: string | undefined;
	timestamp: string | undefined;
	signature: string | undefined;
	rawBody: Buffer | string | undefined;
	/** Current time in Unix seconds. Defaults to the system clock. */
	nowSeconds?: number;
	toleranceSeconds?: number;
}

export type SignatureResult =
	| { valid: true }
	| {
			valid: false;
			reason:
				| 'missing_secret'
				| 'missing_headers'
				| 'missing_body'
				| 'invalid_timestamp'
				| 'timestamp_out_of_tolerance'
				| 'no_matching_signature';
	  };

export function decodeSecret(secret: string): Buffer {
	const encoded = secret.startsWith(SECRET_PREFIX) ? secret.slice(SECRET_PREFIX.length) : secret;
	return Buffer.from(encoded, 'base64');
}

export function signPayload(
	secret: string,
	webhookId: string,
	timestamp: string,
	rawBody: Buffer | string,
): string {
	const body = typeof rawBody === 'string' ? rawBody : rawBody.toString('utf8');
	return createHmac('sha256', decodeSecret(secret))
		.update(`${webhookId}.${timestamp}.${body}`, 'utf8')
		.digest('base64');
}

function safeEqual(a: string, b: string): boolean {
	const left = Buffer.from(a, 'utf8');
	const right = Buffer.from(b, 'utf8');
	return left.length === right.length && timingSafeEqual(left, right);
}

export function verifyWebhookSignature(input: SignatureInput): SignatureResult {
	const { secret, webhookId, timestamp, signature, rawBody } = input;

	if (typeof secret !== 'string' || secret === '') return { valid: false, reason: 'missing_secret' };
	if (!webhookId || !timestamp || !signature) return { valid: false, reason: 'missing_headers' };
	if (rawBody === undefined || rawBody === null) return { valid: false, reason: 'missing_body' };

	if (!/^\d+$/.test(timestamp)) return { valid: false, reason: 'invalid_timestamp' };
	const now = input.nowSeconds ?? Math.floor(Date.now() / 1000);
	const tolerance = input.toleranceSeconds ?? SIGNATURE_TOLERANCE_SECONDS;
	if (Math.abs(now - Number(timestamp)) > tolerance) {
		return { valid: false, reason: 'timestamp_out_of_tolerance' };
	}

	const expected = signPayload(secret, webhookId, timestamp, rawBody);
	let matched = false;
	for (const entry of signature.split(' ')) {
		const separator = entry.indexOf(',');
		if (separator === -1) continue;
		const version = entry.slice(0, separator);
		const value = entry.slice(separator + 1);
		// Compare every candidate so the loop does not leak which one matched.
		if (version === 'v1' && safeEqual(value, expected)) matched = true;
	}

	return matched ? { valid: true } : { valid: false, reason: 'no_matching_signature' };
}
