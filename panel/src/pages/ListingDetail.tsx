import { useCallback, useEffect, useState } from "react";
import { api, publicUrl, STATUS_PL, supabase, type Listing, type Offer, type Prototype } from "../supabase";

interface AiCall { step: string; provider: string; model: string; ok: boolean; error: string | null; prompt_tokens: number | null; completion_tokens: number | null; ms: number }

export function ListingDetail({ id }: { id: string }) {
  const [listing, setListing] = useState<Listing | null>(null);
  const [protos, setProtos] = useState<Prototype[]>([]);
  const [offer, setOffer] = useState<Offer | null>(null);
  const [offerText, setOfferText] = useState("");
  const [calls, setCalls] = useState<AiCall[]>([]);
  const [preview, setPreview] = useState<string | null>(null);
  const [msg, setMsg] = useState("");

  const load = useCallback(async () => {
    const [l, p, o, c] = await Promise.all([
      supabase.from("listings").select("*").eq("id", id).single(),
      supabase.from("prototypes").select("*").eq("listing_id", id).order("variant"),
      supabase.from("offers").select("*").eq("listing_id", id).maybeSingle(),
      supabase.from("ai_calls").select("*").eq("listing_id", id).order("id"),
    ]);
    if (l.data) setListing(l.data as Listing);
    setProtos((p.data as Prototype[]) ?? []);
    if (o.data) {
      setOffer(o.data as Offer);
      setOfferText((prev) => prev || (o.data as Offer).offer_text || "");
    }
    setCalls((c.data as AiCall[]) ?? []);
  }, [id]);

  useEffect(() => { load(); }, [load]);
  useEffect(() => {
    if (!listing || !["queued", "running"].includes(listing.status)) return;
    const t = setInterval(load, 5000);
    return () => clearInterval(t);
  }, [listing, load]);

  if (!listing) return <p className="muted">Ładowanie…</p>;

  async function setStatus(status: Listing["status"]) {
    await supabase.from("listings").update({ status, updated_at: new Date().toISOString() }).eq("id", id);
    load();
  }
  async function saveOffer() {
    const { error } = await supabase.from("offers").update({ offer_text: offerText, updated_at: new Date().toISOString() }).eq("listing_id", id);
    setMsg(error ? "Błąd: " + error.message : "Zapisano ofertę");
  }
  async function regenerate() {
    try {
      setOfferText("");
      await api({ action: "dispatch", listing_id: id });
      setMsg("Uruchomiono ponownie");
      load();
    } catch (e) {
      setMsg("Błąd: " + (e as Error).message);
    }
  }
  async function openPreview(path: string) {
    // Podgląd przez srcdoc: działa niezależnie od tego, jaki Content-Type Storage nada plikom HTML
    const res = await fetch(publicUrl(path));
    setPreview(await res.text());
  }

  const a = listing.analysis;
  const tokensIn = calls.reduce((s, c) => s + (c.prompt_tokens ?? 0), 0);
  const tokensOut = calls.reduce((s, c) => s + (c.completion_tokens ?? 0), 0);

  return (
    <>
      <section className="card">
        <a href="#/" className="muted">← Ogłoszenia</a>
        <h2>{listing.title || a?.title || "Ogłoszenie"} <span className={`badge s-${listing.status}`}>{STATUS_PL[listing.status]}</span></h2>
        <p className="muted">
          {listing.budget && <>Budżet: {listing.budget} · </>}
          {listing.url && <a href={listing.url} target="_blank" rel="noreferrer">Ogłoszenie na Useme</a>}
          {listing.run_url && <> · <a href={listing.run_url} target="_blank" rel="noreferrer">Log generatora</a></>}
        </p>
        {listing.error && <pre className="error">{listing.error}</pre>}
        <div className="row">
          <button onClick={() => setStatus("approved")} disabled={listing.status === "approved"}>Zatwierdź</button>
          <button className="ghost" onClick={() => setStatus("rejected")}>Odrzuć</button>
          <button className="ghost" onClick={regenerate} disabled={["queued", "running"].includes(listing.status)}>Generuj ponownie</button>
        </div>
        {msg && <p className="note">{msg}</p>}
        <details>
          <summary>Treść ogłoszenia</summary>
          <pre className="pre">{listing.description}</pre>
        </details>
      </section>

      {a && (
        <section className="card">
          <h3>Analiza</h3>
          <p>{a.summary}</p>
          {a.requirements?.length > 0 && <ul>{a.requirements.map((r: string, i: number) => <li key={i}>{r}</li>)}</ul>}
        </section>
      )}

      {protos.length > 0 && (
        <section className="protos">
          {protos.map((p) => (
            <article className="card proto" key={p.id}>
              <h3>Wersja {p.variant}: {p.name}</h3>
              {p.desktop_png ? (
                <div className="shots">
                  <a href={publicUrl(p.desktop_png)} target="_blank" rel="noreferrer"><img src={publicUrl(p.desktop_png)} alt={`Wersja ${p.variant} desktop`} /></a>
                  {p.mobile_png && <a href={publicUrl(p.mobile_png)} target="_blank" rel="noreferrer"><img className="mobile" src={publicUrl(p.mobile_png)} alt={`Wersja ${p.variant} telefon`} /></a>}
                </div>
              ) : <p className="muted">Brak screenshotu</p>}
              <p>{p.description}</p>
              <p className="muted small">Styl: {p.style}</p>
              {p.features && p.features.length > 0 && <ul className="small">{p.features.map((f, i) => <li key={i}>{f}</li>)}</ul>}
              <div className="row">
                {p.html_path && <button className="ghost" onClick={() => openPreview(p.html_path!)}>Podgląd na żywo</button>}
                {p.html_path && <a className="button ghost" href={publicUrl(p.html_path) + "?download"}>Pobierz HTML</a>}
              </div>
              <p className="muted small">Model: {p.provider_used}</p>
            </article>
          ))}
        </section>
      )}

      {offer && (
        <section className="card">
          <h3>Oferta</h3>
          <p className="muted small">
            {offer.estimated_days != null && <>Szacowany czas: {offer.estimated_days} dni · </>}
            {offer.price_hint && <>Sugerowana cena: {offer.price_hint} · </>}
            Model: {offer.provider_used}
          </p>
          <textarea rows={14} value={offerText} onChange={(e) => setOfferText(e.target.value)} />
          <div className="row">
            <button onClick={() => { navigator.clipboard.writeText(offerText); setMsg("Skopiowano do schowka"); }}>Kopiuj</button>
            <button className="ghost" onClick={saveOffer}>Zapisz zmiany</button>
          </div>
          {offer.extra_features && offer.extra_features.length > 0 && (
            <>
              <h4>Propozycje dodatkowych funkcji</h4>
              <ul>{offer.extra_features.map((f, i) => <li key={i}><b>{f.name}</b>{f.benefit && <> — {f.benefit}</>}</li>)}</ul>
            </>
          )}
          {offer.questions && offer.questions.length > 0 && (
            <>
              <h4>Pytania do klienta</h4>
              <ul>{offer.questions.map((q, i) => <li key={i}>{q}</li>)}</ul>
            </>
          )}
        </section>
      )}

      {calls.length > 0 && (
        <section className="card">
          <details>
            <summary>Wywołania AI ({calls.length}, tokeny: {tokensIn} wej. / {tokensOut} wyj.)</summary>
            <table className="small">
              <thead><tr><th>Krok</th><th>Dostawca / model</th><th>Wynik</th><th>Tokeny</th><th>Czas</th></tr></thead>
              <tbody>
                {calls.map((c, i) => (
                  <tr key={i}>
                    <td>{c.step}</td>
                    <td>{c.provider} / {c.model}</td>
                    <td className={c.ok ? "" : "error"}>{c.ok ? "OK" : c.error}</td>
                    <td>{c.prompt_tokens ?? "?"} / {c.completion_tokens ?? "?"}</td>
                    <td>{(c.ms / 1000).toFixed(1)} s</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </details>
        </section>
      )}

      {preview !== null && (
        <div className="modal" onClick={() => setPreview(null)}>
          <div className="modal-body" onClick={(e) => e.stopPropagation()}>
            <button className="ghost close" onClick={() => setPreview(null)}>Zamknij</button>
            <iframe title="Podgląd" srcDoc={preview} sandbox="allow-scripts" />
          </div>
        </div>
      )}
    </>
  );
}
