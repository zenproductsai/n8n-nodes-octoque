import type {
	IDataObject,
	IExecuteFunctions,
	IHookFunctions,
	IHttpRequestMethods,
	IHttpRequestOptions,
	ILoadOptionsFunctions,
	IWebhookFunctions,
	JsonObject,
} from 'n8n-workflow';
import { NodeApiError } from 'n8n-workflow';

import { apiErrorMessage, normaliseBaseUrl } from './build';

type Ctx = IExecuteFunctions | IHookFunctions | ILoadOptionsFunctions | IWebhookFunctions;

export interface RequestExtras {
	qs?: IDataObject;
	headers?: IDataObject;
	/** A ready body (a Buffer for uploads): sent as is, not as JSON. */
	rawBody?: Buffer;
	itemIndex?: number;
}

/** One call to the Octoque API with the node's credential. Errors keep Octoque's own plain message. */
export async function octoqueRequest(
	this: Ctx,
	method: IHttpRequestMethods,
	path: string,
	body?: IDataObject,
	extras: RequestExtras = {},
): Promise<IDataObject> {
	const credentials = await this.getCredentials('octoqueApi');
	const options: IHttpRequestOptions = {
		method,
		baseURL: normaliseBaseUrl(credentials.baseUrl),
		url: path,
		headers: {
			Accept: 'application/json',
			'User-Agent': 'n8n-nodes-octoque',
			...(extras.headers ?? {}),
		},
		json: true,
	};
	if (extras.qs && Object.keys(extras.qs).length) options.qs = extras.qs;
	if (extras.rawBody) {
		options.body = extras.rawBody;
		options.json = false;
	} else if (body !== undefined) {
		options.body = body;
	}
	try {
		const answer = (await this.helpers.httpRequestWithAuthentication.call(
			this,
			'octoqueApi',
			options,
		)) as unknown;
		if (typeof answer === 'string') {
			return answer ? (JSON.parse(answer) as IDataObject) : {};
		}
		if (Buffer.isBuffer(answer)) {
			const text = answer.toString('utf8');
			return text ? (JSON.parse(text) as IDataObject) : {};
		}
		return (answer as IDataObject) ?? {};
	} catch (error) {
		// Octoque answers errors as {"error": {"code", "message"}} with a message written for people: show it as is.
		const e = error as JsonObject & {
			context?: { data?: unknown };
			response?: { body?: unknown; data?: unknown };
			cause?: { response?: { data?: unknown; body?: unknown } };
		};
		const { code, message } = apiErrorMessage(
			e.context?.data ??
				e.response?.data ??
				e.response?.body ??
				e.cause?.response?.data ??
				e.cause?.response?.body,
		);
		const wrapped = new NodeApiError(this.getNode(), error as JsonObject, {
			itemIndex: extras.itemIndex,
		});
		if (message) wrapped.message = message;
		if (code) wrapped.description = `Octoque error code: ${code}`;
		throw wrapped;
	}
}
