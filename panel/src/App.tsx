import { useEffect, useState } from "react";
import type { Session } from "@supabase/supabase-js";
import { supabase } from "./supabase";
import { Login } from "./pages/Login";
import { Listings } from "./pages/Listings";
import { ListingDetail } from "./pages/ListingDetail";
import { Providers } from "./pages/Providers";

function useHash() {
  const [hash, setHash] = useState(window.location.hash || "#/");
  useEffect(() => {
    const on = () => setHash(window.location.hash || "#/");
    window.addEventListener("hashchange", on);
    return () => window.removeEventListener("hashchange", on);
  }, []);
  return hash;
}

export function App() {
  const [session, setSession] = useState<Session | null | undefined>(undefined);
  const hash = useHash();

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => setSession(data.session));
    const { data } = supabase.auth.onAuthStateChange((_e, s) => setSession(s));
    return () => data.subscription.unsubscribe();
  }, []);

  if (session === undefined) return <div className="center muted">Ładowanie…</div>;
  if (!session) return <Login />;

  const listingMatch = hash.match(/^#\/listing\/([\w-]+)/);
  let page = <Listings />;
  if (listingMatch) page = <ListingDetail id={listingMatch[1]} />;
  else if (hash.startsWith("#/providers")) page = <Providers />;

  return (
    <>
      <header className="topbar">
        <a href="#/" className="brand">Useme star</a>
        <nav>
          <a href="#/" className={!listingMatch && !hash.startsWith("#/providers") ? "active" : ""}>Ogłoszenia</a>
          <a href="#/providers" className={hash.startsWith("#/providers") ? "active" : ""}>Dostawcy AI</a>
        </nav>
        <button className="ghost" onClick={() => supabase.auth.signOut()}>Wyloguj</button>
      </header>
      <main>{page}</main>
    </>
  );
}
