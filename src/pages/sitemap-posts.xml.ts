// 記事のサイトマップ：WordPressと同じ /記事名/番号/ の形でURLを載せる
import type { APIRoute } from "astro";
import { getEmDashCollection } from "emdash";
import { postUrl } from "../utils/post-url";

export const prerender = false;

const esc = (s: string) =>
	s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

export const GET: APIRoute = async ({ url }) => {
	const origin = url.origin;
	const { entries } = await getEmDashCollection("posts", {
		orderBy: { published_at: "desc" },
		limit: 1000,
	});
	const lines = [
		'<?xml version="1.0" encoding="UTF-8"?>',
		'<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
	];
	for (const post of entries) {
		const loc = new URL(postUrl(post.id), origin).toString();
		const d = (post.data.updatedAt ?? post.data.publishedAt) as Date | undefined;
		lines.push(
			`<url><loc>${esc(loc)}</loc>${d ? `<lastmod>${new Date(d).toISOString()}</lastmod>` : ""}</url>`,
		);
	}
	lines.push("</urlset>");
	return new Response(lines.join("\n"), {
		headers: { "Content-Type": "application/xml; charset=utf-8", "Cache-Control": "public, max-age=3600" },
	});
};
