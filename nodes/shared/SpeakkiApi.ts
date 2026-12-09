/**
 * Speakki REST API client.
 *
 * Every path, request shape and response shape the nodes rely on lives in this
 * file, so changes to the Speakki API only need to be made here.
 */
import type {
	IDataObject,
	IExecuteFunctions,
	IHookFunctions,
	IHttpRequestMethods,
	IHttpRequestOptions,
	ILoadOptionsFunctions,
	IN8nHttpFullResponse,
	INode,
	IWebhookFunctions,
	JsonObject,
} from 'n8n-workflow';
import { NodeApiError, sleep } from 'n8n-workflow';

export const CREDENTIAL_TYPE = 'speakkiApi';
export const DEFAULT_BASE_URL = 'https://api.speakki.de';

/** Largest page size the list endpoints accept. */
export const PAGE_SIZE_MAX = 100;

/** Retries for HTTP 429 and 503 before giving up. */
const MAX_RETRIES = 3;
const RETRY_DELAY_CAP_MS = 30_000;

export type SpeakkiContext =
	| IExecuteFunctions
	| IHookFunctions
	| ILoadOptionsFunctions
	| IWebhookFunctions;

const segment = (value: string) => encodeURIComponent(value);

export const SPEAKKI_PATHS = {
	me: '/v1/me',
	webhooks: '/v1/webhooks',
	webhook: (id: string) => `/v1/webhooks/${segment(id)}`,
	webhookSamples: '/v1/webhooks/samples',
	assistants: '/v1/assistants',
	phoneNumbers: '/v1/phone-numbers',
	calls: '/v1/calls',
	call: (id: string) => `/v1/calls/${segment(id)}`,
	conversations: '/v1/conversations',
	conversation: (id: string) => `/v1/conversations/${segment(id)}`,
	contacts: '/v1/contacts',
	contact: (id: string) => `/v1/contacts/${segment(id)}`,
	appointments: '/v1/appointments',
	appointment: (id: string) => `/v1/appointments/${segment(id)}`,
	whatsappMessageMedia: (messageId: string) =>
		`/v1/whatsapp/messages/${segment(messageId)}/media`,
} as const;

// ---------- Types ----------

export interface SpeakkiErrorBody {
	error?: {
		code?: string;
		message?: string;
		details?: IDataObject;
	};
}

export interface SpeakkiPage<T> {
	data?: T[];
	next_cursor?: string | null;
}

export interface SpeakkiMe {
	organization: { id: string; name: string };
	apiKey: { prefix: string; name: string; scopes: string[] };
}

export interface SpeakkiAssistant extends IDataObject {
	id: string;
	name: string;
}

export interface SpeakkiPhoneNumber extends IDataObject {
	id: string;
	number: string;
	label: string | null;
}

export interface SpeakkiWebhook extends IDataObject {
	id: string;
	url: string;
	events: string[];
	allAssistants?: boolean;
	agentIds?: string[];
	source?: string;
	/** Only returned once, by the create call. */
	secret?: string;
}

export interface CreateWebhookBody extends IDataObject {
	name: string;
	url: string;
	events: string[];
	allAssistants: boolean;
	agentIds?: string[];
	source: 'n8n';
}

export interface CreateCallBody extends IDataObject {
	assistant_id: string;
	to: string;
	from_number_id?: string;
	variables?: Record<string, string>;
	metadata?: IDataObject;
	scheduled_at?: string;
	max_attempts?: number;
	retry_delay_minutes?: number;
}

export interface SpeakkiMediaLink {
	url: string;
	mimeType: string;
	filename: string;
	sizeBytes: number;
	expiresAt: string;
}

// ---------- Low-level request ----------

export interface RequestOptions {
	qs?: IDataObject;
	body?: IDataObject;
	headers?: IDataObject;
}

export function normalizeBaseUrl(value: unknown): string {
	const raw = typeof value === 'string' && value.trim() !== '' ? value.trim() : DEFAULT_BASE_URL;
	return raw.replace(/\/+$/, '');
}

function cleanQuery(qs: IDataObject | undefined): IDataObject | undefined {
	if (!qs) return undefined;
	const cleaned: IDataObject = {};
	for (const [key, value] of Object.entries(qs)) {
		if (value === undefined || value === null || value === '') continue;
		cleaned[key] = value;
	}
	return Object.keys(cleaned).length > 0 ? cleaned : undefined;
}

