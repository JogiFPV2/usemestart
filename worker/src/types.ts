export type Tier = "free" | "cheap" | "paid";

export interface Provider {
  id: string;
  name: string;
  base_url: string;
  model: string;
  tier: Tier;
  priority: number;
  enabled: boolean;
  max_tokens: number;
  apiKey?: string; // wczytywany z Vault tuż przed użyciem
}

export interface Listing {
  id: string;
  url: string | null;
  title: string | null;
  description: string | null;
  budget: string | null;
}

export interface VariantPlan {
  name: string;        // np. "Minimalistyczny"
  style: string;       // kolorystyka, typografia, nastrój
  layout: string;      // układ ekranów / sekcji
  approach: string;    // podejście techniczne / UX
  description: string; // opis dla klienta (PL)
  features: string[];  // funkcje w tym wariancie
}

export interface Plan {
  title: string;
  category: "website" | "app" | "automation" | "other";
  summary: string;
  requirements: string[];
  variants: VariantPlan[];
  extra_features: { name: string; benefit: string }[];
  questions: string[];
  estimated_days: number | null;
  price_hint: string | null;
  offer_text: string;
}

export interface CallLog {
  step: string;
  provider: string;
  model: string;
  ok: boolean;
  error?: string;
  prompt_tokens?: number;
  completion_tokens?: number;
  ms: number;
}
