// Funkcja Edge "api" — wszystko, czego panel nie może zrobić bezpośrednio w przeglądarce:
//  - models:   pobranie listy modeli dostawcy (klucz nie trafia do przeglądarki, brak problemów z CORS)
//  - test:     test połączenia (krótkie zapytanie do modelu)
//  - dispatch: uruchomienie generatora w GitHub Actions dla ogłoszenia
//
// Sekrety funkcji (Supabase -> Edge Functions -> Secrets):
//   GH_TOKEN  — fine-grained token GitHub z uprawnieniem "Actions: Read and write" do repo
//   GH_REPO   — np. JogiFPV2/usemestart
//   GH_REF    — gałąź z workflow (domyślnie main)
// SUPABASE_URL, SUPABASE_ANON_KEY i SUPABASE_SERVICE_ROLE_KEY Supabase ustawia sam.

import { createClient } from "npm:@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });

function authHeaders(baseUrl: string, apiKey: string): Record<string, string> {
  const h: Record<string, string> = { Authorization: `Bearer ${apiKey}` };
  if (baseUrl.includes("api.anthropic.com")) {
    h["x-api-key"] = apiKey;
    h["anthropic-version"] = "2023-06-01";
  }
  return h;
}

async function fetchModels(baseUrl: string, apiKey: string): Promise<string[]> {
  const res = await fetch(`${baseUrl.replace(/\/+$/, "")}/models`, {
    headers: authHeaders(baseUrl, apiKey),
    signal: AbortSignal.timeout(15000),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}: ${(await res.text()).slice(0, 300)}`);
  const body = await res.json();
  const list: unknown[] = Array.isArray(body) ? body : (body.data ?? body.models ?? []);
  const ids = list
    .map((m: any) => (typeof m === "string" ? m : m.id ?? m.name))
    .filter((x: unknown): x is string => typeof x === "string")
    .map((id) => id.replace(/^models\//, "")); // Google zwraca "models/gemini-..."
  return [...new Set(ids)].sort();
}

async function testChat(baseUrl: string, apiKey: string, model: string) {
  const t0 = Date.now();
  const res = await fetch(`${baseUrl.replace(/\/+$/, "")}/chat/completions`, {
    method: "POST",
    headers: { ...authHeaders(baseUrl, apiKey), "Content-Type": "application/json" },
    body: JSON.stringify({ model, max_tokens: 20, messages: [{ role: "user", content: "Odpowiedz jednym słowem: OK" }] }),
    signal: AbortSignal.timeout(30000),
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`HTTP ${res.status}: ${text.slice(0, 300)}`);
  const body = JSON.parse(text);
  return { reply: body.choices?.[0]?.message?.content ?? "", ms: Date.now() - t0 };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });

  const url = Deno.env.get("SUPABASE_URL")!;
  const userClient = createClient(url, Deno.env.get("SUPABASE_ANON_KEY")!, {
    global: { headers: { Authorization: req.headers.get("Authorization") ?? "" } },
  });
  const { data: isAdmin, error: adminErr } = await userClient.rpc("is_admin");
  if (adminErr || !isAdmin) return json({ error: "Brak uprawnień" }, 403);

  const admin = createClient(url, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
  let body: any;
  try {
    body = await req.json();
  } catch {
    return json({ error: "Niepoprawne JSON" }, 400);
  }

  // Klucz: z formularza (nowy dostawca) albo z Vault (zapisany dostawca)
  async function resolve(): Promise<{ baseUrl: string; apiKey: string; model?: string }> {
    if (body.provider_id) {
      const { data: p, error } = await admin.from("providers").select("*").eq("id", body.provider_id).single();
      if (error || !p) throw new Error("Nie znaleziono dostawcy");
      const { data: key } = await admin.rpc("get_provider_key", { p_id: p.id });
      return {
        baseUrl: body.base_url || p.base_url,
        apiKey: body.api_key || key || "",
        model: body.model || p.model,
      };
    }
    return { baseUrl: body.base_url, apiKey: body.api_key ?? "", model: body.model };
  }

  try {
    switch (body.action) {
      case "models": {
        const r = await resolve();
        if (!r.baseUrl) return json({ error: "Podaj adres URL" }, 400);
        return json({ models: await fetchModels(r.baseUrl, r.apiKey) });
      }
      case "test": {
        const r = await resolve();
        if (!r.baseUrl || !r.model) return json({ error: "Podaj adres URL i model" }, 400);
        return json(await testChat(r.baseUrl, r.apiKey, r.model));
      }
      case "dispatch": {
        const listingId = body.listing_id;
        if (!listingId) return json({ error: "Brak listing_id" }, 400);
        const repo = Deno.env.get("GH_REPO");
        const token = Deno.env.get("GH_TOKEN");
        if (!repo || !token) return json({ error: "Brak sekretów GH_REPO / GH_TOKEN w funkcji" }, 500);
        const res = await fetch(`https://api.github.com/repos/${repo}/actions/workflows/generate.yml/dispatches`, {
          method: "POST",
          headers: {
            Authorization: `Bearer ${token}`,
            Accept: "application/vnd.github+json",
            "X-GitHub-Api-Version": "2022-11-28",
          },
          body: JSON.stringify({ ref: Deno.env.get("GH_REF") ?? "main", inputs: { listing_id: listingId } }),
        });
        if (!res.ok) {
          const t = await res.text();
          await admin.from("listings").update({ status: "failed", error: `GitHub: ${res.status} ${t.slice(0, 200)}` }).eq("id", listingId);
          return json({ error: `GitHub odrzucił start: ${res.status}` }, 502);
        }
        await admin.from("listings").update({ status: "queued", error: null, updated_at: new Date().toISOString() }).eq("id", listingId);
        return json({ ok: true });
      }
      default:
        return json({ error: "Nieznana akcja" }, 400);
    }
  } catch (e) {
    return json({ error: e instanceof Error ? e.message : String(e) }, 500);
  }
});
