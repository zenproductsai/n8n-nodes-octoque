import {
	NodeApiError,
	NodeConnectionTypes,
	NodeOperationError,
	type IDataObject,
	type IExecuteFunctions,
	type ILoadOptionsFunctions,
	type INodeExecutionData,
	type INodePropertyOptions,
	type INodeType,
	type INodeTypeDescription,
	type JsonObject,
} from 'n8n-workflow';

import {
	buildPostBody,
	fileNameFromUrl,
	listPostsQuery,
	multipartFile,
	PLATFORMS,
	sendRequest,
	splitList,
	type Account,
	type AccountOptions,
	type PlatformCaption,
	type When,
} from '../shared/build';
import { octoqueRequest } from '../shared/transport';
import { properties } from './Octoque.properties';

const platformName = (value: string) => PLATFORMS.find((p) => p.value === value)?.name ?? value;

async function listAccounts(this: IExecuteFunctions | ILoadOptionsFunctions): Promise<Account[]> {
	const answer = await octoqueRequest.call(this, 'GET', '/v1/accounts');
	return ((answer.data as IDataObject[]) ?? []).map((a) => ({
		id: String(a.id),
		platform: String(a.platform),
		handle: (a.handle as string) ?? null,
	}));
}

/** Upload one file to POST /v1/media and answer with its id. */
async function uploadFile(
	this: IExecuteFunctions,
	data: Buffer,
	fileName: string,
	mimeType: string,
	itemIndex: number,
): Promise<IDataObject> {
	const { body, contentType } = multipartFile(data, fileName, mimeType);
	return await octoqueRequest.call(this, 'POST', '/v1/media', undefined, {
		rawBody: body,
		headers: { 'Content-Type': contentType },
		itemIndex,
	});
}

async function uploadFromBinary(
	this: IExecuteFunctions,
	itemIndex: number,
	property: string,
): Promise<IDataObject> {
	const meta = this.helpers.assertBinaryData(itemIndex, property);
	const data = await this.helpers.getBinaryDataBuffer(itemIndex, property);
	const name = meta.fileName || `upload.${meta.fileExtension || 'bin'}`;
	return await uploadFile.call(this, data, name, meta.mimeType, itemIndex);
}

async function uploadFromUrl(
	this: IExecuteFunctions,
	itemIndex: number,
	url: string,
): Promise<IDataObject> {
	if (!/^https?:\/\//i.test(url)) {
		throw new NodeOperationError(
			this.getNode(),
			`"${url}" isn't a web address. Use one that starts with https://.`,
			{
				itemIndex,
			},
		);
	}
	const response = (await this.helpers.httpRequest({
		method: 'GET',
		url,
		encoding: 'arraybuffer',
		returnFullResponse: true,
	})) as { body: ArrayBuffer | Buffer; headers: Record<string, string | string[] | undefined> };
	const data = Buffer.isBuffer(response.body) ? response.body : Buffer.from(response.body);
	const header = response.headers?.['content-type'];
	const mimeType = (Array.isArray(header) ? header[0] : header) ?? 'application/octet-stream';
	return await uploadFile.call(
		this,
		data,
		fileNameFromUrl(url, mimeType),
		mimeType.split(';')[0],
		itemIndex,
	);
}

async function uploadMedia(
	this: IExecuteFunctions,
	itemIndex: number,
	source: string,
): Promise<IDataObject[]> {
	const out: IDataObject[] = [];
	if (source === 'binary') {
		for (const property of splitList(
			this.getNodeParameter('binaryProperties', itemIndex, 'data'),
		)) {
			out.push(await uploadFromBinary.call(this, itemIndex, property));
		}
	} else if (source === 'url') {
		for (const url of splitList(this.getNodeParameter('mediaUrls', itemIndex, ''))) {
			out.push(await uploadFromUrl.call(this, itemIndex, url));
		}
	}
	return out;
}

function sendTime(this: IExecuteFunctions, itemIndex: number, when: When): string | undefined {
	return when === 'time'
		? (this.getNodeParameter('scheduledAt', itemIndex, '') as string)
		: undefined;
}

