import type {
	IAuthenticateGeneric,
	Icon,
	ICredentialTestRequest,
	ICredentialType,
	INodeProperties,
} from 'n8n-workflow';

export class OctoqueApi implements ICredentialType {
	name = 'octoqueApi';

	displayName = 'Octoque API';

	icon: Icon = { light: 'file:../icons/octoque.svg', dark: 'file:../icons/octoque.dark.svg' };

	documentationUrl = 'https://octoque.com/developers/n8n#credential';

	properties: INodeProperties[] = [
		{
			displayName: 'API Key',
			name: 'apiKey',
			type: 'string',
			typeOptions: { password: true },
			required: true,
			default: '',
			placeholder: 'oq_live_...',
			description:
				'Make one in Octoque under You, then Developers & AI. Give it post.read, post.write and post.publish, plus webhook.manage for the trigger.',
		},
		{
			displayName: 'Base URL',
			name: 'baseUrl',
			type: 'string',
			default: 'https://api.octoque.com',
			description: 'Leave as it is unless Octoque support gave you another address',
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

	// GET /v1/accounts: cheap, and fails with 401 for a wrong or revoked key (the health check needs no key).
	test: ICredentialTestRequest = {
		request: {
			baseURL: '={{$credentials.baseUrl.replace(/\\/+$/, "").replace(/\\/v1$/, "")}}',
			url: '/v1/accounts',
			method: 'GET',
		},
	};
}