function headerValue(headers: IDataObject | undefined, name: string): string | undefined {
	if (!headers) return undefined;
	const match = Object.keys(headers).find((key) => key.toLowerCase() === name);
	const value = match ? headers[match] : undefined;
	if (Array.isArray(value)) return typeof value[0] === 'string' ? value[0] : undefined;
	return typeof value === 'string' ? value : undefined;
}

/** Delay before retrying a 429/503, from `Retry-After` or exponential backoff. */
export function retryDelayMs(retryAfter: string | undefined, attempt: number): number {
	const seconds = retryAfter !== undefined ? Number(retryAfter) : Number.NaN;
	const delay = Number.isFinite(seconds) && seconds >= 0 ? seconds * 1000 : 1000 * 2 ** attempt;
	return Math.min(delay, RETRY_DELAY_CAP_MS);
}

const ERROR_MESSAGES: Record<string, string> = {
	unauthorized: 'The Speakki API key is missing or invalid',
	insufficient_scope: 'The Speakki API key does not have permission for this request',
	invalid_request: 'Speakki rejected the request because some values are invalid',
	not_found: 'The requested Speakki resource was not found',
	conflict: 'The request conflicts with the current state in Speakki',
	rate_limited: 'Too many requests to Speakki',
	internal_error: 'Speakki could not process the request right now',
};

const ERROR_HINTS: Record<string, string> = {
	unauthorized:
		"Check the 'API Key' in the Speakki credential. It starts with spk_live_ and can be created in the Speakki dashboard.",
	insufficient_scope:
		'Create an API key with the required scope in the Speakki dashboard and update the credential.',
	rate_limited:
		'Each API key may send 120 requests per minute. Reduce the batch size or add a Wait node.',
	internal_error: 'Try again in a few minutes.',
};

/** Builds an n8n API error from a Speakki error response. */
export function buildApiError(node: INode, statusCode: number, body: unknown): NodeApiError {
	const parsed = (typeof body === 'object' && body !== null ? body : {}) as SpeakkiErrorBody;
	const code = parsed.error?.code ?? '';
	const serverMessage = parsed.error?.message;
	const message =
		ERROR_MESSAGES[code] ??
		(code !== ''
			? `Speakki declined the request (${code})`
			: `Speakki answered with HTTP status ${statusCode}`);
	const parts = [ERROR_HINTS[code], serverMessage ? `Speakki says: ${serverMessage}` : undefined];
	const fields = parsed.error?.details?.fields;
	if (fields !== undefined) parts.push(`Fields: ${JSON.stringify(fields)}`);

	const errorResponse: JsonObject =
		typeof body === 'object' && body !== null ? (body as JsonObject) : { message: String(body) };

	return new NodeApiError(node, errorResponse, {
		message,
		description: parts.filter(Boolean).join(' '),
		httpCode: String(statusCode),
	});
}

export interface SpeakkiResponse<T> {
	statusCode: number;
	body: T;
}

/**
 * Sends a request and retries 429/503. Success responses and the statuses in
 * `allowStatuses` are returned, every other status throws a NodeApiError.
 */
export async function speakkiApiRequestWithStatus<T = unknown>(
	ctx: SpeakkiContext,
	method: IHttpRequestMethods,
	path: string,
	options: RequestOptions & { allowStatuses?: number[] } = {},
): Promise<SpeakkiResponse<T>> {
	const credentials = await ctx.getCredentials(CREDENTIAL_TYPE);
	const requestOptions: IHttpRequestOptions = {
		method,
		baseURL: normalizeBaseUrl(credentials.baseUrl),
		url: path,
		qs: cleanQuery(options.qs),
		headers: { Accept: 'application/json', ...options.headers },
		json: true,
		returnFullResponse: true,
		ignoreHttpStatusErrors: true,
	};
	if (options.body !== undefined) requestOptions.body = options.body;

	for (let attempt = 0; ; attempt++) {
		const response = (await ctx.helpers.httpRequestWithAuthentication.call(
			ctx,
			CREDENTIAL_TYPE,
			requestOptions,
		)) as IN8nHttpFullResponse;
		const { statusCode } = response;

		if ((statusCode >= 200 && statusCode < 300) || options.allowStatuses?.includes(statusCode)) {
			return { statusCode, body: response.body as T };
		}
		if ((statusCode === 429 || statusCode === 503) && attempt < MAX_RETRIES) {
			await sleep(retryDelayMs(headerValue(response.headers, 'retry-after'), attempt));
			continue;
		}
		throw buildApiError(ctx.getNode(), statusCode, response.body);
	}
}

