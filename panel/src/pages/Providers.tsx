import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { api, supabase, TIER_PL, type Provider } from "../supabase";

// Gotowe adresy popularnych dostawców (API zgodne z OpenAI). Wszystko można zmienić w formularzu.
const PRESETS: { name: string; base_url: string; tier: Provider["tier"] }[] = [
  { name: "Google AI Studio (Gemini)", base_url: "https://generativelanguage.googleapis.com/v1beta/openai", tier: "free" },
  { name: "Groq", base_url: "https://api.groq.com/openai/v1", tier: "free" },
  { name: "Cerebras", base_url: "https://api.cerebras.ai/v1", tier: "free" },
  { name: "GitHub Models", base_url: "https://models.github.ai/inference", tier: "free" },
  { name: "OpenRouter", base_url: "https://openrouter.ai/api/v1", tier: "free" },
  { name: "Z.ai (GLM)", base_url: "https://api.z.ai/api/paas/v4", tier: "free" },
  { name: "Mistral", base_url: "https://api.mistral.ai/v1", tier: "free" },
  { name: "OmniRoute", base_url: "", tier: "cheap" },
  { name: "OpenAI", base_url: "https://api.openai.com/v1", tier: "paid" },
  { name: "Anthropic", base_url: "https://api.anthropic.com/v1", tier: "paid" },
];

const EMPTY = { id: "", name: "", base_url: "", model: "", tier: "free" as Provider["tier"], priority: 100, enabled: true, max_tokens: 16000, api_key: "" };

