import type {
	ILoadOptionsFunctions,
	INodeListSearchResult,
	INodePropertyOptions,
} from 'n8n-workflow';

import { listAssistants, listPhoneNumbers, listWebhookAssistants } from './SpeakkiApi';

/** Trigger filter: every entry assistant, including inbound-only ones. */
export async function getWebhookAssistants(
	this: ILoadOptionsFunctions,
): Promise<INodePropertyOptions[]> {
	const assistants = await listWebhookAssistants(this);
	return assistants
		.map((assistant) => ({ name: assistant.name, value: assistant.id }))
		.sort((a, b) => a.name.localeCompare(b.name));
}

/** Start Outbound Call: only assistants that are ready for outbound calls. */
export async function searchAssistants(
	this: ILoadOptionsFunctions,
	filter?: string,
): Promise<INodeListSearchResult> {
	const assistants = await listAssistants(this);
	const needle = filter?.trim().toLowerCase() ?? '';
	return {
		results: assistants
			.filter((assistant) => needle === '' || assistant.name.toLowerCase().includes(needle))
			.map((assistant) => ({ name: assistant.name, value: assistant.id }))
			.sort((a, b) => a.name.localeCompare(b.name)),
	};
}

export async function getPhoneNumbers(
	this: ILoadOptionsFunctions,
): Promise<INodePropertyOptions[]> {
	const numbers = await listPhoneNumbers(this);
	return numbers.map((phoneNumber) => ({
		name: phoneNumber.label ? `${phoneNumber.label} (${phoneNumber.number})` : phoneNumber.number,
		value: phoneNumber.id,
	}));
}
