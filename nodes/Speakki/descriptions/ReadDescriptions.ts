import type { INodeProperties } from 'n8n-workflow';

import { idField, paginationFields, simplifyField } from './common';

const dateRangeFilters: INodeProperties[] = [
	{
		displayName: 'Starts After',
		name: 'from',
		type: 'dateTime',
		default: '',
		description: 'Only return entries that start at or after this time',
	},
	{
		displayName: 'Starts Before',
		name: 'to',
		type: 'dateTime',
		default: '',
		description: 'Only return entries that start before this time',
	},
];

// ---------- Appointment ----------

export const appointmentOperations: INodeProperties[] = [
	{
		displayName: 'Operation',
		name: 'operation',
		type: 'options',
		noDataExpression: true,
		displayOptions: { show: { resource: ['appointment'] } },
		options: [
			{
				name: 'Get',
				value: 'get',
				description: 'Retrieve an appointment',
				action: 'Get appointment',
			},
			{
				name: 'Get Many',
				value: 'getAll',
				description: 'Retrieve a list of appointments, ordered by start time',
				action: 'Get many appointments',
			},
		],
		default: 'getAll',
	},
];

export const appointmentFields: INodeProperties[] = [
	idField('appointment', ['get'], 'Appointment ID', 'The ID of the appointment'),
	...paginationFields('appointment'),
	{
		displayName: 'Filters',
		name: 'filters',
		type: 'collection',
		placeholder: 'Add Filter',
		default: {},
		displayOptions: { show: { resource: ['appointment'], operation: ['getAll'] } },
		options: [
			...dateRangeFilters,
			{
				displayName: 'Status',
				name: 'status',
				type: 'options',
				default: 'planned',
				options: [
					{ name: 'Canceled', value: 'canceled' },
					{ name: 'Done', value: 'done' },
					{ name: 'Planned', value: 'planned' },
				],
				description: 'Only return appointments with this status',
			},
		],
	},
	simplifyField('appointment', ['get', 'getAll']),
];

// ---------- Assistant ----------

export const assistantOperations: INodeProperties[] = [
	{
		displayName: 'Operation',
		name: 'operation',
		type: 'options',
		noDataExpression: true,
		displayOptions: { show: { resource: ['assistant'] } },
		options: [
			{
				name: 'Get Many',
				value: 'getAll',
				description: 'Retrieve a list of assistants that are ready for outbound calls',
				action: 'Get many assistants',
			},
		],
		default: 'getAll',
	},
];

export const assistantFields: INodeProperties[] = [...paginationFields('assistant')];

// ---------- Contact ----------

export const contactOperations: INodeProperties[] = [
	{
		displayName: 'Operation',
		name: 'operation',
		type: 'options',
		noDataExpression: true,
		displayOptions: { show: { resource: ['contact'] } },
		options: [
			{
				name: 'Get',
				value: 'get',
				description: 'Retrieve a contact',
				action: 'Get contact',
			},
			{
				name: 'Get Many',
				value: 'getAll',
				description: 'Retrieve a list of contacts from the phone book',
				action: 'Get many contacts',
			},
		],
		default: 'getAll',
	},
];

export const contactFields: INodeProperties[] = [
	idField('contact', ['get'], 'Contact ID', 'The ID of the contact'),
	...paginationFields('contact'),
	{
		displayName: 'Filters',
		name: 'filters',
		type: 'collection',
		placeholder: 'Add Filter',
		default: {},
		displayOptions: { show: { resource: ['contact'], operation: ['getAll'] } },
		options: [
			{
				displayName: 'Phone Number',
				name: 'phone',
				type: 'string',
				default: '',
				placeholder: 'e.g. +4915112345678',
				description: 'Only return the contact with exactly this phone number',
			},
			{
				displayName: 'Search Term',
				name: 'q',
				type: 'string',
				default: '',
				placeholder: 'e.g. Smith',
				description: 'Search in name, company, phone number and email',
			},
		],
	},
];

// ---------- Conversation ----------

export const conversationOperations: INodeProperties[] = [
	{
		displayName: 'Operation',
		name: 'operation',
		type: 'options',
		noDataExpression: true,
		displayOptions: { show: { resource: ['conversation'] } },
		options: [
			{
				name: 'Get',
				value: 'get',
				description: 'Retrieve a conversation',
				action: 'Get conversation',
			},
			{
				name: 'Get Many',
				value: 'getAll',
				description: 'Retrieve a list of inbound and outbound phone conversations, newest first',
				action: 'Get many conversations',
			},
		],
		default: 'getAll',
	},
];

export const conversationFields: INodeProperties[] = [
	idField(
		'conversation',
		['get'],
		'Conversation ID',
		"The ID of the conversation. In the Call Ended event this is 'call.interactionId'.",
	),
	...paginationFields('conversation'),
	{
		displayName: 'Filters',
		name: 'filters',
		type: 'collection',
		placeholder: 'Add Filter',
		default: {},
		displayOptions: { show: { resource: ['conversation'], operation: ['getAll'] } },
		options: [
			{
				displayName: 'Direction',
				name: 'direction',
				type: 'options',
				default: 'inbound',
				options: [
					{ name: 'Inbound', value: 'inbound' },
					{ name: 'Outbound', value: 'outbound' },
				],
				description: 'Only return inbound or only outbound conversations',
			},
			...dateRangeFilters,
		],
	},
	simplifyField('conversation', ['get', 'getAll']),
];

// ---------- WhatsApp Message ----------

export const whatsappMessageOperations: INodeProperties[] = [
	{
		displayName: 'Operation',
		name: 'operation',
		type: 'options',
		noDataExpression: true,
		displayOptions: { show: { resource: ['whatsappMessage'] } },
		options: [
			{
				name: 'Download Media',
				value: 'downloadMedia',
				description: 'Download the image, audio or document attached to a WhatsApp message',
				action: 'Download message media',
			},
		],
		default: 'downloadMedia',
	},
];

export const whatsappMessageFields: INodeProperties[] = [
	idField(
		'whatsappMessage',
		['downloadMedia'],
		'Message ID',
		'The ID of the WhatsApp message. In WhatsApp events it is in message.media.messageId.',
	),
	{
		displayName: 'Put Output File in Field',
		name: 'binaryPropertyName',
		type: 'string',
		required: true,
		default: 'data',
		hint: 'The name of the output binary field to put the file in',
		displayOptions: { show: { resource: ['whatsappMessage'], operation: ['downloadMedia'] } },
	},
];
