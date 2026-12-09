import type { IDataObject } from 'n8n-workflow';

const pick = (source: IDataObject, keys: string[]): IDataObject => {
	const result: IDataObject = {};
	for (const key of keys) {
		if (key in source) result[key] = source[key];
	}
	return result;
};

const nestedValue = (value: unknown, key: string): IDataObject[string] =>
	typeof value === 'object' && value !== null ? ((value as IDataObject)[key] ?? null) : null;

export function simplifyCall(call: IDataObject): IDataObject {
	return pick(call, [
		'id',
		'status',
		'to',
		'from',
		'assistant_id',
		'attempt_count',
		'last_result',
		'scheduled_at',
		'created_at',
		'finished_at',
	]);
}

export function simplifyConversation(conversation: IDataObject): IDataObject {
	return {
		...pick(conversation, [
			'id',
			'direction',
			'started_at',
			'duration_seconds',
			'phone_number',
			'caller_name',
			'assistant_name',
			'status',
		]),
		category: nestedValue(conversation.category, 'label'),
		summary: conversation.summary ?? null,
	};
}

export function simplifyAppointment(appointment: IDataObject): IDataObject {
	return {
		...pick(appointment, [
			'id',
			'type',
			'status',
			'title',
			'customer_name',
			'starts_at',
			'ends_at',
		]),
		service: nestedValue(appointment.service, 'name'),
		contact_id: appointment.contact_id ?? null,
		conversation_id: appointment.conversation_id ?? null,
	};
}
