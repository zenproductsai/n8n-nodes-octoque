import {
	NodeApiError,
	NodeConnectionTypes,
	type JsonObject,
	type IDataObject,
	type IHookFunctions,
	type INodeType,
	type INodeTypeDescription,
	type IWebhookFunctions,
	type IWebhookResponseData,
} from 'n8n-workflow';

import { EVENTS } from '../shared/build';
import { SIGNATURE_HEADER, verifySignature } from '../shared/signature';
import { octoqueRequest } from '../shared/transport';

interface Saved {
	endpointId?: string;
	secret?: string;
	url?: string;
}

/**
 * Starts a workflow when a post changes in Octoque. On activate it adds an Octoque webhook endpoint for this
 * workflow's URL (POST /v1/webhook-endpoints) and keeps the endpoint's signing secret in the node's static data; on
 * deactivate it deletes the endpoint. Every request is checked against the Octoque-Signature header before it runs.
 */
export class OctoqueTrigger implements INodeType {
	description: INodeTypeDescription = {
		displayName: 'Octoque Trigger',
		name: 'octoqueTrigger',
		icon: { light: 'file:../../icons/octoque.svg', dark: 'file:../../icons/octoque.dark.svg' },
		group: ['trigger'],
		version: 1,
		subtitle: '={{$parameter["events"].join(", ")}}',
		description:
			'Starts the workflow when a post is scheduled, goes live, fails or needs approval in Octoque',
		defaults: {
			name: 'Octoque Trigger',
		},
		inputs: [],
		outputs: [NodeConnectionTypes.Main],
		credentials: [
			{
				name: 'octoqueApi',
				required: true,
			},
		],
		webhooks: [
			{
				name: 'default',
				httpMethod: 'POST',
				responseMode: 'onReceived',
				path: 'webhook',
			},
		],
		properties: [
			{
				displayName:
					'Octoque sends webhooks only to public https addresses. On self-hosted n8n, set WEBHOOK_URL to your public address. The API key needs the webhook.manage scope, and webhooks are on every paid plan.',
				name: 'notice',
				type: 'notice',
				default: '',
			},
			{
				displayName: 'Events',
				name: 'events',
				type: 'multiOptions',
				required: true,
				default: ['post.published', 'post.failed'],
				options: EVENTS,
				description: 'Which changes start this workflow',
			},
			{
				displayName: 'Options',
				name: 'options',
				type: 'collection',
				placeholder: 'Add Option',
				default: {},
				options: [
					{
						displayName: 'Include Test Events',
						name: 'includeTests',
						type: 'boolean',
						default: true,
						description:
							'Whether to also run for the test event sent by the Send test button in Octoque (type webhook.test)',
					},
				],
			},
		],
	};

	webhookMethods = {
		default: {
			async checkExists(this: IHookFunctions): Promise<boolean> {
				const saved = this.getWorkflowStaticData('node') as Saved;
				const url = this.getNodeWebhookUrl('default');
				if (!saved.endpointId || !saved.secret) return false;
				try {
					const endpoint = await octoqueRequest.call(
						this,
						'GET',
						`/v1/webhook-endpoints/${encodeURIComponent(saved.endpointId)}`,
					);
					const events = this.getNodeParameter('events', []) as string[];
					const same =
						endpoint.url === url &&
						endpoint.active === true &&
						events.length === ((endpoint.events as string[]) ?? []).length &&
						events.every((e) => ((endpoint.events as string[]) ?? []).includes(e));
					if (same) return true;
					// Out of date (another URL, other events or turned off): remove it so `create` makes a fresh one.
					await octoqueRequest.call(
						this,
						'DELETE',
						`/v1/webhook-endpoints/${encodeURIComponent(saved.endpointId)}`,
					);
				} catch (error) {
					const status = (error as { httpCode?: string }).httpCode;
					if (status !== '404') throw new NodeApiError(this.getNode(), error as JsonObject);
				}
				delete saved.endpointId;
				delete saved.secret;
				delete saved.url;
				return false;
			},

			async create(this: IHookFunctions): Promise<boolean> {
				const url = this.getNodeWebhookUrl('default') as string;
				const events = this.getNodeParameter('events', []) as string[];
				const workflow = this.getWorkflow();
				const description = `n8n: ${workflow.name ?? workflow.id ?? 'workflow'}`.slice(0, 100);
				const answer = await octoqueRequest.call(this, 'POST', '/v1/webhook-endpoints', {
					url,
					events,
					description,
				});
				if (!answer.id || !answer.secret) return false;
				const saved = this.getWorkflowStaticData('node') as Saved;
				saved.endpointId = String(answer.id);
				saved.secret = String(answer.secret);
				saved.url = url;
				return true;
			},

			async delete(this: IHookFunctions): Promise<boolean> {
				const saved = this.getWorkflowStaticData('node') as Saved;
				if (saved.endpointId) {
					try {
						await octoqueRequest.call(
							this,
							'DELETE',
							`/v1/webhook-endpoints/${encodeURIComponent(saved.endpointId)}`,
						);
					} catch (error) {
						const status = (error as { httpCode?: string }).httpCode;
						if (status !== '404') return false;
					}
				}
				delete saved.endpointId;
				delete saved.secret;
				delete saved.url;
				return true;
			},
		},
	};

	async webhook(this: IWebhookFunctions): Promise<IWebhookResponseData> {
		const req = this.getRequestObject() as unknown as { rawBody?: Buffer | string; body?: unknown };
		const res = this.getResponseObject();
		const saved = this.getWorkflowStaticData('node') as Saved;
		const headers = this.getHeaderData() as IDataObject;
		const signature = headers[SIGNATURE_HEADER] as string | undefined;

		// The signature covers the exact bytes Octoque sent. n8n keeps them as rawBody; the JSON fallback matches
		// Octoque's compact encoding for every payload it sends.
		const raw = req.rawBody ?? JSON.stringify(req.body ?? {});
		if (!saved.secret || !verifySignature(saved.secret, raw, signature)) {
			res
				.status(401)
				.json({ error: { code: 'bad_signature', message: 'Signature check failed.' } });
			return { noWebhookResponse: true };
		}

		const payload = this.getBodyData() as IDataObject;
		const options = this.getNodeParameter('options', {}) as IDataObject;
		const events = this.getNodeParameter('events', []) as string[];
		const type = String(payload.type ?? headers['octoque-event'] ?? '');
		const isTest = type === 'webhook.test';
		if ((isTest && options.includeTests === false) || (!isTest && !events.includes(type))) {
			return { webhookResponse: { received: true, skipped: true } };
		}

		return {
			workflowData: [
				this.helpers.returnJsonArray({
					...payload,
					delivery_id: (headers['octoque-delivery'] as string) ?? null,
				}),
			],
		};
	}
}
