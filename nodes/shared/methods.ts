import type {
	ILoadOptionsFunctions,
	INodeListSearchResult,
	INodePropertyOptions,
} from 'n8n-workflow';

import { listAssistants, listPhoneNumbers } from './SpeakkiApi';

export async function getAssistants(this: ILoadOptionsFunctions): Promise<INodePropertyOptions[]> {
	const assistants = await listAssistants(this);
	return assistants
		.map((assistant) => ({ name: assistant.name, value: assistant.id }))
		.sort((a, b) => a.name.localeCompare(b.name));
}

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

export async function getPhoneNumbers(this: ILoadOptionsFunctions): Promise<INodePropertyOptions[]> {
	const numbers = await listPhoneNumbers(this);
	return numbers.map((phoneNumber) => ({
		name: phoneNumber.label ? `${phoneNumber.label} (${phoneNumber.number})` : phoneNumber.number,
		value: phoneNumber.id,
	}));
}
