import { useCallback, useEffect, useState, type FormEvent } from "react";
import { api, STATUS_PL, supabase, type Listing, type Provider } from "../supabase";

export function Listings() {
  const [items, setItems] = useState<Listing[]>([]);
  const [providers, setProviders] = useState<Provider[]>([]);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    const { data, error } = await supabase.from("listings").select("*").order("created_at", { ascending: false }).limit(100);
    if (error) setError(error.message);
    else setItems(data as Listing[]);
  }, []);

  useEffect(() => {
    load();
    supabase.from("providers").select("*").order("priority").then(({ data }) => setProviders((data as Provider[]) ?? []));
  }, [load]);

  // Odświeżanie co 5 s, dopóki coś się generuje
  useEffect(() => {
    if (!items.some((i) => i.status === "queued" || i.status === "running")) return;
    const t = setInterval(load, 5000);
    return () => clearInterval(t);
  }, [items, load]);

  return (
    <>
      <NewListing providers={providers} onCreated={load} />
      <section className="card">
        <h2>Ogłoszenia</h2>
        {error && <p className="error">{error}</p>}
        {items.length === 0 && <p className="muted">Brak ogłoszeń. Wklej pierwsze powyżej.</p>}
        <table className="list">
          <tbody>
            {items.map((l) => (
              <tr key={l.id} onClick={() => (window.location.hash = `#/listing/${l.id}`)}>
                <td><span className={`badge s-${l.status}`}>{STATUS_PL[l.status]}</span></td>
                <td className="grow">{l.title || l.analysis?.title || (l.description ?? "").slice(0, 80) || l.url}</td>
                <td className="muted">{l.budget}</td>
                <td className="muted nowrap">{new Date(l.created_at).toLocaleString("pl-PL")}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
    </>
  );
}

function NewListing({ providers, onCreated }: { providers: Provider[]; onCreated: () => void }) {
  const [url, setUrl] = useState("");
  const [title, setTitle] = useState("");
  const [budget, setBudget] = useState("");
  const [description, setDescription] = useState("");
  const [forced, setForced] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setMsg("");
    const { data, error } = await supabase
      .from("listings")
      .insert({ url: url || null, title: title || null, budget: budget || null, description, forced_provider_id: forced || null })
      .select()
      .single();
    if (error) {
      setMsg("Błąd zapisu: " + error.message);
      setBusy(false);
      return;
    }
    try {
      await api({ action: "dispatch", listing_id: data.id });
      setMsg("Wysłano do generatora. Wynik pojawi się za kilka minut, dostaniesz też powiadomienie w Telegramie.");
      setUrl(""); setTitle(""); setBudget(""); setDescription(""); setForced("");
    } catch (err) {
      setMsg("Ogłoszenie zapisane, ale nie udało się uruchomić generatora: " + (err as Error).message);
    }
    setBusy(false);
    onCreated();
  }

  return (
    <form className="card" onSubmit={submit}>
      <h2>Nowe ogłoszenie</h2>
      <div className="row">
        <label className="grow">Link do ogłoszenia na Useme<input type="url" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://useme.com/pl/jobs/..." /></label>
        <label>Budżet<input value={budget} onChange={(e) => setBudget(e.target.value)} placeholder="np. 1000–3000 zł" /></label>
      </div>
      <label>Tytuł<input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="opcjonalnie, AI sam nada tytuł" /></label>
      <label>Treść ogłoszenia (skopiuj z Useme)
        <textarea value={description} onChange={(e) => setDescription(e.target.value)} rows={8} required minLength={20} placeholder="Wklej pełny opis zlecenia…" />
      </label>
      <div className="row">
        <label className="grow">Model
          <select value={forced} onChange={(e) => setForced(e.target.value)}>
            <option value="">Automatycznie (darmowe → tanie → płatne)</option>
            {providers.map((p) => <option key={p.id} value={p.id}>Tylko: {p.name} / {p.model}</option>)}
          </select>
        </label>
        <button disabled={busy}>{busy ? "Wysyłam…" : "Generuj ofertę"}</button>
      </div>
      {msg && <p className="note">{msg}</p>}
    </form>
  );
}
