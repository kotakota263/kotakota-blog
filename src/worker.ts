import { EmDashWorker } from "@emdash-cms/cloudflare/worker";

export { EmDashRoom, EmDashRoomSite, PluginBridge } from "@emdash-cms/cloudflare/worker";

/**
 * 表示を速くするためのページキャッシュ（kotakota独自）。
 *
 * 記事ページはアクセスのたびにデータベースを読んで作るため、1回2秒ほどかかる。
 * ログインしていない人への記事ページ（HTML）を、Cloudflareの近くのサーバーに保存して、
 * 2回目からは保存したものをすぐ返す。
 *
 * - 保存から5分を過ぎたものは、いったん保存済みのものを返しつつ、裏で作り直す
 * - ログイン中の人、管理画面、検索、お問い合わせ、URLに「?」があるものは保存しない
 * - 正常なページ（200）のHTMLだけを保存する
 */
const FRESH_SECONDS = 300;
const KEEP_SECONDS = 86400;
const CACHED_AT = "x-kk-cached-at";
const SKIP_PREFIXES = ["/_", "/api", "/search", "/contact", "/admin"];

function edgeCache(): Cache | undefined {
	return (globalThis as unknown as { caches?: { default?: Cache } }).caches?.default;
}

function isCacheable(request: Request): boolean {
	if (request.method !== "GET") return false;
	const url = new URL(request.url);
	if (url.hostname !== "kotakotaouyama.com") return false;
	if (url.search) return false;
	if (SKIP_PREFIXES.some((p) => url.pathname.startsWith(p))) return false;
	// ログイン中（管理画面のセッション）や編集モードの人には、いつも作りたてのページを返す。
	// WordPress時代の古いCookieなど、関係ないCookieは気にしない
	if (/astro-session|emdash/i.test(request.headers.get("cookie") ?? "")) return false;
	if (request.headers.get("authorization")) return false;
	if (!(request.headers.get("accept") ?? "").includes("text/html")) return false;
	return true;
}

function isStorable(response: Response): boolean {
	if (response.status !== 200) return false;
	if (!(response.headers.get("content-type") ?? "").includes("text/html")) return false;
	if (response.headers.get("set-cookie")) return false;
	if (/private|no-store/i.test(response.headers.get("cache-control") ?? "")) return false;
	return true;
}

function forBrowser(response: Response, state: string): Response {
	const out = new Response(response.body, response);
	// ブラウザには保存させない（記事を直したら、次に開いたときに新しい内容が出るように）
	out.headers.set("cache-control", "public, max-age=0, must-revalidate");
	out.headers.delete(CACHED_AT);
	out.headers.set("x-kk-cache", state);
	return out;
}

export default class KotakotaWorker extends EmDashWorker {
	override async fetch(request: Request): Promise<Response> {
		const cache = edgeCache();
		if (!cache || !isCacheable(request)) return super.fetch(request);

		const key = new Request(new URL(request.url).toString(), { method: "GET" });
		try {
			const hit = await cache.match(key);
			if (hit) {
				const cachedAt = Number(hit.headers.get(CACHED_AT) ?? 0);
				const stale = Date.now() - cachedAt > FRESH_SECONDS * 1000;
				if (stale) this.ctx.waitUntil(this.refresh(cache, key));
				return forBrowser(hit, stale ? "STALE" : "HIT");
			}
		} catch {
			// キャッシュが使えないときは、いつも通りページを作る
		}

		const response = await super.fetch(request);
		if (isStorable(response)) {
			this.ctx.waitUntil(this.store(cache, key, response.clone()));
		}
		return forBrowser(response, "MISS");
	}

	private async store(cache: Cache, key: Request, response: Response): Promise<void> {
		try {
			const headers = new Headers(response.headers);
			headers.set("cache-control", `public, max-age=${KEEP_SECONDS}`);
			headers.set(CACHED_AT, String(Date.now()));
			await cache.put(key, new Response(response.body, { status: 200, headers }));
		} catch {
			// 保存に失敗しても表示には影響させない
		}
	}

	private async refresh(cache: Cache, key: Request): Promise<void> {
		try {
			const fresh = await super.fetch(new Request(key.url, { headers: { accept: "text/html" } }));
			if (isStorable(fresh)) await this.store(cache, key, fresh);
			// 記事が消えた・移動した・下書きに戻したなどで正常なページでなくなったら、保存分も消す
			else await cache.delete(key);
		} catch {
			// 作り直しに失敗したら、次のアクセスでもう一度試す
		}
	}
}