async function createPost(this: IExecuteFunctions, i: number): Promise<IDataObject> {
	const accountIds = this.getNodeParameter('accountIds', i, []) as string[];
	const caption = this.getNodeParameter('caption', i, '') as string;
	const when = this.getNodeParameter('when', i, 'goldenHour') as When;
	const source = this.getNodeParameter('mediaSource', i, 'none') as string;
	const platformCaptions =
		((this.getNodeParameter('platformCaptions', i, {}) as IDataObject).caption as
			| PlatformCaption[]
			| undefined) ?? [];
	const accountOptionRows =
		((this.getNodeParameter('accountOptions', i, {}) as IDataObject).option as
			| Array<{ accountId: string; options: string | IDataObject }>
			| undefined) ?? [];
	const extra = this.getNodeParameter('options', i, {}) as IDataObject;

	const accountOptions: AccountOptions[] = accountOptionRows.map((row) => {
		let options: unknown = row.options;
		if (typeof options === 'string') {
			try {
				options = options.trim() ? JSON.parse(options) : {};
			} catch {
				throw new NodeOperationError(
					this.getNode(),
					`The platform options for one account aren't valid JSON.`,
					{
						itemIndex: i,
					},
				);
			}
		}
		if (!options || typeof options !== 'object' || Array.isArray(options)) {
			throw new NodeOperationError(
				this.getNode(),
				'Platform options must be a JSON object, like {"board_id": "..."}.',
				{
					itemIndex: i,
				},
			);
		}
		return { accountId: row.accountId, options: options as Record<string, unknown> };
	});

	let mediaIds: string[] = [];
	if (source === 'ids') {
		mediaIds = splitList(this.getNodeParameter('mediaIds', i, ''));
	} else if (source === 'binary' || source === 'url') {
		mediaIds = (await uploadMedia.call(this, i, source)).map((m) => String(m.id));
	}

	const accounts = platformCaptions.length ? await listAccounts.call(this) : undefined;
	let body;
	try {
		body = buildPostBody({
			caption,
			accountIds,
			mediaIds,
			platformCaptions,
			accountOptions,
			accounts,
		});
	} catch (error) {
		throw new NodeOperationError(this.getNode(), (error as Error).message, { itemIndex: i });
	}
	const headers: IDataObject = {};
	if (extra.idempotencyKey) headers['Idempotency-Key'] = String(extra.idempotencyKey);
	const draft = await octoqueRequest.call(
		this,
		'POST',
		'/v1/posts',
		body as unknown as IDataObject,
		{
			headers,
			itemIndex: i,
		},
	);

	let send;
	try {
		send = sendRequest(String(draft.id), when, sendTime.call(this, i, when));
	} catch (error) {
		throw new NodeOperationError(this.getNode(), (error as Error).message, { itemIndex: i });
	}
	// A repeat with the same idempotency key returns the post it already made: if that one was sent, leave it be.
	if (!send || (draft.status && draft.status !== 'draft')) return draft;
	try {
		return await octoqueRequest.call(
			this,
			send.method,
			send.path,
			send.body as IDataObject | undefined,
			{
				itemIndex: i,
			},
		);
	} catch (error) {
		const e = error as NodeApiError;
		e.description =
			`The post was saved as a draft (id ${String(draft.id)}), so nothing is lost: fix the problem and use Post, then Send on it. ${e.description ?? ''}`.trim();
		throw e;
	}
}

export class Octoque implements INodeType {
	description: INodeTypeDescription = {
		displayName: 'Octoque',
		name: 'octoque',
		icon: { light: 'file:../../icons/octoque.svg', dark: 'file:../../icons/octoque.dark.svg' },
		group: ['output'],
		version: 1,
		subtitle: '={{$parameter["operation"] + ": " + $parameter["resource"]}}',
		description:
			'Schedule videos and posts to Instagram, TikTok, YouTube, LinkedIn, X and more, each at its golden hour',
		defaults: {
			name: 'Octoque',
		},
		usableAsTool: true,
		inputs: [NodeConnectionTypes.Main],
		outputs: [NodeConnectionTypes.Main],
		credentials: [
			{
				name: 'octoqueApi',
				required: true,
			},
		],
		properties,
	};

	methods = {
		loadOptions: {
			async getAccounts(this: ILoadOptionsFunctions): Promise<INodePropertyOptions[]> {
				const accounts = await listAccounts.call(this);
				return accounts.map((a) => ({
					name: `${a.handle ? '@' + a.handle.replace(/^@/, '') : a.id} (${platformName(a.platform)})`,
					value: a.id,
				}));
			},
		},
	};

