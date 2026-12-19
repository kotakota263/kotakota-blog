import { WP_IDS } from "./wp-ids";

/** 記事のURL。WordPress時代の記事は /記事名/番号/ のまま、新しい記事は /posts/記事名 */
export function postUrl(slug: string): string {
	const id = WP_IDS[slug];
	return id ? `/${slug}/${id}/` : `/posts/${slug}`;
}
