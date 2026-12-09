import type {
	IDataObject,
	IExecuteFunctions,
	INodeExecutionData,
	JsonObject,
	INodeType,
	INodeTypeDescription,
} from 'n8n-workflow';
import { jsonParse, NodeApiError, NodeConnectionTypes, NodeOperationError } from 'n8n-workflow';

import { getPhoneNumbers, searchAssistants } from '../shared/methods';
import {
	createCall,
	downloadMediaFile,
	getAppointment,
	getCall,
	getContact,
	getConversation,
	getWhatsAppMediaLink,
	listAppointments,
	listAssistants,
	listCalls,
	listContacts,
	listConversations,
	type CreateCallBody,
} from '../shared/SpeakkiApi';
import { callFields, callOperations } from './descriptions/CallDescription';
import {
	appointmentFields,
	appointmentOperations,
	assistantFields,
	assistantOperations,
	contactFields,
	contactOperations,
	conversationFields,
	conversationOperations,
	whatsappMessageFields,
	whatsappMessageOperations,
} from './descriptions/ReadDescriptions';
import { simplifyAppointment, simplifyCall, simplifyConversation } from './simplify';

const HAS_OFFSET = /(Z|[+-]\d{2}:?\d{2})$/i;

/** Speakki needs ISO 8601 with offset; n8n date fields may come without one. */
function toIsoDateTime(value: unknown): string | undefined {
	if (typeof value !== 'string' || value.trim() === '') return undefined;
	const trimmed = value.trim();
	if (HAS_OFFSET.test(trimmed)) return trimmed;
	const parsed = new Date(trimmed);
	return Number.isNaN(parsed.getTime()) ? trimmed : parsed.toISOString();
}

function toObject(value: unknown): IDataObject | undefined {
	if (value === undefined || value === null || value === '') return undefined;
	if (typeof value === 'string') return jsonParse<IDataObject>(value);
	return value as IDataObject;
}

export class Speakki implements INodeType {
	description: INodeTypeDescription = {
		displayName: 'Speakki',
		name: 'speakki',
		icon: { light: 'file:../../icons/speakki.svg', dark: 'file:../../icons/speakki.dark.svg' },
		group: ['transform'],
		version: 1,
		subtitle: '={{$parameter["operation"] + ": " + $parameter["resource"]}}',
		description:
			'Start outbound calls and read conversations, contacts and appointments in Speakki',
		defaults: {
			name: 'Speakki',
		},
		usableAsTool: true,
		inputs: [NodeConnectionTypes.Main],
		outputs: [NodeConnectionTypes.Main],
		credentials: [
			{
				name: 'speakkiApi',
				required: true,
			},
		],
		properties: [
			{
				displayName: 'Resource',
				name: 'resource',
				type: 'options',
				noDataExpression: true,
				options: [
					{ name: 'Appointment', value: 'appointment' },
					{ name: 'Assistant', value: 'assistant' },
					{ name: 'Contact', value: 'contact' },
					{ name: 'Conversation', value: 'conversation' },
					{ name: 'Outbound Call', value: 'call' },
					{ name: 'WhatsApp Message', value: 'whatsappMessage' },
				],
				default: 'conversation',
			},
			...appointmentOperations,
			...appointmentFields,
			...assistantOperations,
			...assistantFields,
			...contactOperations,
			...contactFields,
			...conversationOperations,
			...conversationFields,
			...callOperations,
			...callFields,
			...whatsappMessageOperations,
			...whatsappMessageFields,
		],
	};

	methods = {
		loadOptions: {
			getPhoneNumbers,
		},
		listSearch: {
			searchAssistants,
		},
	};

	async execute(this: IExecuteFunctions): Promise<INodeExecutionData[][]> {
		const items = this.getInputData();
		const returnData: INodeExecutionData[] = [];

		for (let i = 0; i < items.length; i++) {
			try {
				const resource = this.getNodeParameter('resource', i) as string;
				const operation = this.getNodeParameter('operation', i) as string;
				const results = await executeOperation(this, resource, operation, i);
				for (const result of results) {
					returnData.push({ ...result, pairedItem: { item: i } });
				}
			} catch (error) {
				if (this.continueOnFail()) {
					returnData.push({
						json: { error: (error as Error).message },
						pairedItem: { item: i },
					});
					continue;
				}
				if (error instanceof NodeApiError) {
					error.context.itemIndex ??= i;
					throw new NodeApiError(this.getNode(), error as unknown as JsonObject, { itemIndex: i });
				}
				throw new NodeOperationError(this.getNode(), error as Error, { itemIndex: i });
			}
		}

		return [returnData];
	}
}