	async execute(this: IExecuteFunctions): Promise<INodeExecutionData[][]> {
		const items = this.getInputData();
		const returnData: INodeExecutionData[] = [];

		for (let i = 0; i < items.length; i++) {
			try {
				const resource = this.getNodeParameter('resource', i) as string;
				const operation = this.getNodeParameter('operation', i) as string;
				const push = (data: IDataObject | IDataObject[]) => {
					for (const json of Array.isArray(data) ? data : [data]) {
						returnData.push({ json, pairedItem: { item: i } });
					}
				};
				const postPath = () =>
					`/v1/posts/${encodeURIComponent(this.getNodeParameter('postId', i) as string)}`;

				if (resource === 'account' && operation === 'getAll') {
					const answer = await octoqueRequest.call(this, 'GET', '/v1/accounts', undefined, {
						itemIndex: i,
					});
					push((answer.data as IDataObject[]) ?? []);
				} else if (resource === 'post' && operation === 'create') {
					push(await createPost.call(this, i));
				} else if (resource === 'post' && operation === 'send') {
					const when = this.getNodeParameter('sendWhen', i, 'goldenHour') as When;
					const postId = this.getNodeParameter('postId', i) as string;
					const send = sendRequest(postId, when, sendTime.call(this, i, when));
					if (send) {
						push(
							await octoqueRequest.call(
								this,
								send.method,
								send.path,
								send.body as IDataObject | undefined,
								{
									itemIndex: i,
								},
							),
						);
					}
				} else if (resource === 'post' && operation === 'get') {
					push(await octoqueRequest.call(this, 'GET', postPath(), undefined, { itemIndex: i }));
				} else if (resource === 'post' && operation === 'getAll') {
					const filters = this.getNodeParameter('filters', i, {}) as IDataObject;
					const qs = listPostsQuery({
						status: filters.status as string[] | undefined,
						search: filters.search as string | undefined,
						from: filters.from as string | undefined,
						to: filters.to as string | undefined,
						limit: this.getNodeParameter('limit', i, 50) as number,
					});
					const answer = await octoqueRequest.call(this, 'GET', '/v1/posts', undefined, {
						qs,
						itemIndex: i,
					});
					push((answer.data as IDataObject[]) ?? []);
				} else if (resource === 'post' && operation === 'retry') {
					push(
						await octoqueRequest.call(this, 'POST', `${postPath()}/retry`, undefined, {
							itemIndex: i,
						}),
					);
				} else if (resource === 'post' && operation === 'cancel') {
					push(
						await octoqueRequest.call(this, 'POST', `${postPath()}/cancel`, undefined, {
							itemIndex: i,
						}),
					);
				} else if (resource === 'post' && operation === 'delete') {
					await octoqueRequest.call(this, 'DELETE', postPath(), undefined, { itemIndex: i });
					push({ deleted: true, id: this.getNodeParameter('postId', i) as string });
				} else if (resource === 'media' && operation === 'upload') {
					const source = this.getNodeParameter('uploadSource', i, 'binary') as string;
					if (source === 'binary') {
						push(
							await uploadFromBinary.call(
								this,
								i,
								this.getNodeParameter('binaryPropertyName', i, 'data') as string,
							),
						);
					} else {
						push(
							await uploadFromUrl.call(
								this,
								i,
								(this.getNodeParameter('mediaUrl', i, '') as string).trim(),
							),
						);
					}
				} else if (resource === 'goldenHour' && operation === 'get') {
					const platforms = this.getNodeParameter('platforms', i, []) as string[];
					const qs: IDataObject = platforms.length ? { platforms: platforms.join(',') } : {};
					push(
						await octoqueRequest.call(this, 'GET', '/v1/golden-hour', undefined, {
							qs,
							itemIndex: i,
						}),
					);
				} else if (resource === 'analytics' && operation === 'getSummary') {
					const days = this.getNodeParameter('days', i, 28) as number;
					push(
						await octoqueRequest.call(this, 'GET', '/v1/analytics/summary', undefined, {
							qs: { days },
							itemIndex: i,
						}),
					);
				} else if (resource === 'analytics' && operation === 'getPostMetrics') {
					push(
						await octoqueRequest.call(this, 'GET', `${postPath()}/metrics`, undefined, {
							itemIndex: i,
						}),
					);
				} else {
					throw new NodeOperationError(
						this.getNode(),
						`"${operation}" isn't an operation of ${resource}.`,
						{
							itemIndex: i,
						},
					);
				}
			} catch (error) {
				if (this.continueOnFail()) {
					returnData.push({ json: { error: (error as Error).message }, pairedItem: { item: i } });
					continue;
				}
				if (error instanceof NodeOperationError) {
					throw new NodeOperationError(this.getNode(), error, { itemIndex: i });
				}
				throw new NodeApiError(this.getNode(), error as JsonObject, { itemIndex: i });
			}
		}

		return [returnData];
	}
}
