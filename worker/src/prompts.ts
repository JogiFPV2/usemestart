import type { Listing, Plan, VariantPlan } from "./types.ts";

export const PLAN_SYSTEM = `Jesteś doświadczonym freelancerem (web, aplikacje, automatyzacje) przygotowującym oferty na platformie Useme.
Na podstawie ogłoszenia klienta przygotowujesz analizę i plan TRZECH wyraźnie różnych wersji rozwiązania.
Wersje muszą różnić się designem, układem, stylem ORAZ podejściem (np. minimalistyczna / odważna-nowoczesna / korporacyjna-rozbudowana,
albo dla automatyzacji: no-code / skrypt / pełna aplikacja). Pisz po polsku, konkretnie, bez lania wody.
Odpowiadasz WYŁĄCZNIE jednym obiektem JSON, bez komentarzy.`;

export function planPrompt(l: Listing): string {
  return `Ogłoszenie z Useme:
Tytuł: ${l.title ?? "(brak)"}
Budżet: ${l.budget ?? "(nie podano)"}
Link: ${l.url ?? "(brak)"}
Treść:
"""
${(l.description ?? "").slice(0, 12000)}
"""

Zwróć JSON o dokładnie takiej strukturze:
{
  "title": "krótki tytuł projektu",
  "category": "website" | "app" | "automation" | "other",
  "summary": "2-3 zdania: czego klient naprawdę potrzebuje",
  "requirements": ["wymaganie 1", "..."],
  "variants": [
    {
      "name": "nazwa wersji, np. Minimalistyczna",
      "style": "kolory (podaj hex), typografia, nastrój",
      "layout": "układ: sekcje strony albo ekrany aplikacji albo kroki automatyzacji",
      "approach": "podejście techniczne i UX, technologie",
      "description": "3-4 zdania opisu tej wersji dla klienta",
      "features": ["funkcja 1", "funkcja 2", "..."]
    }
    // dokładnie 3 elementy
  ],
  "extra_features": [{"name": "dodatkowa funkcja", "benefit": "korzyść dla klienta"}],
  "questions": ["pytanie do klienta, które warto zadać"],
  "estimated_days": liczba dni roboczych albo null,
  "price_hint": "sugerowany przedział ceny w PLN netto albo null",
  "offer_text": "gotowa treść oferty na Useme po polsku (do 1800 znaków): powitanie, zrozumienie potrzeby, 3 przygotowane wersje w skrócie (Wersja 1/2/3), dodatkowe propozycje, termin, zaproszenie do rozmowy. Bez obietnic, których nie da się dotrzymać."
}`;
}

export function validatePlan(raw: any): Plan {
  if (!raw || typeof raw !== "object") throw new Error("Plan nie jest obiektem");
  if (!Array.isArray(raw.variants) || raw.variants.length < 3) throw new Error("Plan nie zawiera 3 wersji");
  if (typeof raw.offer_text !== "string" || raw.offer_text.length < 100) throw new Error("Brak tekstu oferty");
  const str = (x: unknown) => (typeof x === "string" ? x : x == null ? "" : String(x));
  const arr = (x: unknown) => (Array.isArray(x) ? x.map(str).filter(Boolean) : []);
  const cat = ["website", "app", "automation", "other"].includes(raw.category) ? raw.category : "other";
  return {
    title: str(raw.title) || "Projekt",
    category: cat,
    summary: str(raw.summary),
    requirements: arr(raw.requirements),
    variants: raw.variants.slice(0, 3).map((v: any, i: number) => ({
      name: str(v?.name) || `Wersja ${i + 1}`,
      style: str(v?.style),
      layout: str(v?.layout),
      approach: str(v?.approach),
      description: str(v?.description),
      features: arr(v?.features),
    })),
    extra_features: Array.isArray(raw.extra_features)
      ? raw.extra_features.map((f: any) => ({ name: str(f?.name ?? f), benefit: str(f?.benefit) })).filter((f: any) => f.name)
      : [],
    questions: arr(raw.questions),
    estimated_days: Number.isFinite(Number(raw.estimated_days)) && raw.estimated_days !== null ? Number(raw.estimated_days) : null,
    price_hint: raw.price_hint ? str(raw.price_hint) : null,
    offer_text: raw.offer_text,
  };
}

export const HTML_SYSTEM = `Jesteś świetnym projektantem UI i front-end developerem. Tworzysz realistyczne, dopracowane prototypy
w JEDNYM samodzielnym pliku HTML. Używasz Tailwind CSS z CDN (<script src="https://cdn.tailwindcss.com"></script>),
Google Fonts są dozwolone, ikony jako inline SVG albo emoji. Bez zewnętrznych obrazków (zamiast zdjęć: gradienty, kształty SVG, ilustracje CSS).
Treści po polsku, realistyczne (nie "Lorem ipsum"). Strona musi wyglądać dobrze na desktopie (1440px) i telefonie (390px).
Odpowiadasz WYŁĄCZNIE kodem HTML w bloku \`\`\`html ... \`\`\`.`;

export function htmlPrompt(plan: Plan, v: VariantPlan, index: number): string {
  const kind =
    plan.category === "website"
      ? "Zrób stronę główną (landing / homepage) z pełnym układem sekcji."
      : plan.category === "app"
        ? "Zrób klikalną makietę aplikacji: główny ekran (dashboard / lista) z nawigacją; inne ekrany jako zakładki przełączane prostym JS na tej samej stronie."
        : plan.category === "automation"
          ? "Zrób stronę prezentującą automatyzację: czytelny schemat przepływu (kroki, integracje, strzałki w SVG/CSS), przykładowy panel/podgląd wyników i opis działania."
          : "Zrób najbardziej pasujący wizualny prototyp rozwiązania.";
  return `Projekt: ${plan.title}
Czego potrzebuje klient: ${plan.summary}
Wymagania: ${plan.requirements.join("; ")}

To jest WERSJA ${index + 1} z 3: "${v.name}"
Styl: ${v.style}
Układ: ${v.layout}
Podejście: ${v.approach}
Funkcje do pokazania: ${v.features.join("; ")}

${kind}
Trzymaj się dokładnie stylu i układu tej wersji, tak żeby wyraźnie różniła się od pozostałych dwóch.
Plik ma mieć maksymalnie ok. 400 linii.`;
}
