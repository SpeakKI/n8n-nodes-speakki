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

/** Without a timeout an unreachable API keeps the node in "Executing" forever. */
export const REQUEST_TIMEOUT_MS = 30_000;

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
	webhookAssistants: '/v1/webhooks/assistants',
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
	whatsappMessageMedia: (messageId: string) => `/v1/whatsapp/messages/${segment(messageId)}/media`,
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
	organization: { id: string; name: string | null };
	api_key: { prefix: string; name: string; scopes: string[] };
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

export type SpeakkiWebhookStatus = 'active' | 'paused' | 'auto_paused';

export interface SpeakkiWebhook extends IDataObject {
	id: string;
	name: string;
	url: string;
	events: string[];
	all_assistants: boolean;
	assistant_ids: string[];
	source: 'manual' | 'n8n' | 'make' | 'zapier';
	enabled: boolean;
	status: SpeakkiWebhookStatus;
	created_at: string;
	last_delivery_at: string | null;
	last_delivery_ok: boolean | null;
	last_delivery_status: number | null;
	/**
	 * Read-only. Whether Speakki follows `action` (reject, forward) in the
	 * call.starting response. Only the Speakki dashboard can turn it on.
	 */
	allow_call_actions?: boolean;
	/** Only returned once, with status 201, by the create call. */
	secret?: string;
}

/** Longest webhook name Speakki accepts. */
export const WEBHOOK_NAME_MAX = 60;

export interface CreateWebhookBody extends IDataObject {
	url: string;
	events: string[];
	name?: string;
	all_assistants?: boolean;
	assistant_ids?: string[];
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
	expires_at: string;
	mime_type: string | null;
	filename: string | null;
	size_bytes: number | null;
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
	plan_required: 'Speakki does not allow this request for your organization',
	managed_in_dashboard:
		'This Speakki webhook was created in the Speakki dashboard and can only be changed there',
	managed_by_other_key: 'This Speakki webhook was created with a different API key',
	invalid_request: 'Speakki rejected the request because some values are invalid',
	not_found: 'The requested Speakki resource was not found',
	assistant_not_found: 'One of the selected Speakki assistants was not found',
	conflict: 'The request conflicts with the current state in Speakki',
	limit_reached: 'Your Speakki organization has reached the maximum number of webhooks',
	media_expired: 'The WhatsApp media file is no longer available',
	rate_limited: 'Too many requests to Speakki',
	internal_error: 'Speakki could not process the request right now',
};

/** Every scope a Speakki API key can have that the nodes use. */
export const SPEAKKI_SCOPES = {
	callsRead: 'calls:read',
	callsWrite: 'calls:write',
	callsControl: 'calls:control',
	contactsRead: 'contacts:read',
	appointmentsRead: 'appointments:read',
	webhooksRead: 'webhooks:read',
	webhooksWrite: 'webhooks:write',
	whatsappRead: 'whatsapp:read',
} as const;

const SCOPE_HINT =
	'Create an API key with this scope in the Speakki dashboard under Connections > Webhooks & API, then update the API key in the Speakki credential.';

const CALL_CONTROL_HINT =
	"'calls:control' is needed for the Call Starting event. It is optional and sensitive: Speakki then sends the caller's number, the contact and the assistant's instructions to n8n before the call.";

const ERROR_HINTS: Record<string, string> = {
	unauthorized:
		"Check the 'API Key' in the Speakki credential. It starts with spk_live_ and can be created in the Speakki dashboard.",
	insufficient_scope: SCOPE_HINT,
	plan_required: 'The API access may be turned off for your organization. Contact Speakki support.',
	managed_in_dashboard:
		'The Speakki Trigger only changes webhooks that n8n created. Edit or delete this webhook in the Speakki dashboard under Connections > Webhooks & API.',
	managed_by_other_key:
		'Only the API key that created a webhook can delete it. Use that key in the credential, or delete the webhook in the Speakki dashboard under Connections > Webhooks & API.',
	assistant_not_found:
		"Open 'Options > Assistant Names or IDs' and select the assistants again. An assistant may have been deleted or renamed.",
	limit_reached:
		'Speakki allows up to 20 webhooks per organization. Deactivate workflows you no longer need, or delete unused webhooks in the Speakki dashboard under Connections, then try again.',
	media_expired:
		'WhatsApp deletes media files after a while. Download the file soon after the message arrives.',
	rate_limited:
		'Each API key may send 120 requests per minute (30 per minute for starting calls and downloading media). Reduce the batch size or add a Wait node.',
	internal_error: 'Try again in a few minutes.',
};

