// Request building for the action node: what each choice sends to the Octoque API.
const test = require('node:test');
const assert = require('node:assert/strict');
const b = require('../dist/nodes/shared/build.js');

const ACCOUNTS = [
	{ id: 'acc_ig', platform: 'instagram', handle: 'kg' },
	{ id: 'acc_tt', platform: 'tiktok', handle: 'kg' },
	{ id: 'acc_x', platform: 'x', handle: 'kg' },
];

test('a post body has one target per account, media ids, no repeats', () => {
	const body = b.buildPostBody({ caption: 'Hi', accountIds: ['acc_ig', 'acc_tt', 'acc_ig'], mediaIds: 'm1, m2,m1' });
	assert.deepEqual(body, {
		caption: 'Hi',
		media_ids: ['m1', 'm2'],
		targets: [{ account_id: 'acc_ig' }, { account_id: 'acc_tt' }],
	});
});

test('per-platform captions land on every account of that platform only', () => {
	const body = b.buildPostBody({
		caption: 'Main',
		accountIds: ['acc_ig', 'acc_tt', 'acc_x'],
		mediaIds: [],
		accounts: ACCOUNTS,
		platformCaptions: [
			{ platform: 'x', caption: 'Short one for X' },
			{ platform: 'tiktok', caption: '   ' }, // blank means "use the main caption"
		],
	});
	assert.equal(body.targets.find((t) => t.account_id === 'acc_x').caption_override, 'Short one for X');
	assert.equal(body.targets.find((t) => t.account_id === 'acc_tt').caption_override, undefined);
	assert.equal(body.targets.find((t) => t.account_id === 'acc_ig').caption_override, undefined);
});

test('platform options attach to their account, merged', () => {
	const body = b.buildPostBody({
		caption: '',
		accountIds: ['acc_ig', 'acc_tt'],
		mediaIds: [],
		accountOptions: [
			{ accountId: 'acc_tt', options: { privacy_level: 'PUBLIC_TO_EVERYONE' } },
			{ accountId: 'acc_tt', options: { allow_duet: false } },
		],
	});
	assert.deepEqual(body.targets[1].options, { privacy_level: 'PUBLIC_TO_EVERYONE', allow_duet: false });
	assert.equal(body.targets[0].options, undefined);
});

test('no accounts is a clear error', () => {
	assert.throws(() => b.buildPostBody({ caption: 'x', accountIds: [], mediaIds: [] }), /at least one account/);
});

test('golden hour schedules with no time, so the server picks each platform hour', () => {
	assert.deepEqual(b.sendRequest('post_1', 'goldenHour'), { method: 'POST', path: '/v1/posts/post_1/schedule', body: {} });
});

test('a time is sent as UTC ISO; a time without a zone is read as UTC', () => {
	assert.deepEqual(b.sendRequest('p', 'time', '2026-12-24T19:00:00+05:30').body, { at: '2026-12-24T13:30:00.000Z' });
	assert.deepEqual(b.sendRequest('p', 'time', '2026-12-24T19:00:00').body, { at: '2026-12-24T19:00:00.000Z' });
	assert.throws(() => b.sendRequest('p', 'time', ''), /Pick a date/);
	assert.throws(() => b.sendRequest('p', 'time', 'next tuesday'), /isn't a date/);
});

test('queue, now and draft', () => {
	assert.equal(b.sendRequest('p', 'queue').path, '/v1/posts/p/queue');
	assert.equal(b.sendRequest('p', 'now').path, '/v1/posts/p/publish-now');
	assert.equal(b.sendRequest('p', 'draft'), null);
	assert.equal(b.sendRequest('a/b', 'now').path, '/v1/posts/a%2Fb/publish-now');
});

test('base URL is tidied', () => {
	assert.equal(b.normaliseBaseUrl('https://api.octoque.com/'), 'https://api.octoque.com');
	assert.equal(b.normaliseBaseUrl('https://api.octoque.com/v1/'), 'https://api.octoque.com');
	assert.equal(b.normaliseBaseUrl(''), 'https://api.octoque.com');
	assert.equal(b.normaliseBaseUrl(undefined), 'https://api.octoque.com');
});

test('list query keeps only what was set and clamps the limit', () => {
	assert.deepEqual(b.listPostsQuery({ limit: 500 }), { limit: 200 });
	assert.deepEqual(b.listPostsQuery({ status: ['failed', 'partial'], search: 'reel', limit: 10 }), {
		status: 'failed,partial',
		q: 'reel',
		limit: 10,
	});
	assert.equal(b.listPostsQuery({ from: '2026-12-01T00:00:00Z' }).from, '2026-12-01T00:00:00.000Z');
});

test('multipart body is well formed and keeps the bytes exactly', () => {
	const data = Buffer.from([0, 1, 2, 255, 13, 10]);
	const { body, contentType } = b.multipartFile(data, 'my "clip".mp4', 'video/mp4', 'BOUND');
	assert.equal(contentType, 'multipart/form-data; boundary=BOUND');
	const text = body.toString('latin1');
	assert.match(text, /^--BOUND\r\nContent-Disposition: form-data; name="file"; filename="my _clip_.mp4"\r\nContent-Type: video\/mp4\r\n\r\n/);
	assert.ok(text.endsWith('\r\n--BOUND--\r\n'));
	const start = body.indexOf('\r\n\r\n') + 4;
	assert.deepEqual(body.subarray(start, start + data.length), data);
});

test('file names from links', () => {
	assert.equal(b.fileNameFromUrl('https://cdn.example.com/v/clip%201.mp4?sig=1'), 'clip 1.mp4');
	assert.equal(b.fileNameFromUrl('https://cdn.example.com/file', 'image/png'), 'file.png');
	assert.equal(b.fileNameFromUrl('not a url', 'video/quicktime'), 'upload.mov');
});

test('Octoque error messages are read from the answer', () => {
	assert.deepEqual(b.apiErrorMessage({ error: { code: 'plan_limit', message: 'Upgrade.' } }), {
		code: 'plan_limit',
		message: 'Upgrade.',
	});
	assert.deepEqual(b.apiErrorMessage('{"error":{"code":"x","message":"y"}}'), { code: 'x', message: 'y' });
	assert.deepEqual(b.apiErrorMessage('<html>'), {});
});

test('events offered match the backend list', () => {
	assert.deepEqual(
		b.EVENTS.map((e) => e.value),
		['post.scheduled', 'post.published', 'post.failed', 'post.needs_approval'],
	);
});
