// Powiadomienie Telegram (opcjonalne). Sekrety: TELEGRAM_BOT_TOKEN, TELEGRAM_CHAT_ID.
export async function notifyTelegram(text: string, images: Buffer[] = []): Promise<void> {
  const token = process.env.TELEGRAM_BOT_TOKEN;
  const chat = process.env.TELEGRAM_CHAT_ID;
  if (!token || !chat) return;
  const api = `https://api.telegram.org/bot${token}`;
  try {
    if (images.length > 0) {
      const form = new FormData();
      form.append("chat_id", chat);
      const media = images.slice(0, 10).map((_, i) => ({ type: "photo", media: `attach://p${i}`, ...(i === 0 ? { caption: text.slice(0, 1000), parse_mode: "HTML" } : {}) }));
      form.append("media", JSON.stringify(media));
      images.slice(0, 10).forEach((img, i) => form.append(`p${i}`, new Blob([new Uint8Array(img)], { type: "image/png" }), `p${i}.png`));
      const r = await fetch(`${api}/sendMediaGroup`, { method: "POST", body: form });
      if (r.ok) return;
      console.warn("Telegram sendMediaGroup:", r.status, await r.text());
    }
    await fetch(`${api}/sendMessage`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ chat_id: chat, text, parse_mode: "HTML", disable_web_page_preview: true }),
    });
  } catch (e) {
    console.warn("Telegram: nie udało się wysłać powiadomienia", e);
  }
}

export function escapeHtml(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}
