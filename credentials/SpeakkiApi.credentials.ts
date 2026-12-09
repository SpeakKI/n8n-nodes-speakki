import type {
	IAuthenticateGeneric,
	Icon,
	ICredentialTestRequest,
	ICredentialType,
	INodeProperties,
} from 'n8n-workflow';

export class SpeakkiApi implements ICredentialType {
	name = 'speakkiApi';

	displayName = 'Speakki API';

	icon: Icon = { light: 'file:../icons/speakki.svg', dark: 'file:../icons/speakki.dark.svg' };

	documentationUrl = 'https://github.com/SPEAKKI_GITHUB_ORG/n8n-nodes-speakki#credentials';

	properties: INodeProperties[] = [
		{
			displayName: 'API Key',
			name: 'apiKey',
			type: 'string',
			typeOptions: { password: true },
			required: true,
			default: '',
			placeholder: 'e.g. spk_live_...',
			description: 'Create an API key in the Speakki dashboard. It starts with spk_live_.',
		},
		{
			displayName: 'Base URL',
			name: 'baseUrl',
			type: 'string',
			required: true,
			default: 'https://api.speakki.de',
			description: 'Only change this if Speakki support asks you to',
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
		},
	};
}
