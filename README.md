# Useme star — generator ofert z 3 prototypami

Wklejasz ogłoszenie z Useme do panelu, a narzędzie w kilka minut przygotowuje:

- analizę ogłoszenia (czego klient naprawdę potrzebuje, wymagania),
- **3 różne wersje rozwiązania** (inny design, układ, styl i podejście), każdą jako działający prototyp HTML,
- **screenshoty** każdej wersji (desktop i telefon),
- opis każdej wersji i jej funkcji,
- **propozycje dodatkowych funkcji**, pytania do klienta, szacowany czas i cenę,
- **gotowy tekst oferty** po polsku do skopiowania.

Nic nie jest wysyłane do Useme automatycznie. Ofertę przeglądasz, poprawiasz i wklejasz sam.
Narzędzie nie pobiera niczego z Useme (regulamin zabrania botów i scrapingu) — treść ogłoszenia wklejasz w panelu.

## Jak to działa

```
Panel (React, statyczne pliki na Hostingerze)
   │ 1. zapis ogłoszenia (Supabase)
   │ 2. funkcja Edge "api" → uruchamia workflow GitHub Actions
   ▼
GitHub Actions: worker (Node.js + TypeScript)
   3. plan: analiza + 3 wersje + oferta (1 zapytanie AI)
   4. 3 prototypy HTML (3 zapytania AI równolegle)
   5. screenshoty (Playwright + Chrome)
   6. zapis do Supabase (tabele + Storage) i powiadomienie Telegram
```

**Dostawcy AI**: jedna warstwa zgodna z API OpenAI (`/chat/completions`, `/models`). Kolejność prób:
darmowe → tanie → płatne (w grupie według priorytetu). Gdy dostawca zwróci błąd, limit albo bezużyteczną
odpowiedź (np. uciętą stronę), generator przechodzi do następnego. Dla jednego ogłoszenia możesz wymusić konkretny model.
Klucze API są w Supabase Vault (zaszyfrowane) i nie wracają do przeglądarki.

| Katalog | Co zawiera |
|---|---|
| `panel/` | Panel: logowanie, ogłoszenia, oferty z prototypami, dostawcy AI |
| `worker/` | Generator uruchamiany w GitHub Actions (+ tryb lokalny do testów) |
| `supabase/migrations/` | Schemat bazy, Vault, uprawnienia, bucket Storage |
| `supabase/functions/api/` | Funkcja Edge: lista modeli, test połączenia, start generatora |
| `.github/workflows/` | `generate.yml` (generator), `test.yml` (testy) |

## Uruchomienie krok po kroku

Szczegółowa instrukcja: [docs/uruchomienie.md](docs/uruchomienie.md).

## Tryb lokalny (porównanie modeli bez Supabase)

```bash
cd worker && npm install
cp providers.example.json providers.local.json   # wpisz swoje klucze
npm run local -- ogloszenie.txt wynik/
```

W `wynik/` pojawią się `plan.json`, `oferta.txt`, `v1.html`…`v3.html` i screenshoty.
W konsoli widać, który model odpowiedział, ile tokenów zużył i ile to trwało.

## Testy

```bash
cd worker && npm test        # łańcuch awaryjny, parsowanie, pełny przebieg z fałszywym AI + screenshoty
cd panel && npm run build
```