export async function speakkiApiRequest<T = unknown>(
	ctx: SpeakkiContext,
	method: IHttpRequestMethods,
	path: string,
	options: RequestOptions = {},
): Promise<T> {
	const response = await speakkiApiRequestWithStatus<T>(ctx, method, path, options);
	return response.body;
}

/**
 * Follows `next_cursor` until all items are loaded or `limit` is reached.
 * `sendLimit: false` for endpoints that take no paging parameters.
 */
export async function speakkiApiRequestAllItems<T = IDataObject>(
	ctx: SpeakkiContext,
	path: string,
	qs: IDataObject = {},
	options: { limit?: number; sendLimit?: boolean } = {},
): Promise<T[]> {
	const { limit, sendLimit = true } = options;
	const items: T[] = [];
	let cursor: string | undefined;

	do {
		const query: IDataObject = { ...qs };
		if (sendLimit) {
			query.limit =
				limit === undefined ? PAGE_SIZE_MAX : Math.min(PAGE_SIZE_MAX, limit - items.length);
		}
		if (cursor) query.cursor = cursor;

		const page = await speakkiApiRequest<SpeakkiPage<T> | T[]>(ctx, 'GET', path, { qs: query });
		if (Array.isArray(page)) {
			items.push(...page);
			break;
		}
		items.push(...(Array.isArray(page?.data) ? page.data : []));
		cursor = typeof page?.next_cursor === 'string' && page.next_cursor !== '' ? page.next_cursor : undefined;
	} while (cursor && (limit === undefined || items.length < limit));

	return limit === undefined ? items : items.slice(0, limit);
}

// ---------- Endpoints ----------

export async function getMe(ctx: SpeakkiContext) {
	return await speakkiApiRequest<SpeakkiMe>(ctx, 'GET', SPEAKKI_PATHS.me);
}

export async function listWebhooks(ctx: SpeakkiContext) {
	return await speakkiApiRequestAllItems<SpeakkiWebhook>(ctx, SPEAKKI_PATHS.webhooks, {}, {
		sendLimit: false,
	});
}

/** Returns `null` if the webhook does not exist (404). */
export async function getWebhook(ctx: SpeakkiContext, id: string): Promise<SpeakkiWebhook | null> {
	const response = await speakkiApiRequestWithStatus<SpeakkiWebhook>(
		ctx,
		'GET',
		SPEAKKI_PATHS.webhook(id),
		{ allowStatuses: [404] },
	);
	return response.statusCode === 404 ? null : response.body;
}

export type CreateWebhookResult =
	| { conflict: false; webhook: SpeakkiWebhook }
	| { conflict: true; statusCode: number; body: unknown };

/** A 409 (e.g. call.starting already subscribed) is returned, not thrown. */
export async function createWebhook(
	ctx: SpeakkiContext,
	body: CreateWebhookBody,
	idempotencyKey: string,
): Promise<CreateWebhookResult> {
	const response = await speakkiApiRequestWithStatus<SpeakkiWebhook>(
		ctx,
		'POST',
		SPEAKKI_PATHS.webhooks,
		{ body, headers: { 'Idempotency-Key': idempotencyKey }, allowStatuses: [409] },
	);
	return response.statusCode === 409
		? { conflict: true, statusCode: 409, body: response.body }
		: { conflict: false, webhook: response.body };
}

/** Returns `false` if the webhook was already gone (404). */
export async function deleteWebhook(ctx: SpeakkiContext, id: string): Promise<boolean> {
	const response = await speakkiApiRequestWithStatus(ctx, 'DELETE', SPEAKKI_PATHS.webhook(id), {
		allowStatuses: [404],
	});
	return response.statusCode !== 404;
}

export async function getWebhookSamples(ctx: SpeakkiContext, event: string) {
	return await speakkiApiRequest<IDataObject | IDataObject[]>(
		ctx,
		'GET',
		SPEAKKI_PATHS.webhookSamples,
		{ qs: { event } },
	);
}

