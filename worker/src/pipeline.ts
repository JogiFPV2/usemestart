// Główny przebieg: ogłoszenie -> plan (analiza + 3 wersje + oferta) -> 3 prototypy HTML -> screenshoty.
import { chatWithFallback, extractHtml, extractJson, type FetchLike } from "./ai.ts";
import { HTML_SYSTEM, PLAN_SYSTEM, htmlPrompt, planPrompt, validatePlan } from "./prompts.ts";
import { screenshot, withBrowser, type Shots } from "./screenshots.ts";
import type { CallLog, Listing, Plan, Provider } from "./types.ts";

export interface PrototypeResult {
  variant: number;
  html: string;
  shots?: Shots;
  provider: string;
  error?: string;
}

export interface PipelineResult {
  plan: Plan;
  planProvider: string;
  prototypes: PrototypeResult[];
}

export interface PipelineDeps {
  chain: Provider[];
  log: (l: CallLog) => void | Promise<void>;
  onStatus?: (msg: string) => void | Promise<void>;
  fetchImpl?: FetchLike;
  skipScreenshots?: boolean;
}

export async function runPipeline(listing: Listing, deps: PipelineDeps): Promise<PipelineResult> {
  if (!listing.description || listing.description.trim().length < 20) {
    throw new Error("Brak treści ogłoszenia. Wklej opis ogłoszenia w panelu.");
  }

  await deps.onStatus?.("Analiza ogłoszenia i plan 3 wersji");
  const { value: plan, provider: planProvider } = await chatWithFallback(
    "plan",
    deps.chain,
    [
      { role: "system", content: PLAN_SYSTEM },
      { role: "user", content: planPrompt(listing) },
    ],
    (t) => validatePlan(extractJson(t)),
    deps.log,
    { maxTokens: 6000, fetchImpl: deps.fetchImpl },
  );

  await deps.onStatus?.("Generowanie 3 prototypów (równolegle)");
  // Każda wersja osobno i równolegle: szybciej, a gdy jeden dostawca padnie, pozostałe wersje nie przepadają.
  const prototypes: PrototypeResult[] = await Promise.all(
    plan.variants.map(async (v, i): Promise<PrototypeResult> => {
      try {
        const { value: html, provider } = await chatWithFallback(
          `html_${i + 1}`,
          deps.chain,
          [
            { role: "system", content: HTML_SYSTEM },
            { role: "user", content: htmlPrompt(plan, v, i) },
          ],
          extractHtml,
          deps.log,
          { maxTokens: 16000, fetchImpl: deps.fetchImpl },
        );
        return { variant: i + 1, html, provider: `${provider.name} / ${provider.model}` };
      } catch (e) {
        return { variant: i + 1, html: "", provider: "", error: e instanceof Error ? e.message : String(e) };
      }
    }),
  );

  if (!deps.skipScreenshots && prototypes.some((p) => p.html)) {
    await deps.onStatus?.("Screenshoty desktop i mobile");
    await withBrowser(async (b) => {
      for (const p of prototypes) {
        if (!p.html) continue;
        try {
          p.shots = await screenshot(b, p.html);
        } catch (e) {
          p.error = `Screenshot: ${e instanceof Error ? e.message : String(e)}`;
        }
      }
    });
  }

  return { plan, planProvider: `${planProvider.name} / ${planProvider.model}`, prototypes };
}
