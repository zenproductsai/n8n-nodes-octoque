import { createHmac, timingSafeEqual } from 'crypto';

/**
 * Octoque signs every webhook Stripe-style:
 *   Octoque-Signature: t=<unix seconds>,v1=<hex HMAC-SHA256 of "<t>.<raw body>">
 * keyed with the endpoint's signing secret (whsec_...). Retries carry the same body and a fresh timestamp.
 * The same rule as backend/src/scheduler/services/webhooks.py `verify`.
 */

export const SIGNATURE_HEADER = 'octoque-signature';
export const DEFAULT_TOLERANCE_S = 300;

export interface ParsedSignature {
	timestamp: number;
	signatures: string[];
}

export function parseSignatureHeader(header: string | undefined | null): ParsedSignature | null {
	if (!header || typeof header !== 'string') return null;
	let timestamp: number | null = null;
	const signatures: string[] = [];
	for (const part of header.split(',')) {
		const at = part.indexOf('=');
		if (at < 1) return null;
		const key = part.slice(0, at).trim();
		const value = part.slice(at + 1).trim();
		if (key === 't') {
			if (!/^\d+$/.test(value)) return null;
			timestamp = Number(value);
		} else if (key === 'v1') {
			signatures.push(value);
		}
	}
	if (timestamp === null || signatures.length === 0) return null;
	return { timestamp, signatures };
}

export function signPayload(secret: string, body: string | Buffer, timestamp: number): string {
	const mac = createHmac('sha256', secret)
		.update(`${timestamp}.`)
		.update(typeof body === 'string' ? Buffer.from(body, 'utf8') : body)
		.digest('hex');
	return `t=${timestamp},v1=${mac}`;
}

function sameHex(a: string, b: string): boolean {
	if (a.length !== b.length || !/^[0-9a-f]+$/i.test(b)) return false;
	return timingSafeEqual(Buffer.from(a, 'hex'), Buffer.from(b.toLowerCase(), 'hex'));
}

/**
 * True when `header` is a valid signature of `body` by `secret`, made within `toleranceS` seconds of `nowS`.
 * `body` must be the exact bytes Octoque sent (the raw request body), not re-serialised JSON.
 */
export function verifySignature(
	secret: string,
	body: string | Buffer,
	header: string | undefined | null,
	toleranceS: number = DEFAULT_TOLERANCE_S,
	nowS: number = Math.floor(Date.now() / 1000),
): boolean {
	if (!secret) return false;
	const parsed = parseSignatureHeader(header);
	if (!parsed) return false;
	if (Math.abs(nowS - parsed.timestamp) > toleranceS) return false;
	const want = createHmac('sha256', secret)
		.update(`${parsed.timestamp}.`)
		.update(typeof body === 'string' ? Buffer.from(body, 'utf8') : body)
		.digest('hex');
	return parsed.signatures.some((s) => sameHex(want, s));
}