/** Returns the output items (without pairedItem) for one input item. */
async function executeOperation(
	ctx: IExecuteFunctions,
	resource: string,
	operation: string,
	i: number,
): Promise<INodeExecutionData[]> {
	const json = (data: IDataObject[]): INodeExecutionData[] =>
		data.map((entry) => ({ json: entry }));
	const limitFor = () =>
		ctx.getNodeParameter('returnAll', i, false)
			? undefined
			: (ctx.getNodeParameter('limit', i, 50) as number);
	const simplify = (fn: (data: IDataObject) => IDataObject) => (data: IDataObject) =>
		ctx.getNodeParameter('simplify', i, true) ? fn(data) : data;
	const dateFilters = (filters: IDataObject): IDataObject => ({
		...filters,
		from: toIsoDateTime(filters.from),
		to: toIsoDateTime(filters.to),
	});

	const key = `${resource}:${operation}`;
	switch (key) {
		// ----- Appointment -----
		case 'appointment:get': {
			const id = ctx.getNodeParameter('id', i) as string;
			return json([simplify(simplifyAppointment)(await getAppointment(ctx, id))]);
		}
		case 'appointment:getAll': {
			const filters = dateFilters(ctx.getNodeParameter('filters', i, {}) as IDataObject);
			const data = await listAppointments(ctx, filters, limitFor());
			return json(data.map(simplify(simplifyAppointment)));
		}

		// ----- Assistant -----
		case 'assistant:getAll': {
			const limit = limitFor();
			const data = await listAssistants(ctx);
			return json(limit === undefined ? data : data.slice(0, limit));
		}

		// ----- Contact -----
		case 'contact:get': {
			const id = ctx.getNodeParameter('id', i) as string;
			return json([await getContact(ctx, id)]);
		}
		case 'contact:getAll': {
			const filters = ctx.getNodeParameter('filters', i, {}) as IDataObject;
			return json(await listContacts(ctx, filters, limitFor()));
		}

		// ----- Conversation -----
		case 'conversation:get': {
			const id = ctx.getNodeParameter('id', i) as string;
			return json([simplify(simplifyConversation)(await getConversation(ctx, id))]);
		}
		case 'conversation:getAll': {
			const filters = dateFilters(ctx.getNodeParameter('filters', i, {}) as IDataObject);
			const data = await listConversations(ctx, filters, limitFor());
			return json(data.map(simplify(simplifyConversation)));
		}

		// ----- Outbound Call -----
		case 'call:start': {
			const body = buildCreateCallBody(ctx, i);
			const additionalFields = ctx.getNodeParameter('additionalFields', i, {}) as IDataObject;
			const idempotencyKey = (additionalFields.idempotencyKey as string | undefined)?.trim();
			return json([await createCall(ctx, body, idempotencyKey || undefined)]);
		}
		case 'call:get': {
			const id = ctx.getNodeParameter('id', i) as string;
			return json([simplify(simplifyCall)(await getCall(ctx, id))]);
		}
		case 'call:getAll': {
			const filters = ctx.getNodeParameter('filters', i, {}) as IDataObject;
			const data = await listCalls(ctx, filters, limitFor());
			return json(data.map(simplify(simplifyCall)));
		}

		// ----- WhatsApp Message -----
		case 'whatsappMessage:downloadMedia': {
			const messageId = ctx.getNodeParameter('id', i) as string;
			const binaryPropertyName = ctx.getNodeParameter('binaryPropertyName', i) as string;
			const link = await getWhatsAppMediaLink(ctx, messageId);
			if (!link?.url) {
				throw new NodeOperationError(
					ctx.getNode(),
					'This WhatsApp message has no media to download',
					{
						itemIndex: i,
						description:
							"Check the 'Message ID'. Only messages with an image, audio, video or document have media.",
					},
				);
			}
			const file = await downloadMediaFile(ctx, link.url);
			const binary = await ctx.helpers.prepareBinaryData(
				file,
				link.filename ?? undefined,
				link.mime_type ?? undefined,
			);
			return [
				{
					json: {
						message_id: messageId,
						filename: link.filename ?? binary.fileName ?? null,
						mime_type: link.mime_type ?? binary.mimeType ?? null,
						size_bytes: link.size_bytes ?? file.length,
					},
					binary: { [binaryPropertyName]: binary },
				},
			];
		}
	}

	throw new NodeOperationError(
		ctx.getNode(),
		`The operation '${operation}' is not supported for the resource '${resource}'`,
		{ itemIndex: i },
	);
}

function buildCreateCallBody(ctx: IExecuteFunctions, i: number): CreateCallBody {
	const assistantId = ctx.getNodeParameter('assistant', i, '', { extractValue: true }) as string;
	const to = (ctx.getNodeParameter('to', i) as string).trim();
	const variableEntries =
		(ctx.getNodeParameter('variables.variable', i, []) as Array<{ name: string; value: string }>) ??
		[];
	const additionalFields = ctx.getNodeParameter('additionalFields', i, {}) as IDataObject;

	const body: CreateCallBody = { assistant_id: assistantId, to };

	const variables: Record<string, string> = {};
	for (const entry of variableEntries) {
		const name = entry.name?.trim();
		if (name) variables[name] = String(entry.value ?? '');
	}
	if (Object.keys(variables).length > 0) body.variables = variables;

	if (additionalFields.fromNumberId) body.from_number_id = additionalFields.fromNumberId as string;
	if (additionalFields.maxAttempts !== undefined) {
		body.max_attempts = additionalFields.maxAttempts as number;
	}
	if (additionalFields.retryDelayMinutes !== undefined) {
		body.retry_delay_minutes = additionalFields.retryDelayMinutes as number;
	}
	const scheduledAt = toIsoDateTime(additionalFields.scheduledAt);
	if (scheduledAt) body.scheduled_at = scheduledAt;

	try {
		const metadata = toObject(additionalFields.metadata);
		if (metadata && Object.keys(metadata).length > 0) body.metadata = metadata;
	} catch {
		throw new NodeOperationError(
			ctx.getNode(),
			"The 'Metadata (JSON)' field does not contain valid JSON",
			{
				itemIndex: i,
				description: 'Enter a JSON object, for example {"customerNumber": "4711"}.',
			},
		);
	}

	return body;
}
