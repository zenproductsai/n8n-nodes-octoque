// Run with `npm test` (builds first). Checks the trigger's signature rule against a vector made by the backend's
// own scheduler.services.webhooks.sign, so the node and the server can't drift apart.
const test = require('node:test');
const assert = require('node:assert/strict');
const { verifySignature, signPayload, parseSignatureHeader } = require('../dist/nodes/shared/signature.js');

const SECRET = 'whsec_test_secret';
const TS = 1766484000;
const BODY =
	'{"id":"evt_1","type":"post.published","created_at":"2026-12-23T10:00:00+00:00","workspace_id":"ws_1","data":{"post":{"id":"p_1","caption":"Golden hour é ✓"},"target":{"platform":"instagram","url":"https://instagram.com/p/x"}}}';
const HEADER = 't=1766484000,v1=a9e803067786379da9702f94bdb5a4b358d88fbd477aa01ab6d7257235504bf4'; // from the backend

test('signPayload matches the backend signer byte for byte (non-ASCII caption included)', () => {
	assert.equal(signPayload(SECRET, BODY, TS), HEADER);
});

test('a genuine signature passes, as a string and as raw bytes', () => {
	assert.equal(verifySignature(SECRET, BODY, HEADER, 300, TS + 10), true);
	assert.equal(verifySignature(SECRET, Buffer.from(BODY, 'utf8'), HEADER, 300, TS + 10), true);
});

test('a changed body fails', () => {
	assert.equal(verifySignature(SECRET, BODY.replace('p_1', 'p_2'), HEADER, 300, TS), false);
	assert.equal(verifySignature(SECRET, BODY + ' ', HEADER, 300, TS), false);
});

test('the wrong secret fails', () => {
	assert.equal(verifySignature('whsec_other', BODY, HEADER, 300, TS), false);
	assert.equal(verifySignature('', BODY, HEADER, 300, TS), false);
});

test('an old or future timestamp fails (replays)', () => {
	assert.equal(verifySignature(SECRET, BODY, HEADER, 300, TS + 301), false);
	assert.equal(verifySignature(SECRET, BODY, HEADER, 300, TS - 301), false);
	assert.equal(verifySignature(SECRET, BODY, HEADER, 300, TS + 300), true);
});

test('any one matching v1 is enough (secret rotation)', () => {
	const good = HEADER.split('v1=')[1];
	const both = `t=${TS},v1=${'0'.repeat(64)},v1=${good}`;
	assert.equal(verifySignature(SECRET, BODY, both, 300, TS), true);
});

test('upper-case hex is accepted, junk is not', () => {
	assert.equal(verifySignature(SECRET, BODY, HEADER.toUpperCase().replace('T=', 't=').replace('V1=', 'v1='), 300, TS), true);
	assert.equal(verifySignature(SECRET, BODY, `t=${TS},v1=zz${'0'.repeat(62)}`, 300, TS), false);
	assert.equal(verifySignature(SECRET, BODY, `t=${TS},v1=abc`, 300, TS), false);
});

test('missing or malformed headers fail without throwing', () => {
	for (const h of [undefined, null, '', 'v1=abc', `t=${TS}`, 't=abc,v1=00', 'garbage', `t=${TS},v1`]) {
		assert.equal(verifySignature(SECRET, BODY, h, 300, TS), false, String(h));
	}
	assert.equal(parseSignatureHeader('t=12,v1=ab,v0=cd').signatures.length, 1);
});
