import type {
	IAuthenticateGeneric,
	Icon,
	ICredentialTestRequest,
	ICredentialType,
	INodeProperties,
} from 'n8n-workflow';

export class SpeakkiApi implements ICredentialType {
	name = 'speakkiApi';

	displayName = 'SpeakKI API';

	icon: Icon = { light: 'file:../icons/speakki.svg', dark: 'file:../icons/speakki.dark.svg' };

	documentationUrl = 'https://github.com/SpeakKI/n8n-nodes-speakki#credentials';

	properties: INodeProperties[] = [
		{
			displayName: 'API Key',
			name: 'apiKey',
			type: 'string',
			typeOptions: { password: true },
			required: true,
			default: '',
			placeholder: 'e.g. spk_live_...',
			description:
				'Create an API key in the SpeakKI dashboard under Connections > Webhooks & API. It starts with spk_live_.',
		},
		{
			displayName:
				"Recommended scopes (the n8n preset in the SpeakKI dashboard): calls:read, calls:write, campaigns:read, contacts:read, appointments:read, webhooks:read, webhooks:write and whatsapp:read. Optional and sensitive: calls:control, only needed for the Call Starting event. It lets n8n receive the caller's number, the contact and the assistant's instructions before each call. The connection test only checks that the key is valid, not its scopes.",
			name: 'scopesNotice',
			type: 'notice',
			default: '',
		},
		{
			displayName: 'Base URL',
			name: 'baseUrl',
			type: 'string',
			required: true,
			default: 'https://api.speakki.de',
			description: 'Only change this if SpeakKI support asks you to',
		},
	];

	authenticate: IAuthenticateGeneric = {
		type: 'generic',
		properties: {
			headers: {
				Authorization: '=Bearer {{$credentials.apiKey}}',
			},
		},
	};

	test: ICredentialTestRequest = {
		request: {
			baseURL: '={{$credentials.baseUrl}}',
			url: '/v1/me',
			method: 'GET',
			timeout: 15000,
		},
	};
}
