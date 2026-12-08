import { test } from "node:test";
import assert from "node:assert/strict";
import { chatWithFallback, extractHtml, extractJson, orderProviders } from "../src/ai.ts";
import { runPipeline } from "../src/pipeline.ts";
import type { CallLog, Provider } from "../src/types.ts";

const prov = (name: string, tier: Provider["tier"], priority = 1, enabled = true): Provider => ({
  id: name, name, base_url: `https://${name}.test/v1`, model: `${name}-m`, tier, priority, enabled, max_tokens: 16000, apiKey: "k",
});

const PLAN = {
  title: "Strona dla piekarni",
  category: "website",
  summary: "Piekarnia potrzebuje strony z menu i zamówieniami.",
  requirements: ["menu", "kontakt"],
  variants: [1, 2, 3].map((i) => ({ name: `W${i}`, style: "s", layout: "l", approach: "a", description: "d", features: ["f"] })),
  extra_features: [{ name: "Newsletter", benefit: "powracający klienci" }],
  questions: ["Czy macie logo?"],
  estimated_days: 7,
  price_hint: "2000-3000 zł",
  offer_text: "Dzień dobry! ".repeat(20),
};
const HTML = `<!DOCTYPE html><html><head><title>x</title></head><body><h1>Piekarnia</h1>${"<p>tekst</p>".repeat(200)}</body></html>`;

function fakeFetch(behaviour: Record<string, (body: any) => Response>): typeof fetch {
  return (async (url: string, init: any) => {
    const host = new URL(url).hostname.split(".")[0];
    return behaviour[host](JSON.parse(init.body));
  }) as any;
}
const ok = (content: string) => new Response(JSON.stringify({ choices: [{ message: { content } }], usage: { prompt_tokens: 10, completion_tokens: 20 } }), { status: 200 });

test("kolejność: darmowe -> tanie -> płatne, wyłączone pominięte, wymuszony tylko jeden", () => {
  const list = [prov("paid1", "paid"), prov("free2", "free", 2), prov("cheap", "cheap"), prov("free1", "free", 1), prov("off", "free", 0, false)];
  assert.deepEqual(orderProviders(list).map((p) => p.name), ["free1", "free2", "cheap", "paid1"]);
  assert.deepEqual(orderProviders(list, "paid1").map((p) => p.name), ["paid1"]);
});

test("fallback przechodzi do następnego dostawcy po błędzie HTTP i złej odpowiedzi", async () => {
  const logs: CallLog[] = [];
  const f = fakeFetch({
    a: () => new Response("rate limit", { status: 429 }),
    b: () => ok("nie mam JSON"),
    c: () => ok('```json\n{"x": 1}\n```'),
  });
  const r = await chatWithFallback("t", [prov("a", "free"), prov("b", "free"), prov("c", "paid")], [{ role: "user", content: "?" }], extractJson, (l) => { logs.push(l); }, { fetchImpl: f });
  assert.equal(r.provider.name, "c");
  assert.deepEqual(r.value, { x: 1 });
  assert.deepEqual(logs.map((l) => l.ok), [false, false, true]);
});

test("extractHtml odrzuca ucięty dokument", () => {
  assert.throws(() => extractHtml("```html\n<!DOCTYPE html><html><body>" + "x".repeat(3000)));
  assert.ok(extractHtml("Oto kod:\n```html\n" + HTML + "\n```").startsWith("<!DOCTYPE"));
});

test("pełny przebieg z fałszywymi dostawcami i prawdziwymi screenshotami", { timeout: 120_000 }, async () => {
  let calls = 0;
  const f = fakeFetch({
    free: () => { calls++; return new Response("quota", { status: 429 }); },
    paid: (body) => ok(body.messages[0].content.includes("JSON") ? JSON.stringify(PLAN) : "```html\n" + HTML + "\n```"),
  });
  const r = await runPipeline(
    { id: "1", url: null, title: null, budget: null, description: "Potrzebuję strony internetowej dla piekarni z menu i formularzem." },
    { chain: [prov("free", "free"), prov("paid", "paid")], log: () => {}, fetchImpl: f, skipScreenshots: process.env.SKIP_SCREENSHOTS === "1" },
  );
  assert.equal(r.plan.variants.length, 3);
  assert.equal(r.prototypes.filter((p) => p.html).length, 3);
  assert.equal(calls, 4); // plan + 3 wersje najpierw próbują darmowego
  if (process.env.SKIP_SCREENSHOTS !== "1") {
    for (const p of r.prototypes) {
      assert.ok(p.shots && p.shots.desktop.length > 1000 && p.shots.mobile.length > 1000, `screenshot v${p.variant}`);
    }
  }
});
