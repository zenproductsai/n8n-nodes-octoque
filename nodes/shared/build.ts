/**
 * Pure request builders for the Octoque public API (https://octoque.com/docs/api). No n8n imports at runtime, so the
 * unit tests in test/ can run them directly.
 */

export const DEFAULT_BASE_URL = 'https://api.octoque.com';

export const PLATFORMS: Array<{ name: string; value: string }> = [
	{ name: 'Bluesky', value: 'bluesky' },
	{ name: 'Facebook', value: 'facebook' },
	{ name: 'Google Business Profile', value: 'googlebusiness' },
	{ name: 'Instagram', value: 'instagram' },
	{ name: 'LinkedIn', value: 'linkedin' },
	{ name: 'Pinterest', value: 'pinterest' },
	{ name: 'Reddit', value: 'reddit' },
	{ name: 'Threads', value: 'threads' },
	{ name: 'TikTok', value: 'tiktok' },
	{ name: 'X', value: 'x' },
	{ name: 'YouTube', value: 'youtube' },
];

export const EVENTS: Array<{ name: string; value: string; description: string }> = [
	{
		name: 'Post Scheduled',
		value: 'post.scheduled',
		description: 'A post is scheduled. One event per post, listing the platforms that will go out.',
	},
	{
		name: 'Post Published',
		value: 'post.published',
		description: 'A post went live on one platform, with its link. One event per platform.',
	},
	{
		name: 'Post Failed',
		value: 'post.failed',
		description: "A post didn't go out on one platform, with the reason. One event per platform.",
	},
	{
		name: 'Post Needs Approval',
		value: 'post.needs_approval',
		description: 'A post is waiting for someone to approve it',
	},
];

/** "https://api.octoque.com/" or "https://api.octoque.com/v1" both become "https://api.octoque.com". */
export function normaliseBaseUrl(url: unknown): string {
	let u = typeof url === 'string' && url.trim() ? url.trim() : DEFAULT_BASE_URL;
	u = u.replace(/\/+$/, '');
	u = u.replace(/\/v1$/, '');
	return u;
}

export type When = 'draft' | 'goldenHour' | 'time' | 'queue' | 'now';

export interface Account {
	id: string;
	platform: string;
	handle?: string | null;
}

export interface PlatformCaption {
	platform: string;
	caption: string;
}

export interface AccountOptions {
	accountId: string;
	options: Record<string, unknown>;
}

export interface PostInput {
	caption: string;
	accountIds: string[];
	mediaIds: string[];
	/** Captions per platform: every chosen account on that platform gets it instead of the main caption. */
	platformCaptions?: PlatformCaption[];
	/** Platform choices per account (a Pinterest board, a TikTok privacy level...): the target's `options`. */
	accountOptions?: AccountOptions[];
	/** The workspace's accounts (GET /v1/accounts), so per-platform captions know each account's platform. */
	accounts?: Account[];
}

export interface TargetIn {
	account_id: string;
	caption_override?: string;
	options?: Record<string, unknown>;
}

export interface PostIn {
	caption: string;
	media_ids: string[];
	targets: TargetIn[];
}

/** Comma, space or newline separated ids (or an array from an expression) into a clean list, order kept, no repeats. */
export function splitList(value: unknown): string[] {
	const raw: unknown[] = Array.isArray(value)
		? value
		: typeof value === 'string'
			? value.split(/[\s,]+/)
			: [];
	const out: string[] = [];
	for (const v of raw) {
		const s = String(v ?? '').trim();
		if (s && !out.includes(s)) out.push(s);
	}
	return out;
}

/** The body of POST /v1/posts (a draft). Sending it (schedule, queue, now) is a second call: see `sendRequest`. */
export function buildPostBody(input: PostInput): PostIn {
	const accountIds = splitList(input.accountIds);
	if (accountIds.length === 0) {
		throw new Error('Pick at least one account to post to.');
	}
	const byPlatform = new Map<string, string>();
	for (const pc of input.platformCaptions ?? []) {
		if (pc && pc.platform && typeof pc.caption === 'string' && pc.caption.trim()) {
			byPlatform.set(pc.platform, pc.caption);
		}
	}
	if (byPlatform.size && !input.accounts) {
		throw new Error("Per-platform captions need the account list to know each account's platform.");
	}
	const platformOf = new Map((input.accounts ?? []).map((a) => [a.id, a.platform]));
	const optionsOf = new Map<string, Record<string, unknown>>();
	for (const ao of input.accountOptions ?? []) {
		if (ao && ao.accountId)
			optionsOf.set(ao.accountId, { ...(optionsOf.get(ao.accountId) ?? {}), ...ao.options });
	}
	const targets: TargetIn[] = accountIds.map((id) => {
		const t: TargetIn = { account_id: id };
		const platform = platformOf.get(id);
		if (platform && byPlatform.has(platform)) t.caption_override = byPlatform.get(platform);
		const options = optionsOf.get(id);
		if (options && Object.keys(options).length) t.options = options;
		return t;
	});
	return { caption: input.caption ?? '', media_ids: splitList(input.mediaIds), targets };
}

