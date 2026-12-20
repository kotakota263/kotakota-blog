// お問い合わせフォームの送信先：Cloudflareのメール送信でGmailに届ける
import type { APIRoute } from "astro";
import { env } from "cloudflare:workers";

export const prerender = false;

const FROM = { email: "contact@send.kotakotaouyama.com", name: "kotakotaブログ お問い合わせ" };
const TO = "amiraaze88@gmail.com";
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export const POST: APIRoute = async ({ request }) => {
	let form: FormData;
	try {
		form = await request.formData();
	} catch {
		return Response.json({ ok: false, error: "送信内容を読み取れませんでした。" }, { status: 400 });
	}
	const get = (k: string) => String(form.get(k) ?? "").trim();
	// 迷惑メール対策：人には見えない欄に入力があれば送らない
	if (get("website")) return Response.json({ ok: true });
	const startedAt = Number(get("t"));
	if (startedAt && Date.now() - startedAt < 3000) return Response.json({ ok: true });

	const name = get("name").slice(0, 100);
	const email = get("email").slice(0, 200);
	const kind = get("kind").slice(0, 50);
	const message = get("message").slice(0, 5000);
	if (!name || !EMAIL_RE.test(email) || message.length < 5) {
		return Response.json(
			{ ok: false, error: "お名前・メールアドレス・お問い合わせ内容を確認してください。" },
			{ status: 400 },
		);
	}
	const text = [
		"kotakotaブログのお問い合わせフォームから届きました。",
		"",
		`お名前：${name}`,
		`メールアドレス：${email}`,
		`種類：${kind || "（未選択）"}`,
		"",
		"お問い合わせ内容：",
		message,
		"",
		"---",
		"このメールに返信すると、送り主に返信できます。",
	].join("\n");
	try {
		const mail = (env as unknown as { CONTACT_MAIL: { send: (m: unknown) => Promise<unknown> } }).CONTACT_MAIL;
		await mail.send({
			to: TO,
			from: FROM,
			replyTo: { email, name },
			subject: `【kotakotaブログ】お問い合わせ：${name}さん`,
			text,
		});
	} catch (e) {
		console.error("contact mail failed", e);
		return Response.json(
			{ ok: false, error: "送信できませんでした。時間をおいてもう一度お試しください。" },
			{ status: 500 },
		);
	}
	return Response.json({ ok: true });
};
