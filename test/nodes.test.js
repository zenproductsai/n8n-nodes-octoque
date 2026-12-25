// The two nodes run against a fake n8n context: which calls they make, in which order, with which bodies.
const test = require('node:test');
const assert = require('node:assert/strict');
const { Octoque } = require('../dist/nodes/Octoque/Octoque.node.js');
const { OctoqueTrigger } = require('../dist/nodes/OctoqueTrigger/OctoqueTrigger.node.js');
const { signPayload } = require('../dist/nodes/shared/signature.js');

function fakeContext(params, answers, extra = {}) {
	const calls = [];
	const ctx = {
		calls,
		getInputData: () => [{ json: {} }],
		getNodeParameter: (name, _i, fallback) => {
			const v = typeof _i === 'object' || _i === undefined ? params[name] ?? _i : params[name];
			return v === undefined ? fallback : v;
		},
		getCredentials: async () => ({ apiKey: 'oq_live_test', baseUrl: 'https://api.octoque.com/' }),
		getNode: () => ({ name: 'Octoque', type: 'n8n-nodes-octoque.octoque', typeVersion: 1, parameters: {} }),
		continueOnFail: () => false,
		helpers: {
			httpRequestWithAuthentication: async (cred, opts) => {
				calls.push({ cred, ...opts });
				const key = `${opts.method} ${opts.url}`;
				const a = answers[key];
				if (a instanceof Error) throw a;
				if (a === undefined) throw new Error(`unexpected call ${key}`);
				return typeof a === 'function' ? a(opts) : a;
			},
			httpRequest: async (opts) => {
				calls.push({ download: true, ...opts });
				return { body: Buffer.from('VIDEO'), headers: { 'content-type': 'video/mp4' } };
			},
			assertBinaryData: () => ({ fileName: 'clip.mp4', mimeType: 'video/mp4' }),
			getBinaryDataBuffer: async () => Buffer.from('BYTES'),
			returnJsonArray: (d) => (Array.isArray(d) ? d : [d]).map((json) => ({ json })),
		},
		...extra,
	};
	return ctx;
}

test('create post: uploads the file, makes the draft, then schedules at golden hour', async () => {
	const ctx = fakeContext(
		{
			resource: 'post',
			operation: 'create',
			accountIds: ['acc_ig', 'acc_x'],
			caption: 'New video',
			when: 'goldenHour',
			mediaSource: 'binary',
			binaryProperties: 'data',
			platformCaptions: { caption: [{ platform: 'x', caption: 'For X' }] },
			accountOptions: {},
			options: { idempotencyKey: 'rss-123' },
		},
		{
			'POST /v1/media': { id: 'med_1' },
			'GET /v1/accounts': { data: [{ id: 'acc_ig', platform: 'instagram' }, { id: 'acc_x', platform: 'x' }] },
			'POST /v1/posts': { id: 'post_1', status: 'draft' },
			'POST /v1/posts/post_1/schedule': { id: 'post_1', status: 'scheduled' },
		},
	);
	const [[out]] = await new Octoque().execute.call(ctx);
	assert.deepEqual(out.json, { id: 'post_1', status: 'scheduled' });
	assert.deepEqual(ctx.calls.map((c) => `${c.method} ${c.url}`), [
		'POST /v1/media',
		'GET /v1/accounts',
		'POST /v1/posts',
		'POST /v1/posts/post_1/schedule',
	]);
	assert.ok(ctx.calls.every((c) => c.cred === 'octoqueApi' && c.baseURL === 'https://api.octoque.com'));
	const upload = ctx.calls[0];
	assert.match(upload.headers['Content-Type'], /^multipart\/form-data; boundary=/);
	assert.ok(upload.body.includes(Buffer.from('BYTES')));
	const post = ctx.calls[2];
	assert.equal(post.headers['Idempotency-Key'], 'rss-123');
	assert.deepEqual(post.body, {
		caption: 'New video',
		media_ids: ['med_1'],
		targets: [{ account_id: 'acc_ig' }, { account_id: 'acc_x', caption_override: 'For X' }],
	});
	assert.deepEqual(ctx.calls[3].body, {});
});

test('create post from a link at a set time downloads, uploads and schedules with the time', async () => {
	const ctx = fakeContext(
		{
			resource: 'post',
			operation: 'create',
			accountIds: ['acc_tt'],
			caption: '',
			when: 'time',
			scheduledAt: '2026-12-24T19:00:00+05:30',
			mediaSource: 'url',
			mediaUrls: 'https://cdn.example.com/a.mp4',
			platformCaptions: {},
			accountOptions: {},
			options: {},
		},
		{
			'POST /v1/media': { id: 'med_9' },
			'POST /v1/posts': { id: 'p2' },
			'POST /v1/posts/p2/schedule': (o) => ({ id: 'p2', sent: o.body }),
		},
	);
	const [[out]] = await new Octoque().execute.call(ctx);
	assert.equal(ctx.calls[0].download, true);
	assert.equal(ctx.calls[0].url, 'https://cdn.example.com/a.mp4');
	assert.deepEqual(out.json.sent, { at: '2026-12-24T13:30:00.000Z' });
});

