// Warstwa dostawców AI: jedno API zgodne z OpenAI (/chat/completions) + łańcuch awaryjny.
// Kolejność: darmowe -> tanie -> płatne, w grupie wg priority. Gdy dostawca zwróci błąd,
// przekroczy limit albo da odpowiedź, której nie da się użyć, przechodzimy do następnego.
import type { CallLog, Provider, Tier } from "./types.ts";

const TIER_ORDER: Record<Tier, number> = { free: 0, cheap: 1, paid: 2 };

export function orderProviders(providers: Provider[], forcedId?: string | null): Provider[] {
  if (forcedId) return providers.filter((p) => p.id === forcedId);
  return providers
    .filter((p) => p.enabled)
    .sort((a, b) => TIER_ORDER[a.tier] - TIER_ORDER[b.tier] || a.priority - b.priority || a.name.localeCompare(b.name));
}

export interface ChatMessage {
  role: "system" | "user" | "assistant";
  content: string;
}

export interface ChatResult {
  text: string;
  provider: Provider;
  prompt_tokens?: number;
  completion_tokens?: number;
}

function headers(p: Provider): Record<string, string> {
  const h: Record<string, string> = { "Content-Type": "application/json" };
  if (p.apiKey) h.Authorization = `Bearer ${p.apiKey}`;
  if (p.base_url.includes("api.anthropic.com") && p.apiKey) {
    h["x-api-key"] = p.apiKey;
    h["anthropic-version"] = "2023-06-01";
  }
  return h;
}

export type FetchLike = typeof fetch;

export async function chatOnce(
  p: Provider,
  messages: ChatMessage[],
  opts: { maxTokens?: number; timeoutMs?: number; fetchImpl?: FetchLike } = {},
): Promise<ChatResult> {
  const f = opts.fetchImpl ?? fetch;
  // Celowo bez temperature i response_format: część dostawców (np. Anthropic w trybie zgodności
  // z OpenAI) odrzuca te pola. JSON wyciągamy z tekstu.
  const res = await f(`${p.base_url.replace(/\/+$/, "")}/chat/completions`, {
    method: "POST",
    headers: headers(p),
    body: JSON.stringify({ model: p.model, messages, max_tokens: Math.min(opts.maxTokens ?? p.max_tokens, p.max_tokens) }),
    signal: AbortSignal.timeout(opts.timeoutMs ?? 240_000),
  });
  const raw = await res.text();
  if (!res.ok) throw new Error(`HTTP ${res.status}: ${raw.slice(0, 300)}`);
  let body: any;
  try {
    body = JSON.parse(raw);
  } catch {
    throw new Error(`Odpowiedź nie jest JSON: ${raw.slice(0, 200)}`);
  }
  const text = body.choices?.[0]?.message?.content;
  if (typeof text !== "string" || !text.trim()) throw new Error("Pusta odpowiedź modelu");
  return {
    text,
    provider: p,
    prompt_tokens: body.usage?.prompt_tokens,
    completion_tokens: body.usage?.completion_tokens,
  };
}

/**
 * Próbuje kolejnych dostawców, aż `validate` zaakceptuje wynik.
 * `validate` rzuca błąd, gdy odpowiedź jest bezużyteczna (np. brak JSON / brak HTML).
 */
export async function chatWithFallback<T>(
  step: string,
  chain: Provider[],
  messages: ChatMessage[],
  validate: (text: string) => T,
  log: (l: CallLog) => void | Promise<void>,
  opts: { maxTokens?: number; fetchImpl?: FetchLike } = {},
): Promise<{ value: T; provider: Provider }> {
  if (chain.length === 0) throw new Error("Brak włączonych dostawców AI");
  const errors: string[] = [];
  for (const p of chain) {
    const t0 = Date.now();
    try {
      const r = await chatOnce(p, messages, opts);
      const value = validate(r.text);
      await log({ step, provider: p.name, model: p.model, ok: true, prompt_tokens: r.prompt_tokens, completion_tokens: r.completion_tokens, ms: Date.now() - t0 });
      return { value, provider: p };
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      errors.push(`${p.name}/${p.model}: ${msg}`);
      await log({ step, provider: p.name, model: p.model, ok: false, error: msg.slice(0, 500), ms: Date.now() - t0 });
    }
  }
  throw new Error(`Wszyscy dostawcy zawiedli (${step}):\n` + errors.join("\n"));
}

/** Wyciąga pierwszy obiekt JSON z tekstu (także z bloku ```json). */
export function extractJson(text: string): any {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidates = [fenced?.[1], text];
  for (const c of candidates) {
    if (!c) continue;
    const start = c.indexOf("{");
    const end = c.lastIndexOf("}");
    if (start === -1 || end <= start) continue;
    try {
      return JSON.parse(c.slice(start, end + 1));
    } catch {
      /* następny kandydat */
    }
  }
  throw new Error("Nie znaleziono poprawnego JSON w odpowiedzi");
}

/** Wyciąga kompletny dokument HTML z odpowiedzi. */
export function extractHtml(text: string): string {
  const fenced = text.match(/```html\s*([\s\S]*?)```/i);
  let html = (fenced?.[1] ?? text).trim();
  const start = html.search(/<!doctype html|<html/i);
  if (start > 0) html = html.slice(start);
  const end = html.toLowerCase().lastIndexOf("</html>");
  if (start === -1 || end === -1) throw new Error("Odpowiedź nie zawiera pełnego dokumentu HTML (może ucięta przez limit tokenów)");
  html = html.slice(0, end + "</html>".length);
  if (html.length < 1500) throw new Error("HTML jest podejrzanie krótki");
  return html;
}
