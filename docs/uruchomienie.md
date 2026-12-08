# Uruchomienie Useme star

Całość zajmuje ok. 30–45 minut. Kroki 1–4 robisz raz.

## 1. Supabase

1. Wybierz albo utwórz projekt na https://supabase.com (region najlepiej `eu-central-1` lub `eu-west-1`).
2. **SQL Editor** → wklej całą zawartość `supabase/migrations/20261208000000_init.sql` → **Run**.
3. Dodaj siebie jako administratora (w SQL Editor):
   ```sql
   insert into public.admins (email) values ('twoj@email.pl');
   ```
4. **Authentication → Users → Add user**: ten sam e-mail + hasło (zaznacz „Auto confirm”).
5. **Authentication → Sign In / Providers**: wyłącz „Allow new users to sign up” (panel jest tylko dla Ciebie).
6. Zapisz z **Project Settings → API**: `Project URL`, klucz `anon` i klucz `service_role` (ten ostatni jest tajny).

## 2. Funkcja Edge `api`

Najprościej przez Supabase CLI (na swoim komputerze):

```bash
npx supabase login
npx supabase link --project-ref TWOJ_REF
npx supabase functions deploy api
npx supabase secrets set GH_REPO=JogiFPV2/usemestart GH_REF=main GH_TOKEN=github_pat_...
```

`GH_TOKEN`: GitHub → Settings → Developer settings → Fine-grained tokens → nowy token tylko do repo
`usemestart` z uprawnieniem **Actions: Read and write**.

Alternatywa bez CLI: Supabase → Edge Functions → Deploy a new function → wklej `supabase/functions/api/index.ts`,
nazwa `api`, a sekrety dodaj w Edge Functions → Secrets.

## 3. GitHub (sekrety dla generatora)

Repo → Settings → Secrets and variables → Actions:

| Typ | Nazwa | Wartość |
|---|---|---|
| Secret | `SUPABASE_URL` | Project URL |
| Secret | `SUPABASE_SERVICE_ROLE_KEY` | klucz service_role |
| Secret | `TELEGRAM_BOT_TOKEN` | token bota (krok 4), opcjonalnie |
| Secret | `TELEGRAM_CHAT_ID` | Twój chat id (krok 4), opcjonalnie |
| Variable | `PANEL_URL` | adres panelu, np. `https://twojadomena.pl/panel/` |

> Uwaga: repo jest obecnie **publiczne**. Kod nie zawiera sekretów, ale logi GitHub Actions w publicznym repo
> widzi każdy (nazwy modeli, statusy, ewentualne komunikaty błędów). Jeśli to przeszkadza, zmień repo na prywatne
> (darmowy limit to wtedy 2000 minut miesięcznie, jedno ogłoszenie to ok. 2–4 minuty).

## 4. Telegram (opcjonalnie)

1. W Telegramie napisz do `@BotFather` → `/newbot` → zapisz token.
2. Napisz cokolwiek do swojego nowego bota.
3. Otwórz `https://api.telegram.org/bot<TOKEN>/getUpdates` i odczytaj `chat.id`.

## 5. Panel na Hostingerze

```bash
cd panel
cp .env.example .env      # wpisz Project URL i klucz anon
npm install
npm run build
```

Wgraj zawartość `panel/dist/` przez Menedżer plików Hostingera (np. do `public_html/panel/`).

## 6. Pierwsze użycie

1. Zaloguj się do panelu.
2. **Dostawcy AI → Dodaj dostawcę**: wybierz szablon, wklej klucz — lista modeli pobierze się sama.
   Wybierz model, kliknij **Testuj połączenie**, zapisz. Powtórz dla kolejnych dostawców.
3. **Ogłoszenia**: wklej link i treść ogłoszenia → **Generuj ofertę**.
4. Po 2–4 minutach oferta pojawi się w panelu (i w Telegramie).
