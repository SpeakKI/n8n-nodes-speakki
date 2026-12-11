import type { INodePropertyOptions } from 'n8n-workflow';

/** Synchronous event: SpeakKI waits for the HTTP response and uses its body. */
export const CALL_STARTING_EVENT = 'call.starting';

/** Event types a SpeakKI webhook can subscribe to, sorted by name. */
export const SPEAKKI_EVENTS: INodePropertyOptions[] = [
	{
		name: 'Appointment Booked',
		value: 'appointment.booked',
		description: 'An assistant booked an appointment',
	},
	{
		name: 'Appointment Canceled',
		value: 'appointment.canceled',
		description: 'An appointment was canceled',
	},
	{
		name: 'Appointment Rescheduled',
		value: 'appointment.rescheduled',
		description: 'An appointment was moved to a new time',
	},
	{
		name: 'Call Ended',
		value: 'call.ended',
		description:
			'A call ended, with summary, captured data and transcript (if recording is enabled)',
	},
	{
		name: 'Call Started',
		value: 'call.started',
		description: 'An assistant answered or placed a call',
	},
	{
		name: 'Call Starting (Respond With Caller Data)',
		value: CALL_STARTING_EVENT,
		description:
			'A call is about to start. SpeakKI waits up to 4 seconds for your response, for example to pass customer data to the assistant.',
	},
	{
		name: 'Outbound Call Finished',
		value: 'outbound_call.finished',
		description: 'An outbound call was completed, not reached, blocked or canceled',
	},
	{
		name: 'Outbound Campaign Finished',
		value: 'outbound_campaign.finished',
		description: 'An outbound campaign was completed or canceled',
	},
	{
		name: 'WhatsApp Capture Completed',
		value: 'whatsapp.capture.completed',
		description: 'An assistant finished capturing data in a WhatsApp conversation',
	},
	{
		name: 'WhatsApp Handover',
		value: 'whatsapp.handover',
		description: 'An assistant handed a WhatsApp conversation over to your team',
	},
	{
		name: 'WhatsApp Message Received',
		value: 'whatsapp.message.received',
		description: 'A customer sent a WhatsApp message',
	},
	{
		name: 'WhatsApp Message Sent',
		value: 'whatsapp.message.sent',
		description: 'The assistant or your team sent a WhatsApp message',
	},
];