test('a draft stops after POST /v1/posts', async () => {
	const ctx = fakeContext(
		{ resource: 'post', operation: 'create', accountIds: ['a'], caption: 'x', when: 'draft', mediaSource: 'none', platformCaptions: {}, accountOptions: {}, options: {} },
		{ 'POST /v1/posts': { id: 'p3', status: 'draft' } },
	);
	await new Octoque().execute.call(ctx);
	assert.equal(ctx.calls.length, 1);
});

test("Octoque's own error message reaches the user", async () => {
	const err = Object.assign(new Error('Request failed with status code 402'), {
		response: { status: 402, data: { error: { code: 'plan_limit', message: 'Webhooks are on every paid plan.' } } },
	});
	const ctx = fakeContext({ resource: 'account', operation: 'getAll' }, { 'GET /v1/accounts': err });
	await assert.rejects(() => new Octoque().execute.call(ctx), (e) => {
		assert.equal(e.message, 'Webhooks are on every paid plan.');
		assert.match(e.description, /plan_limit/);
		return true;
	});
});

test('get many posts sends filters as query', async () => {
	const ctx = fakeContext(
		{ resource: 'post', operation: 'getAll', limit: 5, filters: { status: ['failed'] } },
		{ 'GET /v1/posts': { data: [{ id: 'a' }, { id: 'b' }] } },
	);
	const [items] = await new Octoque().execute.call(ctx);
	assert.equal(items.length, 2);
	assert.deepEqual(ctx.calls[0].qs, { status: 'failed', limit: 5 });
});

test('trigger: registers on activate, keeps the secret, deletes on deactivate', async () => {
	const staticData = {};
	const ctx = fakeContext(
		{ events: ['post.failed'] },
		{
			'POST /v1/webhook-endpoints': (o) => ({ id: 'we_1', secret: 'whsec_abc', url: o.body.url, events: o.body.events }),
			'DELETE /v1/webhook-endpoints/we_1': '',
		},
		{
			getWorkflowStaticData: () => staticData,
			getNodeWebhookUrl: () => 'https://n8n.example.com/webhook/abc/webhook',
			getWorkflow: () => ({ id: 'wf1', name: 'Failed post alert' }),
		},
	);
	const hooks = new OctoqueTrigger().webhookMethods.default;
	assert.equal(await hooks.checkExists.call(ctx), false);
	assert.equal(await hooks.create.call(ctx), true);
	assert.deepEqual(ctx.calls[0].body, {
		url: 'https://n8n.example.com/webhook/abc/webhook',
		events: ['post.failed'],
		description: 'n8n: Failed post alert',
	});
	assert.equal(staticData.secret, 'whsec_abc');
	assert.equal(await hooks.delete.call(ctx), true);
	assert.equal(staticData.endpointId, undefined);
});

function webhookContext(staticData, body, header, params = {}) {
	let status = 200;
	let sent;
	const ctx = {
		getWorkflowStaticData: () => staticData,
		getRequestObject: () => ({ rawBody: Buffer.from(body), body: JSON.parse(body) }),
		getResponseObject: () => ({ status(s) { status = s; return this; }, json(b) { sent = b; } }),
		getHeaderData: () => ({ 'octoque-signature': header, 'octoque-delivery': 'del_1' }),
		getBodyData: () => JSON.parse(body),
		getNodeParameter: (name, fallback) => ({ events: ['post.failed'], options: {} })[name] ?? fallback,
		helpers: { returnJsonArray: (d) => [{ json: d }] },
	};
	return { ctx, result: () => ({ status, sent }) };
}

test('trigger: a signed event runs the workflow, a forged one gets 401', async () => {
	const body = '{"id":"evt_1","type":"post.failed","data":{"post":{"id":"p"}}}';
	const now = Math.floor(Date.now() / 1000);
	const good = webhookContext({ secret: 'whsec_abc' }, body, signPayload('whsec_abc', body, now));
	const out = await new OctoqueTrigger().webhook.call(good.ctx);
	assert.equal(out.workflowData[0][0].json.type, 'post.failed');
	assert.equal(out.workflowData[0][0].json.delivery_id, 'del_1');

	const bad = webhookContext({ secret: 'whsec_abc' }, body, signPayload('whsec_wrong', body, now));
	const out2 = await new OctoqueTrigger().webhook.call(bad.ctx);
	assert.deepEqual(out2, { noWebhookResponse: true });
	assert.equal(bad.result().status, 401);
});

test('trigger: events the workflow did not ask for are acknowledged but skipped', async () => {
	const body = '{"id":"evt_2","type":"post.published","data":{}}';
	const w = webhookContext({ secret: 's' }, body, signPayload('s', body, Math.floor(Date.now() / 1000)));
	const out = await new OctoqueTrigger().webhook.call(w.ctx);
	assert.equal(out.workflowData, undefined);
	assert.deepEqual(out.webhookResponse, { received: true, skipped: true });
});

test('an idempotent repeat that returns an already scheduled post is not sent again', async () => {
	const ctx = fakeContext(
		{ resource: 'post', operation: 'create', accountIds: ['a'], caption: 'x', when: 'goldenHour', mediaSource: 'none', platformCaptions: {}, accountOptions: {}, options: { idempotencyKey: 'k' } },
		{ 'POST /v1/posts': { id: 'p4', status: 'scheduled' } },
	);
	const [[out]] = await new Octoque().execute.call(ctx);
	assert.equal(out.json.status, 'scheduled');
	assert.equal(ctx.calls.length, 1);
});
