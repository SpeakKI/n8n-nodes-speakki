import type { INodeProperties } from 'n8n-workflow';

import { idField, paginationFields, simplifyField } from './common';

const show = (operation: string[]) => ({ show: { resource: ['call'], operation } });

export const callOperations: INodeProperties[] = [
	{
		displayName: 'Operation',
		name: 'operation',
		type: 'options',
		noDataExpression: true,
		displayOptions: { show: { resource: ['call'] } },
		options: [
			{
				name: 'Get',
				value: 'get',
				description: 'Retrieve an outbound call with its status and attempts',
				action: 'Get outbound call',
			},
			{
				name: 'Get Many',
				value: 'getAll',
				description: 'Retrieve a list of outbound calls, newest first',
				action: 'Get many outbound calls',
			},
			{
				name: 'Start',
				value: 'start',
				description: 'Let an assistant call a phone number now or at a planned time',
				action: 'Start outbound call',
			},
		],
		default: 'start',
	},
];

export const callFields: INodeProperties[] = [
	// ----- start -----
	{
		displayName: 'Assistant',
		name: 'assistant',
		type: 'resourceLocator',
		required: true,
		default: { mode: 'list', value: '' },
		description: 'The assistant that places the call. Only assistants ready for outbound calls are listed.',
		displayOptions: show(['start']),
		modes: [
			{
				displayName: 'From List',
				name: 'list',
				type: 'list',
				typeOptions: {
					searchListMethod: 'searchAssistants',
					searchable: true,
				},
			},
			{
				displayName: 'ID',
				name: 'id',
				type: 'string',
				placeholder: 'e.g. 5e2a9c1b-7f43-4c1d-8b0a-3d9e6f2a1c44',
			},
		],
	},
	{
		displayName: 'Phone Number',
		name: 'to',
		type: 'string',
		required: true,
		default: '',
		placeholder: 'e.g. +4915112345678',
		description:
			'The number to call, ideally in E.164 format. Only numbers in Germany, Austria and Switzerland are allowed.',
		displayOptions: show(['start']),
	},
	{
		displayName: 'Variables',
		name: 'variables',
		type: 'fixedCollection',
		placeholder: 'Add Variable',
		default: {},
		typeOptions: { multipleValues: true },
		description:
			"Values for the assistant's placeholders, for example a customer name. Every placeholder of the assistant needs a value.",
		displayOptions: show(['start']),
		options: [
			{
				displayName: 'Variable',
				name: 'variable',
				values: [
					{
						displayName: 'Name',
						name: 'name',
						type: 'string',
						default: '',
						placeholder: 'e.g. name',
					},
					{
						displayName: 'Value',
						name: 'value',
						type: 'string',
						default: '',
						placeholder: 'e.g. Nathan Smith',
					},
				],
			},
		],
	},
	{
		displayName: 'Additional Fields',
		name: 'additionalFields',
		type: 'collection',
		placeholder: 'Add Field',
		default: {},
		displayOptions: show(['start']),
		options: [
			{
				displayName: 'Caller Number Name or ID',
				name: 'fromNumberId',
				type: 'options',
				default: '',
				typeOptions: { loadOptionsMethod: 'getPhoneNumbers' },
				description:
					'Your number the call comes from. Defaults to the number of the assistant. Choose from the list, or specify an ID using an <a href="https://docs.n8n.io/code/expressions/">expression</a>.',
			},
			{
				displayName: 'Idempotency Key',
				name: 'idempotencyKey',
				type: 'string',
				default: '',
				placeholder: 'e.g. order-4711-reminder',
				description:
					'A unique key for this call. If the same key is sent again, SpeakKI returns the existing call instead of calling twice.',
			},
			{
				displayName: 'Max Attempts',
				name: 'maxAttempts',
				type: 'number',
				default: 1,
				typeOptions: { minValue: 1, maxValue: 3 },
				description: 'How often SpeakKI tries to reach the number in total',
			},
			{
				displayName: 'Metadata (JSON)',
				name: 'metadata',
				type: 'json',
				default: '{}',
				description:
					'Your own data. SpeakKI returns it unchanged with the call and in the Outbound Call Finished event.',
			},
			{
				displayName: 'Retry Delay (Minutes)',
				name: 'retryDelayMinutes',
				type: 'number',
				default: 120,
				typeOptions: { minValue: 120, maxValue: 10080 },
				description: 'Minutes between two attempts',
			},
			{
				displayName: 'Scheduled At',
				name: 'scheduledAt',
				type: 'dateTime',
				default: '',
				description:
					'When to start the call, within the calling hours (Monday to Saturday, 8:00 to 20:00 German time). Leave empty to call now.',
			},
		],
	},

	// ----- get -----
	idField('call', ['get'], 'Call ID', 'The ID of the outbound call'),

	// ----- getAll -----
	...paginationFields('call'),
	{
		displayName: 'Filters',
		name: 'filters',
		type: 'collection',
		placeholder: 'Add Filter',
		default: {},
		displayOptions: show(['getAll']),
		options: [
			{
				displayName: 'Campaign ID',
				name: 'campaign_id',
				type: 'string',
				default: '',
				description: 'Only return calls of this campaign',
			},
			{
				displayName: 'Status',
				name: 'status',
				type: 'options',
				default: 'completed',
				options: [
					{ name: 'Blocked', value: 'blocked' },
					{ name: 'Canceled', value: 'canceled' },
					{ name: 'Completed', value: 'completed' },
					{ name: 'Dialing', value: 'dialing' },
					{ name: 'In Progress', value: 'in_progress' },
					{ name: 'Not Reached', value: 'not_reached' },
					{ name: 'Queued', value: 'queued' },
				],
				description: 'Only return calls with this status',
			},
		],
	},
	simplifyField('call', ['get', 'getAll']),
];
