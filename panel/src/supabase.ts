import { createClient } from "@supabase/supabase-js";

const URL = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const KEY = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;
if (!URL || !KEY) {
  document.body.innerHTML = "<p style='padding:24px;font-family:sans-serif'>Brak konfiguracji: ustaw VITE_SUPABASE_URL i VITE_SUPABASE_ANON_KEY w pliku panel/.env i zbuduj panel ponownie.</p>";
  throw new Error("Brak konfiguracji Supabase");
}
export const supabase = createClient(URL, KEY);

export const BUCKET = "prototypes";
export const publicUrl = (path?: string | null) => (path ? supabase.storage.from(BUCKET).getPublicUrl(path).data.publicUrl : "");

/** Wywołanie funkcji Edge "api" z czytelnym komunikatem błędu. */
export async function api<T = any>(body: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.functions.invoke("api", { body });
  if (error) {
    let msg = error.message;
    try {
      const ctx = (error as any).context;
      if (ctx?.json) msg = (await ctx.json()).error ?? msg;
    } catch {
      /* zostaje ogólny komunikat */
    }
    throw new Error(msg);
  }
  return data as T;
}

export interface Provider {
  id: string;
  name: string;
  base_url: string;
  model: string;
  tier: "free" | "cheap" | "paid";
  priority: number;
  enabled: boolean;
  max_tokens: number;
  key_hint: string | null;
}

export interface Listing {
  id: string;
  url: string | null;
  title: string | null;
  description: string | null;
  budget: string | null;
  status: "new" | "queued" | "running" | "ready" | "failed" | "approved" | "rejected";
  forced_provider_id: string | null;
  analysis: any;
  error: string | null;
  run_url: string | null;
  created_at: string;
  updated_at: string;
}

export interface Prototype {
  id: string;
  variant: number;
  name: string | null;
  style: string | null;
  description: string | null;
  features: string[] | null;
  html_path: string | null;
  desktop_png: string | null;
  mobile_png: string | null;
  provider_used: string | null;
}

export interface Offer {
  listing_id: string;
  offer_text: string | null;
  extra_features: { name: string; benefit: string }[] | null;
  questions: string[] | null;
  estimated_days: number | null;
  price_hint: string | null;
  provider_used: string | null;
}

export const STATUS_PL: Record<Listing["status"], string> = {
  new: "Nowe",
  queued: "W kolejce",
  running: "Generuję…",
  ready: "Do akceptacji",
  failed: "Błąd",
  approved: "Zatwierdzone",
  rejected: "Odrzucone",
};

export const TIER_PL = { free: "Darmowy", cheap: "Tani", paid: "Płatny" } as const;