const quote = (value: string) => `'${value}'`;

const stringList = (value: unknown): string[] =>
	Array.isArray(value) ? value.filter((entry): entry is string => typeof entry === 'string') : [];

function scopesInError(details: IDataObject | undefined): string[] {
	if (!details) return [];
	return [
		...stringList(details.missing_scopes),
		...stringList(details.any_of_scopes),
		...(typeof details.required_scope === 'string' ? [details.required_scope] : []),
	];
}

/** Readable message for the error codes whose `details` carry useful names. */
function messageFromDetails(code: string, details: IDataObject | undefined): string | undefined {
	if (!details) return undefined;
	if (code === 'insufficient_scope') {
		const missing = stringList(details.missing_scopes);
		if (missing.length > 1) {
			return `The Speakki API key is missing the scopes ${missing.map(quote).join(', ')}`;
		}
		if (missing.length === 1) {
			return `The Speakki API key is missing the scope ${quote(missing[0])}`;
		}
		const anyOf = Array.isArray(details.any_of_scopes)
			? (details.any_of_scopes as unknown[]).filter(
					(scope): scope is string => typeof scope === 'string',
				)
			: [];
		if (anyOf.length > 1) {
			return `The Speakki API key needs one of the scopes ${anyOf.map(quote).join(' or ')}`;
		}
		if (typeof details.required_scope === 'string') {
			return `The Speakki API key is missing the scope ${quote(details.required_scope)}`;
		}
	}
	if (code === 'conflict') {
		const endpoint =
			typeof details.endpoint_name === 'string' ? ` ${quote(details.endpoint_name)}` : '';
		const assistant =
			typeof details.assistant_name === 'string' ? ` ${quote(details.assistant_name)}` : '';
		if (endpoint !== '' || assistant !== '') {
			return `The Speakki webhook${endpoint} already receives 'Call Starting' for the assistant${assistant}`;
		}
	}
	return undefined;
}

const CONFLICT_HINT =
	'Speakki sends call.starting to only one webhook per assistant. Deactivate the other workflow that listens to call.starting, or delete its webhook in the Speakki dashboard under Connections, then activate this workflow again.';

/** Builds an n8n API error from a Speakki error response. */
export function buildApiError(node: INode, statusCode: number, body: unknown): NodeApiError {
	const parsed = (typeof body === 'object' && body !== null ? body : {}) as SpeakkiErrorBody;
	const code = parsed.error?.code ?? '';
	const serverMessage = parsed.error?.message;
	const details = parsed.error?.details;
	const detailMessage = messageFromDetails(code, details);
	const message =
		detailMessage ??
		ERROR_MESSAGES[code] ??
		(code !== ''
			? `Speakki declined the request (${code})`
			: `Speakki answered with HTTP status ${statusCode}`);
	const hint =
		code === 'conflict' && detailMessage !== undefined ? CONFLICT_HINT : ERROR_HINTS[code];
	const callControlHint =
		code === 'insufficient_scope' && scopesInError(details).includes(SPEAKKI_SCOPES.callsControl)
			? CALL_CONTROL_HINT
			: undefined;
	const parts = [
		hint,
		callControlHint,
		serverMessage ? `Speakki says: ${serverMessage}` : undefined,
	];
	const fields = details?.fields;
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
		timeout: REQUEST_TIMEOUT_MS,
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
		cursor =
			typeof page?.next_cursor === 'string' && page.next_cursor !== ''
				? page.next_cursor
				: undefined;
	} while (cursor && (limit === undefined || items.length < limit));

	return limit === undefined ? items : items.slice(0, limit);
}

// ---------- Endpoints ----------

