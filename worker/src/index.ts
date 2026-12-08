// Uruchamiane w GitHub Actions: `npm start -- <listing_id>` (albo env LISTING_ID).
// Potrzebne zmienne: SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY; opcjonalnie TELEGRAM_BOT_TOKEN, TELEGRAM_CHAT_ID, PANEL_URL, RUN_URL.
import { createClient } from "@supabase/supabase-js";
import { orderProviders } from "./ai.ts";
import { runPipeline } from "./pipeline.ts";
import { escapeHtml, notifyTelegram } from "./telegram.ts";
import type { Listing, Provider } from "./types.ts";

const listingId = process.argv[2] || process.env.LISTING_ID;
if (!listingId) {
  console.error("Podaj id ogłoszenia");
  process.exit(1);
}

const sb = createClient(process.env.SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, { auth: { persistSession: false } });
const BUCKET = "prototypes";

async function setListing(patch: Record<string, unknown>) {
  const { error } = await sb.from("listings").update({ ...patch, updated_at: new Date().toISOString() }).eq("id", listingId);
  if (error) console.error("Błąd zapisu ogłoszenia:", error.message);
}

async function upload(path: string, data: string | Buffer, contentType: string) {
  const { error } = await sb.storage.from(BUCKET).upload(path, data, { contentType, upsert: true });
  if (error) throw new Error(`Storage ${path}: ${error.message}`);
  return path;
}

async function main() {
  const t0 = Date.now();
  const { data: listing, error } = await sb.from("listings").select("*").eq("id", listingId).single<Listing & { forced_provider_id: string | null }>();
  if (error || !listing) throw new Error(`Nie znaleziono ogłoszenia ${listingId}: ${error?.message}`);

  await setListing({ status: "running", error: null, run_url: process.env.RUN_URL ?? null });

  const { data: provs, error: pErr } = await sb.from("providers").select("*");
  if (pErr) throw new Error(pErr.message);
  const chain = orderProviders((provs ?? []) as Provider[], listing.forced_provider_id);
  for (const p of chain) {
    const { data: key } = await sb.rpc("get_provider_key", { p_id: p.id });
    p.apiKey = (key as string | null) ?? undefined;
  }
  console.log("Kolejność dostawców:", chain.map((p) => `${p.name}/${p.model} [${p.tier}]`).join(" -> "));

  const result = await runPipeline(listing, {
    chain,
    onStatus: (m) => console.log("▶", m),
    log: async (l) => {
      console.log(`  AI ${l.step}: ${l.provider}/${l.model} ${l.ok ? "OK" : "BŁĄD"} ${l.ms}ms ${l.error ?? ""}`);
      await sb.from("ai_calls").insert({ listing_id: listingId, ...l });
    },
  });

  const { plan } = result;
  await setListing({ analysis: plan, title: listing.title || plan.title });
  await sb.from("offers").upsert({
    listing_id: listingId,
    offer_text: plan.offer_text,
    extra_features: plan.extra_features,
    questions: plan.questions,
    estimated_days: plan.estimated_days,
    price_hint: plan.price_hint,
    provider_used: result.planProvider,
    updated_at: new Date().toISOString(),
  });

  const images: Buffer[] = [];
  const errors: string[] = [];
  for (const p of result.prototypes) {
    const v = plan.variants[p.variant - 1];
    const base = `${listingId}/v${p.variant}`;
    const row: Record<string, unknown> = {
      listing_id: listingId,
      variant: p.variant,
      name: v.name,
      style: v.style,
      description: v.description,
      features: v.features,
      provider_used: p.provider,
    };
    if (p.html) row.html_path = await upload(`${base}/index.html`, p.html, "text/html; charset=utf-8");
    if (p.shots) {
      row.desktop_png = await upload(`${base}/desktop.png`, p.shots.desktop, "image/png");
      row.mobile_png = await upload(`${base}/mobile.png`, p.shots.mobile, "image/png");
      images.push(p.shots.desktop);
    }
    if (p.error) errors.push(`Wersja ${p.variant}: ${p.error}`);
    const { error: upErr } = await sb.from("prototypes").upsert(row, { onConflict: "listing_id,variant" });
    if (upErr) errors.push(`Zapis wersji ${p.variant}: ${upErr.message}`);
  }

  const okCount = result.prototypes.filter((p) => p.html).length;
  await setListing({ status: okCount > 0 ? "ready" : "failed", error: errors.length ? errors.join("\n") : null });

  const secs = Math.round((Date.now() - t0) / 1000);
  const panel = process.env.PANEL_URL ? `\n<a href="${process.env.PANEL_URL}#/listing/${listingId}">Otwórz w panelu</a>` : "";
  await notifyTelegram(
    `<b>${escapeHtml(plan.title)}</b>\n${okCount}/3 prototypy gotowe w ${secs}s` +
      (plan.price_hint ? `\nSugerowana cena: ${escapeHtml(plan.price_hint)}` : "") +
      (listing.budget ? `\nBudżet klienta: ${escapeHtml(listing.budget)}` : "") +
      panel,
    images,
  );
  console.log(`Gotowe: ${okCount}/3 prototypy w ${secs}s`);
  if (okCount === 0) process.exitCode = 1;
}

main().catch(async (e) => {
  const msg = e instanceof Error ? e.message : String(e);
  console.error(msg);
  await setListing({ status: "failed", error: msg.slice(0, 2000) });
  await notifyTelegram(`❌ Generowanie nie powiodło się\n${escapeHtml(msg.slice(0, 500))}`);
  process.exit(1);
});