export async function listAssistants(ctx: SpeakkiContext) {
	return await speakkiApiRequestAllItems<SpeakkiAssistant>(ctx, SPEAKKI_PATHS.assistants, {}, {
		sendLimit: false,
	});
}

export async function listPhoneNumbers(ctx: SpeakkiContext) {
	return await speakkiApiRequestAllItems<SpeakkiPhoneNumber>(ctx, SPEAKKI_PATHS.phoneNumbers, {}, {
		sendLimit: false,
	});
}

export async function createCall(ctx: SpeakkiContext, body: CreateCallBody, idempotencyKey?: string) {
	return await speakkiApiRequest<IDataObject>(ctx, 'POST', SPEAKKI_PATHS.calls, {
		body,
		headers: idempotencyKey ? { 'Idempotency-Key': idempotencyKey } : undefined,
	});
}

/** `limit` undefined = all pages. */
export async function listCalls(ctx: SpeakkiContext, filters: IDataObject, limit?: number) {
	return await speakkiApiRequestAllItems(ctx, SPEAKKI_PATHS.calls, filters, { limit });
}

export async function listConversations(ctx: SpeakkiContext, filters: IDataObject, limit?: number) {
	return await speakkiApiRequestAllItems(ctx, SPEAKKI_PATHS.conversations, filters, { limit });
}

export async function listContacts(ctx: SpeakkiContext, filters: IDataObject, limit?: number) {
	return await speakkiApiRequestAllItems(ctx, SPEAKKI_PATHS.contacts, filters, { limit });
}

export async function listAppointments(ctx: SpeakkiContext, filters: IDataObject, limit?: number) {
	return await speakkiApiRequestAllItems(ctx, SPEAKKI_PATHS.appointments, filters, { limit });
}

export async function getCall(ctx: SpeakkiContext, id: string) {
	return await speakkiApiRequest<IDataObject>(ctx, 'GET', SPEAKKI_PATHS.call(id));
}

export async function getConversation(ctx: SpeakkiContext, id: string) {
	return await speakkiApiRequest<IDataObject>(ctx, 'GET', SPEAKKI_PATHS.conversation(id));
}

export async function getContact(ctx: SpeakkiContext, id: string) {
	return await speakkiApiRequest<IDataObject>(ctx, 'GET', SPEAKKI_PATHS.contact(id));
}

export async function getAppointment(ctx: SpeakkiContext, id: string) {
	return await speakkiApiRequest<IDataObject>(ctx, 'GET', SPEAKKI_PATHS.appointment(id));
}

export async function getWhatsAppMediaLink(ctx: SpeakkiContext, messageId: string) {
	return await speakkiApiRequest<SpeakkiMediaLink>(
		ctx,
		'GET',
		SPEAKKI_PATHS.whatsappMessageMedia(messageId),
	);
}

/**
 * Downloads a short-lived media link. The link is expected to be pre-signed,
 * so the API key is only sent when it points at the Speakki API itself.
 */
export async function downloadMediaFile(ctx: IExecuteFunctions, url: string): Promise<Buffer> {
	const credentials = await ctx.getCredentials(CREDENTIAL_TYPE);
	const baseUrl = normalizeBaseUrl(credentials.baseUrl);
	const absoluteUrl = new URL(url, `${baseUrl}/`).toString();
	if (new URL(absoluteUrl).origin === new URL(baseUrl).origin) {
		const data = (await ctx.helpers.httpRequestWithAuthentication.call(ctx, CREDENTIAL_TYPE, {
			method: 'GET',
			url: absoluteUrl,
			encoding: 'arraybuffer',
			json: false,
		})) as ArrayBuffer | Buffer;
		return Buffer.from(data as ArrayBuffer);
	}
	return await downloadPresignedFile(ctx, absoluteUrl);
}

async function downloadPresignedFile(ctx: IExecuteFunctions, url: string): Promise<Buffer> {
	const data = (await ctx.helpers.httpRequest({
		method: 'GET',
		url,
		encoding: 'arraybuffer',
		json: false,
	})) as ArrayBuffer | Buffer;
	return Buffer.from(data as ArrayBuffer);
}
