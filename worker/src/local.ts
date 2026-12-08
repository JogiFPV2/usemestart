// Tryb lokalny (bez Supabase) — do testów i porównywania modeli:
//   PROVIDERS_FILE=providers.local.json npm run local -- ogloszenie.txt [katalog_wyjściowy]
// providers.local.json: [{"name":"Groq","base_url":"https://api.groq.com/openai/v1","model":"llama-3.3-70b-versatile","tier":"free","apiKey":"..."}]
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { orderProviders } from "./ai.ts";
import { runPipeline } from "./pipeline.ts";
import type { Provider } from "./types.ts";

const [file, outDir = "out"] = process.argv.slice(2);
if (!file) {
  console.error("Użycie: npm run local -- ogloszenie.txt [katalog]");
  process.exit(1);
}
const raw = JSON.parse(await readFile(process.env.PROVIDERS_FILE ?? "providers.local.json", "utf8")) as Partial<Provider>[];
const chain = orderProviders(
  raw.map((p, i) => ({ id: String(i), priority: i, enabled: true, max_tokens: 16000, tier: "free", ...p }) as Provider),
);
const description = await readFile(file, "utf8");
const result = await runPipeline(
  { id: "local", url: null, title: null, budget: null, description },
  {
    chain,
    onStatus: (m) => console.log("▶", m),
    log: (l) => console.log(`  AI ${l.step}: ${l.provider}/${l.model} ${l.ok ? "OK" : "BŁĄD"} ${l.ms}ms tokeny ${l.prompt_tokens ?? "?"}/${l.completion_tokens ?? "?"} ${l.error ?? ""}`),
    skipScreenshots: process.env.SKIP_SCREENSHOTS === "1",
  },
);
await mkdir(outDir, { recursive: true });
await writeFile(join(outDir, "plan.json"), JSON.stringify(result.plan, null, 2));
await writeFile(join(outDir, "oferta.txt"), result.plan.offer_text);
for (const p of result.prototypes) {
  if (p.html) await writeFile(join(outDir, `v${p.variant}.html`), p.html);
  if (p.shots) {
    await writeFile(join(outDir, `v${p.variant}-desktop.png`), p.shots.desktop);
    await writeFile(join(outDir, `v${p.variant}-mobile.png`), p.shots.mobile);
  }
  if (p.error) console.warn(`Wersja ${p.variant}: ${p.error}`);
}
console.log(`Zapisano w ${outDir}/`);