export function Providers() {
  const [items, setItems] = useState<Provider[]>([]);
  const [editing, setEditing] = useState<typeof EMPTY | null>(null);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    const { data, error } = await supabase.from("providers").select("*");
    if (error) return setError(error.message);
    const order = { free: 0, cheap: 1, paid: 2 };
    setItems(((data as Provider[]) ?? []).sort((a, b) => order[a.tier] - order[b.tier] || a.priority - b.priority));
  }, []);
  useEffect(() => { load(); }, [load]);

  async function toggle(p: Provider) {
    await supabase.from("providers").update({ enabled: !p.enabled }).eq("id", p.id);
    load();
  }
  async function remove(p: Provider) {
    if (!window.confirm(`Usunąć dostawcę ${p.name} razem z kluczem?`)) return;
    const { error } = await supabase.rpc("delete_provider", { p_id: p.id });
    if (error) setError(error.message);
    load();
  }

  return (
    <>
      <section className="card">
        <div className="row spread">
          <h2>Dostawcy AI</h2>
          <button onClick={() => setEditing({ ...EMPTY })}>Dodaj dostawcę</button>
        </div>
        <p className="muted small">Generator próbuje dostawców od góry: najpierw darmowe, potem tanie, na końcu płatne. W grupie decyduje priorytet (mniejszy = wcześniej). Gdy dostawca zwróci błąd lub limit, przechodzi do następnego.</p>
        {error && <p className="error">{error}</p>}
        <table className="list">
          <thead><tr><th>Grupa</th><th>Prio</th><th className="grow">Nazwa / model</th><th>Klucz</th><th>Aktywny</th><th></th></tr></thead>
          <tbody>
            {items.map((p) => (
              <tr key={p.id}>
                <td><span className={`badge t-${p.tier}`}>{TIER_PL[p.tier]}</span></td>
                <td>{p.priority}</td>
                <td className="grow"><b>{p.name}</b><br /><span className="muted small">{p.model} · {p.base_url}</span></td>
                <td className="muted">{p.key_hint ? `…${p.key_hint}` : "brak"}</td>
                <td><input type="checkbox" checked={p.enabled} onChange={() => toggle(p)} /></td>
                <td className="nowrap">
                  <button className="ghost" onClick={() => setEditing({ ...p, api_key: "" })}>Edytuj</button>
                  <button className="ghost" onClick={() => remove(p)}>Usuń</button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {items.length === 0 && <p className="muted">Brak dostawców. Dodaj pierwszego.</p>}
      </section>
      {editing && <ProviderForm initial={editing} onClose={() => { setEditing(null); load(); }} />}
    </>
  );
}

function ProviderForm({ initial, onClose }: { initial: typeof EMPTY; onClose: () => void }) {
  const [f, setF] = useState(initial);
  const [models, setModels] = useState<string[]>([]);
  const [modelsMsg, setModelsMsg] = useState("");
  const [testMsg, setTestMsg] = useState("");
  const [busy, setBusy] = useState(false);
  const [manual, setManual] = useState(false);
  const set = <K extends keyof typeof EMPTY>(k: K, v: (typeof EMPTY)[K]) => setF((x) => ({ ...x, [k]: v }));

  // Klucz z formularza albo (przy edycji) zapisany w Vault — po stronie funkcji Edge
  const creds = () => ({ base_url: f.base_url, api_key: f.api_key || undefined, provider_id: f.id || undefined });

  // Automatyczne pobranie listy modeli po wpisaniu URL i klucza (z opóźnieniem 0,8 s)
  const timer = useRef<number | undefined>(undefined);
  useEffect(() => {
    if (!f.base_url || (!f.api_key && !f.id)) return;
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(async () => {
      setModelsMsg("Pobieram listę modeli…");
      try {
        const { models } = await api<{ models: string[] }>({ action: "models", ...creds() });
        setModels(models);
        setModelsMsg(models.length ? `Znaleziono ${models.length} modeli` : "Dostawca nie zwrócił modeli. Wpisz nazwę ręcznie.");
        if (!models.length) setManual(true);
      } catch (e) {
        setModels([]);
        setManual(true);
        setModelsMsg("Nie udało się pobrać listy: " + (e as Error).message + ". Wpisz nazwę modelu ręcznie.");
      }
    }, 800);
    return () => window.clearTimeout(timer.current);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [f.base_url, f.api_key]);

  async function test() {
    setTestMsg("Testuję…");
    try {
      const r = await api<{ reply: string; ms: number }>({ action: "test", ...creds(), model: f.model });
      setTestMsg(`Działa (${(r.ms / 1000).toFixed(1)} s): „${r.reply.trim().slice(0, 60)}”`);
    } catch (e) {
      setTestMsg("Błąd: " + (e as Error).message);
    }
  }

  async function save(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    const { error } = await supabase.rpc("save_provider", {
      p_id: f.id || null, p_name: f.name, p_base_url: f.base_url, p_model: f.model, p_tier: f.tier,
      p_priority: f.priority, p_enabled: f.enabled, p_max_tokens: f.max_tokens, p_api_key: f.api_key || null,
    });
    setBusy(false);
    if (error) return setTestMsg("Błąd zapisu: " + error.message);
    onClose();
  }

  return (
    <div className="modal" onClick={onClose}>
      <form className="card modal-form" onClick={(e) => e.stopPropagation()} onSubmit={save}>
        <h2>{f.id ? "Edytuj dostawcę" : "Dodaj dostawcę"}</h2>
        {!f.id && (
          <label>Szablon
            <select defaultValue="" onChange={(e) => { const p = PRESETS[Number(e.target.value)]; if (p) setF((x) => ({ ...x, name: p.name, base_url: p.base_url, tier: p.tier })); }}>
              <option value="">— własny —</option>
              {PRESETS.map((p, i) => <option key={p.name} value={i}>{p.name}</option>)}
            </select>
          </label>
        )}
        <label>Nazwa<input value={f.name} onChange={(e) => set("name", e.target.value)} required /></label>
        <label>Adres URL API (zgodnego z OpenAI)<input type="url" value={f.base_url} onChange={(e) => set("base_url", e.target.value)} placeholder="https://…/v1" required /></label>
        <label>Klucz API
          <input type="password" value={f.api_key} onChange={(e) => set("api_key", e.target.value)} autoComplete="off"
            placeholder={f.id ? "zostaw puste, żeby nie zmieniać" : "wklej klucz"} />
        </label>
        <label>Model {models.length > 0 && <button type="button" className="link" onClick={() => setManual(!manual)}>{manual ? "wybierz z listy" : "wpisz ręcznie"}</button>}
          {models.length > 0 && !manual ? (
            <select value={f.model} onChange={(e) => set("model", e.target.value)} required>
              <option value="">— wybierz model —</option>
              {models.map((m) => <option key={m}>{m}</option>)}
            </select>
          ) : (
            <input value={f.model} onChange={(e) => set("model", e.target.value)} placeholder="np. llama-3.3-70b-versatile" required />
          )}
        </label>
        {modelsMsg && <p className="muted small">{modelsMsg}</p>}
        <div className="row">
          <label>Grupa
            <select value={f.tier} onChange={(e) => set("tier", e.target.value as Provider["tier"])}>
              <option value="free">Darmowy</option><option value="cheap">Tani</option><option value="paid">Płatny</option>
            </select>
          </label>
          <label>Priorytet<input type="number" value={f.priority} onChange={(e) => set("priority", Number(e.target.value))} /></label>
          <label>Maks. tokenów<input type="number" value={f.max_tokens} onChange={(e) => set("max_tokens", Number(e.target.value))} /></label>
          <label className="check"><input type="checkbox" checked={f.enabled} onChange={(e) => set("enabled", e.target.checked)} /> Aktywny</label>
        </div>
        <div className="row">
          <button type="button" className="ghost" onClick={test} disabled={!f.base_url || !f.model}>Testuj połączenie</button>
          <span className="grow" />
          <button type="button" className="ghost" onClick={onClose}>Anuluj</button>
          <button disabled={busy}>Zapisz</button>
        </div>
        {testMsg && <p className="note">{testMsg}</p>}
      </form>
    </div>
  );
}