export interface SendRequest {
	method: 'POST';
	path: string;
	body?: Record<string, unknown>;
}

/**
 * The call that sends a draft. Golden hour is POST /schedule with no time: the server picks each platform's next
 * golden hour in the audience's time zone. Returns null for a draft (nothing to send).
 */
export function sendRequest(postId: string, when: When, at?: string): SendRequest | null {
	const id = encodeURIComponent(postId);
	switch (when) {
		case 'draft':
			return null;
		case 'goldenHour':
			return { method: 'POST', path: `/v1/posts/${id}/schedule`, body: {} };
		case 'time': {
			const iso = toIso(at);
			if (!iso) throw new Error('Pick a date and time to schedule at.');
			return { method: 'POST', path: `/v1/posts/${id}/schedule`, body: { at: iso } };
		}
		case 'queue':
			return { method: 'POST', path: `/v1/posts/${id}/queue` };
		case 'now':
			return { method: 'POST', path: `/v1/posts/${id}/publish-now` };
		default:
			throw new Error(`Unknown option for when to post: ${String(when)}`);
	}
}

/** An ISO 8601 time with its offset. A time without one is read as UTC, so the API never guesses. */
export function toIso(value: unknown): string | null {
	if (value === undefined || value === null || value === '') return null;
	const s = String(value).trim();
	const hasZone = /([zZ]|[+-]\d{2}:?\d{2})$/.test(s);
	const d = new Date(hasZone || !/^\d{4}-\d{2}-\d{2}T/.test(s) ? s : `${s}Z`);
	if (Number.isNaN(d.getTime()))
		throw new Error(`"${s}" isn't a date and time. Use a format like 2026-12-24T19:00:00+05:30.`);
	return d.toISOString();
}

/** Query string for GET /v1/posts with only what was set. */
export function listPostsQuery(filters: {
	status?: string[] | string;
	search?: string;
	from?: string;
	to?: string;
	limit?: number;
}): Record<string, string | number> {
	const qs: Record<string, string | number> = {};
	const status = splitList(filters.status);
	if (status.length) qs.status = status.join(',');
	if (filters.search) qs.q = filters.search;
	const from = toIso(filters.from);
	const to = toIso(filters.to);
	if (from) qs.from = from;
	if (to) qs.to = to;
	const limit = Math.round(Number(filters.limit ?? 50));
	qs.limit = Math.min(200, Math.max(1, Number.isFinite(limit) ? limit : 50));
	return qs;
}

/** A multipart/form-data body with one file field, built by hand so the package needs no runtime dependencies. */
export function multipartFile(
	data: Buffer,
	fileName: string,
	mimeType: string,
	boundary: string = `----octoque${Date.now().toString(16)}${Math.random().toString(16).slice(2)}`,
): { body: Buffer; contentType: string } {
	const safeName = (fileName || 'upload').replace(/[\r\n"\\]/g, '_');
	const head =
		`--${boundary}\r\n` +
		`Content-Disposition: form-data; name="file"; filename="${safeName}"\r\n` +
		`Content-Type: ${mimeType || 'application/octet-stream'}\r\n\r\n`;
	const tail = `\r\n--${boundary}--\r\n`;
	return {
		body: Buffer.concat([Buffer.from(head, 'utf8'), data, Buffer.from(tail, 'utf8')]),
		contentType: `multipart/form-data; boundary=${boundary}`,
	};
}

/** A file name for a downloaded URL: the last path part, or "upload" with an extension guessed from its type. */
export function fileNameFromUrl(url: string, mimeType?: string): string {
	let name = '';
	try {
		const path = new URL(url).pathname;
		name = decodeURIComponent(path.split('/').filter(Boolean).pop() ?? '');
	} catch {
		name = '';
	}
	if (name && /\.[a-z0-9]{2,5}$/i.test(name)) return name.slice(0, 200);
	const ext: Record<string, string> = {
		'video/mp4': 'mp4',
		'video/quicktime': 'mov',
		'image/jpeg': 'jpg',
		'image/png': 'png',
		'image/webp': 'webp',
		'application/pdf': 'pdf',
	};
	const type = (mimeType ?? '').split(';')[0].trim().toLowerCase();
	return `${name || 'upload'}.${ext[type] ?? 'bin'}`;
}

/** The plain message from an Octoque error answer: {"error": {"code", "message", "field"}}. */
export function apiErrorMessage(body: unknown): { code?: string; message?: string } {
	let b: unknown = body;
	if (typeof b === 'string') {
		try {
			b = JSON.parse(b);
		} catch {
			return {};
		}
	}
	if (b && typeof b === 'object' && 'error' in b) {
		const e = (b as { error: unknown }).error;
		if (e && typeof e === 'object') {
			const { code, message } = e as { code?: unknown; message?: unknown };
			return {
				code: typeof code === 'string' ? code : undefined,
				message: typeof message === 'string' ? message : undefined,
			};
		}
	}
	return {};
}