export async function getMe(ctx: SpeakkiContext) {
	return await speakkiApiRequest<SpeakkiMe>(ctx, 'GET', SPEAKKI_PATHS.me);
}

export async function listWebhooks(ctx: SpeakkiContext) {
	return await speakkiApiRequestAllItems<SpeakkiWebhook>(
		ctx,
		SPEAKKI_PATHS.webhooks,
		{},
		{
			sendLimit: false,
		},
	);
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

export interface CreateWebhookResult {
	/** `true` for 201 (new webhook with secret), `false` for 200 (replay, no secret). */
	created: boolean;
	webhook: SpeakkiWebhook;
}

/**
 * 201 = new webhook including its signing secret. 200 = a webhook was already
 * created with this Idempotency-Key; Speakki returns it without the secret.
 * 409 `conflict` and 422 `limit_reached` throw a NodeApiError.
 */
export async function createWebhook(
	ctx: SpeakkiContext,
	body: CreateWebhookBody,
	idempotencyKey: string,
): Promise<CreateWebhookResult> {
	const response = await speakkiApiRequestWithStatus<SpeakkiWebhook>(
		ctx,
		'POST',
		SPEAKKI_PATHS.webhooks,
		{ body, headers: { 'Idempotency-Key': idempotencyKey } },
	);
	return { created: response.statusCode === 201, webhook: response.body };
}

export type DeleteWebhookOutcome =
	| 'deleted'
	| 'not_found'
	| 'managed_in_dashboard'
	| 'managed_by_other_key';

/**
 * 404 (already gone), 403 `managed_by_other_key` (created with a different
 * API key; only that key may delete it) and 403 `managed_in_dashboard` (created in the Speakki
 * dashboard, the API may not delete it) are returned, other errors thrown.
 */
export async function deleteWebhook(
	ctx: SpeakkiContext,
	id: string,
): Promise<DeleteWebhookOutcome> {
	const response = await speakkiApiRequestWithStatus<SpeakkiErrorBody>(
		ctx,
		'DELETE',
		SPEAKKI_PATHS.webhook(id),
		{ allowStatuses: [403, 404] },
	);
	if (response.statusCode === 404) return 'not_found';
	if (response.statusCode === 403) {
		const code = response.body?.error?.code;
		if (code === 'managed_in_dashboard' || code === 'managed_by_other_key') return code;
		throw buildApiError(ctx.getNode(), response.statusCode, response.body);
	}
	return 'deleted';
}

export async function getWebhookSamples(ctx: SpeakkiContext, event: string) {
	const page = await speakkiApiRequest<SpeakkiPage<IDataObject>>(
		ctx,
		'GET',
		SPEAKKI_PATHS.webhookSamples,
		{ qs: { event } },
	);
	return Array.isArray(page?.data) ? page.data : [];
}

/** Entry assistants that can receive calls and chats; for the trigger filter. */
export async function listWebhookAssistants(ctx: SpeakkiContext) {
	return await speakkiApiRequestAllItems<SpeakkiAssistant>(
		ctx,
		SPEAKKI_PATHS.webhookAssistants,
		{},
		{
			sendLimit: false,
		},
	);
}

/** Assistants that are ready for outbound calls. */
export async function listAssistants(ctx: SpeakkiContext) {
	return await speakkiApiRequestAllItems<SpeakkiAssistant>(
		ctx,
		SPEAKKI_PATHS.assistants,
		{},
		{
			sendLimit: false,
		},
	);
}

export async function listPhoneNumbers(ctx: SpeakkiContext) {
	return await speakkiApiRequestAllItems<SpeakkiPhoneNumber>(
		ctx,
		SPEAKKI_PATHS.phoneNumbers,
		{},
		{
			sendLimit: false,
		},
	);
}

export async function createCall(
	ctx: SpeakkiContext,
	body: CreateCallBody,
	idempotencyKey?: string,
) {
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
			timeout: REQUEST_TIMEOUT_MS,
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
		timeout: REQUEST_TIMEOUT_MS,
	})) as ArrayBuffer | Buffer;
	return Buffer.from(data as ArrayBuffer);
}
