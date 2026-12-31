# Geoquest – Hinweise für Claude

Noah baut ein **GeoGuessr-Nachbau** („Geoquest“) für Freunde. Antworten und Oberfläche auf **Deutsch**.

## Arbeitsweise (vereinbart)

- **Nach jedem Schritt:** committen, auf den Branch `claude/laughing-gates-hfuile` pushen und Noah einen
  **fertigen Prompt für den nächsten Schritt** geben (kopierbarer Codeblock). Noah führt das in einem neuen
  Chat weiter, um Credits zu sparen. Deshalb gilt: alles Wichtige steht hier und im Code, nicht nur im Chat.
- Keine Pull Requests, außer Noah verlangt es.
- Kein GeoGuessr-Logo, -Name, keine proprietäre Schrift/Icons/Grafiken (Marken/Urheberrecht von GeoGuessr AB). Layout, Farbstimmung, Bedienung,
  Animationen und Spielmechanik dürfen nah am Original sein. Icons/Logo selbst zeichnen (SVG), freie Schrift
  (OFL, selbst gehostet unter `fonts/`, **keine** Google-Fonts-CDN wegen DSGVO).
- **Schrift:** GeoGuessr nutzt „Neo Sans“ (kommerziell, nicht kopieren). Wir nehmen **Exo 2** (OFL), dem Original am
  ähnlichsten: Überschriften, Buttons, Beschriftungen und Zahlen **kursiv**, Fließtext aufrecht.

## Lizenz

- **AGPL-3.0-or-later** (`LICENSE` = offizieller Text, `NOTICE.md` = Kurzfassung auf Deutsch). Gewollt ist: Andere dürfen
  den Code nutzen und ändern, müssen Verbesserungen aber unter AGPL zurückgeben – auch wenn sie ihn nur als
  Webdienst betreiben (deshalb AGPL statt GPL). Rechteinhaber ist **CraftCode Studios** (so steht es auch in der Fußzeile des Schulplaners; kein Klarname im Repo).
- Name „Geoquest“ und Logo sind laut `NOTICE.md` nicht mitlizenziert (AGPL §7).
- **AGPL §13:** In der Oberfläche muss ein gut sichtbarer Link **„Quellcode“** zum Repository stehen (z. B. Fußzeile
  der Startseite und im Menü), damit Nutzer an den Quellcode kommen.
- Kopfzeile in **jeder** eigenen Quelldatei (JS/CSS/SQL/HTML passend kommentiert):
  `// Copyright (C) 2026 CraftCode Studios` und `// SPDX-License-Identifier: AGPL-3.0-or-later`.
  In der Oberfläche (Fußzeile): „© 2026 CraftCode Studios“ plus Link „Quellcode“.
- Bibliotheken und Schriften von Dritten behalten ihre eigene Lizenz (OFL, MIT …). Sobald `vendor/` oder `fonts/`
  befüllt werden, **`THIRD_PARTY.md`** anlegen: Name, Version, Lizenz, Link, Lizenztext (OFL/MIT verlangen,
  dass der Hinweis mitgeliefert wird). MIT und OFL sind mit der AGPL vereinbar.
- Beiträge anderer gehören diesen selbst und fallen unter dieselbe AGPL.

## Entscheidungen

- **Hosting:** GitHub Pages (reines HTML/CSS/JS, kein Build nötig, ES-Module) + **Supabase** (Auth, Postgres,
  Realtime, Edge Function). Kein eigener Server. (Das Repo ist privat – GitHub Pages für private Repos braucht
  einen bezahlten Plan, sonst Repo öffentlich machen. Es stehen keine Geheimnisse im Repo.)
- **Karten/Street View:** Google Maps JavaScript API (Key kommt aus `js/config.js`, per HTTP-Referrer auf die
  Pages-Domain beschränken). Nur über die offiziellen APIs, mit sichtbarem Google-Logo, nichts zwischenspeichern.
- **Login (drei Wege; der dritte ist der Zugangscode, siehe Nachtrag 31.12.):**
  1. **Twitch** über Supabase Auth. Erlaubt sind nur Konten, deren **Twitch-ID** in der Tabelle
     `allowed_twitch_ids` steht (nur IDs, keine Namen). `rpc('ensure_profile')` prüft das nach dem Login.
  2. **Schulplaner** (Noahs anderes Projekt, Repo `Scharfzahn/Schulplaner-`, läuft auf einem Raspberry Pi unter
     `https://schulplaner.cyou`). Ablauf siehe unten.
- Spiellogik liegt **in der Datenbank** (RPC-Funktionen). Der Browser schreibt nie direkt in Tabellen.

## Supabase-Projekt

- Name **Geoquest**, Ref `wthwrvdvamqlpwsrxrkj`, Region eu-central-1, Organisation „Foody Org“
  (eigenes Projekt, getrennt von Foody und WerMachtWas).
- URL `https://wthwrvdvamqlpwsrxrkj.supabase.co`
- Publishable Key `sb_publishable_iBXxjOruyoWYxA3KyedDOQ_3dOV-r6S` (öffentlich, darf ins Frontend)
- Migrationen: `supabase/migrations/` (bereits angewendet). Neue Änderungen als neue Datei **und** per
  Supabase-MCP `apply_migration`.
- Edge Function: `supabase/functions/schulplaner-login/index.ts` (deployt, `verify_jwt=false`).

### Datenbank (Kurzfassung)

Tabellen: `profiles`, `allowed_twitch_ids`, `used_nonces`, `games`, `game_players`, `rounds`, `guesses`.
Alle mit RLS, nur Lesen für freigeschaltete Spieler (`is_player()`), Schreiben nur über RPC:

| RPC | Zweck |
| --- | --- |
| `ensure_profile()` | nach Twitch-Login Profil anlegen (prüft Allowlist) |
| `create_game(mode, settings)` | `mode`: `solo` / `party` / `duel`; liefert Raum mit 6-stelligem `code` |
| `join_game(code)`, `leave_game(game_id)`, `update_settings(game_id, settings)` | Lobby |
| `set_team(game_id, user_id, team)` | Team wählen (nur Lobby): `user_id = null` = ich selbst, andere verschieben nur der Host |
| `start_game(game_id, lat, lng, pano)` | Host startet; **der Client sucht den Ort** (Street-View-Abdeckung prüfen) |
| `submit_guess(round_id, lat, lng)` | Tipp; Server rechnet Distanz/Punkte, löst Runde auf, wenn alle geraten haben |
| `finish_round(round_id, force)` | Zeit abgelaufen → jeder Mitspieler darf auflösen (Server prüft die Uhr) |
| `advance_round(game_id, from_round, lat, lng, pano)` | nächste Runde (Party/Solo: nur Host; Duell: jeder, 4 s nach Auflösung); idempotent |
| `server_time()` | Uhrabgleich für Countdowns |
| `bingo_start(game_id)`, `bingo_shot(...)`, `bingo_remove_shot`, `bingo_done`, `bingo_end_play(game_id, force)`, `bingo_vote(shot_id, ok)`, `bingo_votes_done`, `bingo_end_voting` | **Geo-Bingo** (Modus `bingo`), siehe „Nachtrag: Geo-Bingo“ |

Realtime: `games`, `game_players`, `rounds`, `guesses` sind in der Publication. **Empfehlung:** bei jedem Event
den Spielstand neu laden (klein, robust), nicht einzelne Events zusammensetzen.

`settings` (JSON): `rounds` (1–20, Duell 0 = unbegrenzt), `time_limit_s` (0 = keins, sonst 10–600; Standard Party 120,
Duell 180, Solo 0), `moving`, `zooming`, `rotating` (Bewegen/Zoomen/Drehen erlaubt – **nur im Client erzwingen**),
`start_hp` (nur Duell einstellbar: 1.000–20.000, Standard 6000, sonst fest 6000), `teams` (Party 0/2/3/4, Duell 0/2 = Team-Duell, Solo 0), `team_scoring` (nur Party: `best`/`avg`), `guess_countdown_s` 15, `map_size_km` 14916.862.

### Spielregeln (so implementiert)

- Punkte = `5000 · e^(−10 · Entfernung_km / 14916.862)`, bis 25 m volle 5000. 5 Runden → max. 25 000.
- Duell (genau 2 Spieler): `start_hp` HP je Spieler (Standard 6000, in der Lobby/beim Erstellen einstellbar; `start_game` setzt beide darauf). Nach jeder Runde verliert der Schlechtere
  `(Punkte des Besseren − eigene Punkte) × Multiplikator des Besseren` HP. **Jede Seite hat einen eigenen Multiplikator** (`game_players.multiplier`, Migration `20261206000007_duel_multipliers.sql`, per MCP angewendet): Start ×1, Sieg +0,5 (gilt ab der nächsten Runde), Niederlage → ×1, Gleichstand ändert nichts; in `guesses.multiplier` steht der Wert der Runde. Team-Duell: Multiplikator je Team. UI: `.mult-chip` je Seite im HP-Kopf (`sideMult`/`multChip` in `duel.js`).
  **Zeitablauf:** gesetzter, nicht bestätigter Pin wird automatisch abgegeben (`AUTO_SUBMIT_PIN_ON_TIMEOUT = true`); `finish_round` wartet 2 s nach `ends_at`.
  Nach dem ersten Tipp bekommt der Gegner 15 s. Wer nicht tippt, bekommt 0 Punkte. 0 HP = verloren.
  Aufgeben (`leave_game` im Duell) = Niederlage.
- Teams: siehe Abschnitt „Teams“ (Team-Duell mit gemeinsamen HP, Party mit Team-Wertung).
- Party/Solo: feste Rundenzahl, Summe der Punkte, Rangliste. Runde endet, sobald alle geraten haben oder die Zeit um ist.
- Tipps der anderen sind erst nach Auflösung der Runde lesbar (RLS). „Hat schon geraten“-Haken über
  `game_players.guessed_round = games.current_round`.

## Schulplaner-Anmeldung (fertig, Schulplaner-Seite gepusht)

- Im Schulplaner-Repo, Branch **`claude/geoquest-anmeldung`** (noch nicht gemergt; Noah mergt und führt
  `~/Schulplaner/deploy/update.sh` auf dem Pi aus): Partner „geoquest“, Seite `/verbinden/geoquest`,
  Verwaltung → Einstellungen → Karte „Geoquest“ (Einschalten zeigt den Schlüssel **einmal**).
- Ablauf: Frontend öffnet `https://schulplaner.cyou/verbinden/geoquest?zurueck=<Geoquest-URL>&state=<nonce>&server=<Name>`
  (`nonce`: 16–80 Zeichen `[A-Za-z0-9_-]`, im Browser (sessionStorage) merken). Nach „Erlauben“ landet man auf
  `<zurueck>#sp=<ausweis>&state=<nonce>`; bei Abbruch `#sp_abbruch=1&state=<nonce>`. `zurueck` muss mit der im
  Schulplaner eingetragenen Adresse beginnen (Standard `https://scharfzahn.github.io/Geoquest/`).
- Der Browser schickt `{ausweis, nonce}` per POST an die Edge Function `schulplaner-login`; Antwort `{token_hash, name}`;
  dann `supabase.auth.verifyOtp({ token_hash, type: 'magiclink' })` → Sitzung. Der Hash-Teil gehört **sofort** per
  `history.replaceState` aus der Adresszeile entfernt, und das Routing der App darf `#sp=` nicht als Route lesen.
- Der Ausweis ist HMAC-SHA256-signiert, 2 Minuten gültig, einmal benutzbar (`used_nonces`).

## Was Noah noch selbst tun muss (nichts davon im Chat teilen)

Pages-Adresse: **`https://scharfzahn.github.io/Geoquest/`** (Groß-/Kleinschreibung wie der Repo-Name).

1. **GitHub Pages** (siehe „Deployment“ unten): Branch `main` anlegen (aus `claude/laughing-gates-hfuile`) und als
   Standard-Branch setzen; Settings → Pages → Build and deployment → Source: **„GitHub Actions“**. Das Repo ist privat:
   Pages für private Repos gibt es nur mit bezahltem Plan (Pro/Team), sonst Repo öffentlich machen (es stehen keine
   Geheimnisse im Repo).
2. **Twitch:** App auf dev.twitch.tv anlegen (OAuth Redirect URL `https://wthwrvdvamqlpwsrxrkj.supabase.co/auth/v1/callback`);
   Client-ID/Secret im Supabase-Dashboard unter Authentication → Sign In / Providers → Twitch eintragen.
3. **Supabase-Adressen:** Authentication → URL Configuration: **Site URL** = `https://scharfzahn.github.io/Geoquest/`;
   **Redirect URLs**: `https://scharfzahn.github.io/Geoquest/**` und `http://localhost:8080/**`. (Der Code schickt
   `redirectTo = origin + pathname` ohne `index.html`, also genau die Pages-Adresse.)
4. **Allowlist:** `insert into allowed_twitch_ids (twitch_id, note) values ('12345678', 'Noah');` (SQL-Editor).
5. **Schulplaner:** Schulplaner-Branch `claude/geoquest-anmeldung` mergen, `update.sh`, in den Einstellungen „Geoquest“
   einschalten, Rückkehr-Adresse (`zurueck`) **`https://scharfzahn.github.io/Geoquest/`** prüfen (Standard), Schlüssel kopieren →
   Supabase → Edge Functions → Secrets: `SCHULPLANER_KEY` (optional `ALLOWED_ORIGINS`, Standard `https://scharfzahn.github.io`
   – passt zur Pages-Adresse, weil der Origin keinen Pfad hat; localhost ist immer erlaubt).
6. **Google-API-Key:** Maps JavaScript API aktivieren (Abrechnung nötig), Key anlegen, Application restrictions →
   Websites: **`https://scharfzahn.github.io/*`** und `http://localhost:8080/*` (Browser schicken an Google oft nur den
   Origin ohne Pfad, deshalb nicht auf `/Geoquest/*` verengen); API restrictions → nur „Maps JavaScript API“.
   Der Key steht seit Commit 5bff59a in `js/config.js` (`googleMapsKey`) – nur noch die Referrer-Liste wie oben prüfen.
7. Optional: Authentication → Sign In / Providers → „Confirm email“ aktiv lassen (Standard).

## Stand / Fahrplan

- [x] Schulplaner: Partner-Anmeldung (Branch `claude/geoquest-anmeldung`)
- [x] Supabase: Schema, RLS, Spiellogik (getestet), Edge Function `schulplaner-login`
- [x] Frontend 1: Gerüst, Design-System (Farben, freie Schrift, Buttons, Karten), eigenes Logo + SVG-Icons (Vorschau: `#/styleguide`). Link „Design-System“ nur noch in der Fußzeile (seit 07.12. nicht mehr im Menü)
- [x] Frontend 2: Login (Twitch + Schulplaner), Startseite, Profil
- [x] Frontend 3: Spielansicht (Street View, Guess-Karte, Timer, Kompass), Ergebnis-Screen (Linie, Punkte-Balken, Pin-Drop), Endabrechnung, Solo komplett spielbar
- [x] Frontend 4: Lobby/Party in Echtzeit, Rangliste, Podium (Stand: siehe unten)
- [x] Frontend 5: Duell mit Schadensleiste (HP-Balken mit „Geister“-Segment, Multiplikator-Anzeige, Treffer-Animation, Endbildschirm, Revanche)
- [x] Deployment (GitHub Actions → Pages), README, Mobil-Layout, Feinschliff (Stand: siehe „Stand nach Schritt 6“)
- [x] Teams (Team-Duell + Party mit Teams), getestet (siehe „Teams“)
- [x] Ergebnis-Kamerafahrt (Vektor, Van Wijk), Überblenden Street View → Karte, heller Start-Gong (siehe Nachtrag 07.12., 5. Runde)
- [x] Lern-Seite `#/lernen` (Grundlagen + Länder-Steckbriefe, Fotos unter `img/guide/`, siehe Nachtrag 07.12., 6. Runde)
- [x] Geo-Bingo (Modus `bingo`: Feld mit Begriffen, freie Street-View-Suche, Screenshots, Abstimmung, Auswertung; siehe Nachtrag 11.12.)
- [x] Neues Logo (App-Icon mit Weltkugel + Pin, nach Logo-Board; `img/logo*.svg`, Favicon, PWA-Icons, og-image; auch im Schulplaner-Repo als `public/img/partner/geoquest.svg`, Branch `claude/geoquest-logo`)

## Frontend-Konventionen (geplant)

- Kein Build: `index.html`, `css/`, `js/` (ES-Module), `fonts/`, `img/`. Hash-Routing (`#/`, `#/lobby/CODE`, `#/spiel/CODE`).
- Supabase-JS lokal vendoren (`vendor/`) statt CDN, wenn möglich.
- Ortssuche im Client: zufällige Koordinate → `StreetViewService.getPanorama({location, radius, source: OUTDOOR})`,
  bis eine Abdeckung gefunden ist; Ort + `pano_id` an `start_game`/`advance_round` übergeben.
- Jede neue Ansicht bekommt Animationen (Einblenden, Pin-Drop, Linie zeichnen, Punkte hochzählen, HP-Balken);
  `prefers-reduced-motion` respektieren.

## Frontend – Stand nach Schritt 1 (so ist es gebaut)

Dateien (alles ohne Build, `python3 -m http.server 8080` im Repo-Ordner genügt zum Ansehen):

- `index.html` – Rahmen: Kopfzeile (Logo, `#header-user` = freier Platz für Login/Profil, Menü), `<main id="main">` mit
  `<div id="view">`, Fußzeile mit „Quellcode“-Link (AGPL §13, Adresse aus `js/config.js`).
- `css/tokens.css` (Schrift, Farben, Abstände, Bewegung) · `base.css` · `layout.css` · `components.css` · `styleguide.css`.
- `js/config.js` – Supabase-URL/Key, **`googleMapsKey` (eingetragen, per Referrer beschränkt)**, `schulplanerUrl`, `repoUrl`.
- `js/supabase.js` – exportiert `sb` (Client aus lokalem `vendor/supabase.js`, PKCE-Flow, damit OAuth mit `?code=` statt
  `#access_token` zurückkommt und das Hash-Routing nicht stört).
- `js/router.js` – Routen `#/`, `#/lobby/CODE`, `#/spiel/CODE`, `#/styleguide`, sonst 404. **Hashes ohne führendes `#/`
  (z. B. `#sp=…`, `#sp_abbruch=1`, `#error=…`) werden ignoriert**; der Login-Code liest sie selbst und entfernt sie per
  `history.replaceState`. Eine Ansicht ist ein Modul mit `export const title`, optional `export const chrome = 'game'`
  (blendet Kopf-/Fußzeile aus) und `export function mount(root, { params })`, das optional eine Aufräum-Funktion
  zurückgibt. Neue Ansicht = Datei in `js/views/` + Eintrag in `ROUTES`.
- `js/ui/` – `dom.js` (das Template-Tag `html` escaped automatisch, `render`, `toEl`, `fmtNum`, `fmtMult`), `icons.js` (`icon('pin')`),
  `toast.js` (`toast.success(...)`), `dialog.js` (`openDialog`, `confirmDialog`), `avatar.js`, `hp.js` (`hpBar`, `setHp`,
  `damage` – HP-Balken mit Geister-Segment, Wackeln, Schadenszahl), `motion.js` (`countUp`, `animateScore`, `replayClass`,
  `prefersReducedMotion`), `menu.js`.
- `img/` – `logo.svg` (Wortmarke in Pfaden), `logo-mark.svg`, `favicon.svg`, `icons.svg` (Sprite, 22 Icons:
  pin, flag, compass, clock, trophy, heart, crown, check, zoom-in, zoom-out, map, user, logout, copy, play, swords, group,
  menu, close, external, info, alert).
- `THIRD_PARTY.md` – Exo 2 (OFL) und supabase-js (MIT) mit Lizenztext. Neue Fremdbibliotheken dort ergänzen.

Komponenten-CSS (alle in `css/components.css`, Demo in `#/styleguide`): `.btn` (`--success`, `--secondary`, `--ghost`,
`--danger`, `--sm/--lg/--icon/--block`, `.is-loading`), `.card`, `.input`/`.select`/`.switch`/`.segmented`/`.range`/
`.code-input`, `.dialog`, `.toast`, `.avatar`, `.progress` (`--countdown`), `.round-bar`, `.hud-stat`/`.timer`,
`.score-bar`, `.hp-bar` (+ `.duel-hud`), `.badge`, `.mult-badge[data-level=1–4]`, `.spinner`, `.pin-loader`.
Alle Animationen respektieren `prefers-reduced-motion` (Countdown-Leisten laufen weiter, Spinner pulsieren statt zu drehen).
Beim Testen mit Playwright: Server auf `127.0.0.1:8080`, keine Konsolenfehler, Mobil-Layout 360–390 px ohne seitliches Scrollen.

## Frontend – Stand nach Schritt 2 (Login, Startseite, Profil)

- `js/auth.js` – **zentraler Auth-Zustand**: `getAuth()` → `{ status: 'loading'|'out'|'in', user, profile, notice }`,
  `authReady()`, `isSignedIn()`, `signInWithTwitch()`, `signInWithSchulplaner()`, `signOut()`, `refreshProfile()`, `retryProfile()`.
  Das Dokument feuert `geoquest:auth`, **nur wenn sich ändert, wer angemeldet ist** (kein Event bei Token-Erneuerung).
  `initAuth()` läuft in `main.js` **vor** dem Router: liest und entfernt synchron `#sp=…&state=…`, `#sp_abbruch=1`, `?error=…`
  (`history.replaceState`), wartet auf die PKCE-Sitzung (`getSession`), ruft `ensure_profile` auf. Twitch-Konto nicht auf der
  Allowlist (Fehlercode `42501`) → `signOut()` + `notice.kind = 'denied'` („Dein Twitch-Konto ist noch nicht freigeschaltet …“).
  Netzfehler → `notice.retry` (Login-Seite zeigt „Erneut versuchen“). `redirectTo` / `zurueck` = `origin + pathname` (ohne Hash/Query).
  Die gewünschte Route (`#/lobby/CODE` einer Einladung) wird vor dem Weg zu Twitch/Schulplaner in `sessionStorage`
  (`geoquest:next`) gemerkt und nach dem Login wiederhergestellt. Schulplaner-Nonce: `sessionStorage['geoquest:sp-state']`.
- `js/api.js` – `rpc(name, args)` wirft `ApiError` mit deutscher Meldung (Datenbank-Regeln sind schon deutsch: Code `P0001`/`28000`/`42501`;
  Netzfehler und Technisches werden ersetzt). **Alle weiteren RPC-Aufrufe darüber machen** (`create_game`, `join_game`, …).
- **Router** (`js/router.js`): Routen haben `auth: true` (geschützt) bzw. `guestOnly`. Geschützt + abgemeldet ⇒ Login-Ansicht unter
  derselben Adresse; nach dem Login wird dieselbe Route neu gezeigt (Router lauscht auf `geoquest:auth`). Neue Routen: `#/anmelden`
  (Login), `#/profil`. Spiel-/Lobby-Routen sind geschützt. `#/styleguide` bleibt öffentlich. Router wartet beim Start auf `authReady()`.
- `js/views/login.js` (zwei große Knöpfe, Hinweiskasten `.notice`), `home.js` (Begrüßung, drei Modus-Karten → Dialog mit Rundenzahl,
  Zeitlimit-Regler 0–600 s [0 = keins], Schalter Bewegen/Zoomen/Drehen; „Raum beitreten“ mit `.code-input`), `profile.js`
  (Avatar, Name **nur Anzeige**, Statistik aus `profiles`-Spalten mit Hochzählen, Abmelden).
  Einstellungen pro Modus werden in `localStorage` (`geoquest:settings:<modus>`) gemerkt. Duell sendet kein `rounds`.
- **Anzeigename ändern geht (noch) nicht**: Das Schema hat keine Schreib-Policy/RPC für `profiles`. Wer das will: neue Migration mit
  RPC `update_profile(p_display_name)` (+ Datei in `supabase/migrations/` **und** MCP `apply_migration`). Schulplaner-Namen werden bei jedem Login überschrieben.
- `js/ui/header-user.js` – Kopfzeile (`#header-user`: Button „Anmelden“ bzw. Avatar + Name → `#/profil`) und Menüpunkte mit `data-auth="in|out"`
  (Profil, Abmelden, Anmelden). `js/ui/dialog.js`: `openDialog(...)` gibt jetzt ein Promise mit `.el` und `.close(value)` zurück;
  `actions: []` blendet die Knopfleiste aus (für Formulare mit eigenen Knöpfen).
- Login-Knöpfe: Twitch lila (`.btn--twitch`, Glyphe `icon('twitch')`), Schulplaner weiß (`.btn--white`, Logo `img/schulplaner.svg` aus dem Schulplaner-Repo). Herkunft in `THIRD_PARTY.md`.
- `css/pages.css` – `.header-user`, `.notice` (`--info`), `.login`, `.welcome`, `.mode-card`, `.join`, `.profile-head`, `.stats`/`.stat`.
- Getestet mit Playwright (Supabase und Schulplaner gemockt): Twitch-Rückweg, Ablehnung, Netzfehler, Schulplaner (Erfolg, Abbruch,
  falscher/fehlender `state`, Funktion lehnt ab), Spiel erstellen (Party/Duell/Solo), Beitreten (Fehler/Erfolg), Profil, Abmelden;
  Desktop, 360/390 px ohne seitliches Scrollen, `prefers-reduced-motion`, keine Konsolenfehler. **Noch nicht** gegen das echte
  Supabase/Twitch/Schulplaner getestet (braucht Noahs Zugangsdaten, siehe „Was Noah noch selbst tun muss“).

## Frontend – Stand nach Schritt 3 (Spielansicht, Ergebnis, Solo)

Neue Dateien (alle ohne Build, Kopfzeile + AGPL-Hinweis vorhanden):

- `js/maps.js` – `loadMaps()` lädt die Google-Maps-JS-API **dynamisch** (`loading=async`, `callback`, Sprache `de`; ohne Key
  → `MapsError` mit `kind: 'no-key'`; Key abgelehnt → Dokument-Ereignis `geoquest:maps-auth-failure` über `window.gm_authFailure`).
  `htmlMarker()` = eigene `OverlayView`-Marker aus HTML (CSS-Animation, **kein mapId nötig**), `distanceM`, `fmtDistance`.
- `js/location.js` – `findLocation()` → `{lat, lng, pano}`: zufällige Koordinate aus gewichteten Land-Gebieten →
  `StreetViewService.getPanorama({radius: 50 km, source: OUTDOOR, preference: NEAREST})`, je 3 Versuche parallel, max. 36.
- `js/clock.js` – `syncClock()` (rpc `server_time`, Offset = Server − Mitte von Hin-/Rückweg), `serverNow()`, `msUntil(iso)`.
- `js/game-state.js` – `fetchGame(code)` (→ `null`, wenn es den Raum nicht gibt/man nicht dabei ist; sonst `{game, players[+name,avatar], rounds, guesses}`),
  `subscribeGame(gameId, onChange, onStatus)` (Realtime auf `games`/`game_players`/`rounds`/`guesses`, **bei jedem Ereignis neu laden**),
  Helfer `currentRound`, `guessOf`, `pointsByRound`, `totalRounds`. Lesen läuft direkt über `sb.from(...)`, **Schreiben nur über `rpc()`**.
- `js/game/panorama.js` – Street View einer Runde. **Beschränkungen nur im Client:** `moving=false` → `linksControl/clickToGo` aus + `pano_changed` setzt zurück;
  `rotating=false` → `pov_changed` setzt zurück; `zooming=false` → kein Scrollrad/Doppelklick + `zoom_changed` setzt zurück; alle drei aus → unsichtbare Sperrschicht `.pano-lock`.
  Immer aus: Adresse, Straßennamen, Aufnahmedatum, Google-Steuerelemente (eigenes HUD). Fällt auf die Koordinate zurück, wenn die `pano_id` nicht mehr abrufbar ist.
- `js/game/guess-map.js` (Rate-Karte, Pin per Klick, verschiebbar, `lock()`), `js/game/result-map.js` (Pin-Drop, Linie zeichnet sich, echter Ort zuletzt;
  `done`-Promise), `js/game/hud.js` (`hudMarkup`, `roundBar`, `fmtClock`), `js/game/final.js` (Endabrechnung, `ranking()`).
- `js/views/game.js` – die ganze Ansicht (`chrome = 'game'`) als Klasse `GameView`. Ansichten (Schlüssel `this.key`): `round:<id>` (Tipp fehlt **und** „Warten auf Mitspieler“),
  `result:<id>`, `final`; Lobby-Status → Weiterleitung auf `#/lobby/CODE`; unbekannter Raum → Meldung mit „Raum beitreten“ (`join_game`).
  Ein beendetes Spiel zeigt direkt die Endabrechnung; während einer Sitzung kommt nach der letzten Runde erst das Ergebnis, dann „Endabrechnung“.
- `js/views/lobby.js` – lädt den Raum; **Solo:** Zusammenfassung + „Starten“ (Ortssuche → `rpc('start_game', {p_game_id, p_lat, p_lng, p_pano})` → `#/spiel/CODE`);
  Party/Duell sind weiter Platzhalter (Frontend 4/5). Fehlt der Maps-Key, ist „Starten“ gesperrt und ein Hinweis erklärt warum.
- `css/game.css` (in `index.html` eingebunden), neue Icons im Sprite: `compass-dial` (Nadel dreht sich), `return`, `expand`, `shrink`.

Verhalten / Entscheidungen:

- **Timer:** nach `rounds.ends_at` und Serveruhr. Bei 0: Pin sperren, Toast „Zu spät“, `finish_round(p_round_id, p_force: false)` bis `true` (max. 15×, 0,8 s Abstand), dann neu laden.
  **Gesetzter, nicht bestätigter Pin wird automatisch abgegeben (Stand jetzt, wie bei GeoGuessr)** – Schalter `AUTO_SUBMIT_PIN_ON_TIMEOUT` oben in `views/game.js`, falls der gesetzte Pin automatisch abgegeben werden soll
  (der Server nimmt Tipps noch 3 s nach Ablauf an).
- **Ergebnis:** Distanz und Punkte kommen vom Server (`guesses.distance_m/score`). Ablauf: Tipp fällt → Linie wächst → Flagge fällt (mit Welle) → Punkte-Balken (`animateScore`) → Gesamt zählt hoch.
  Party: Liste aller Tipps der Runde (erst nach Auflösung lesbar). „Nächste Runde“ nur für den Host (Duell: jeder, erst 4 s nach Auflösung); der nächste Ort wird **schon beim Anzeigen des Ergebnisses vorab gesucht**.
  Alle anderen sehen „Der Host startet gleich die nächste Runde …“ (Realtime/Polling holt die neue Runde).
- **Layout:** Desktop: Rate-Karte unten rechts (300 px, wächst bei Hover auf ~580 px, Knopf „größer“ → 820 px), unten bleibt Platz für Googles Quellenangaben; Ergebnis-Karte schwebt unten Mitte.
  Handy: siehe „Stand nach Schritt 6“ (Bottom-Sheet im Hochformat, Seiten-Sheet im Querformat).
  Google-Logo/Quellenangaben werden nirgends überdeckt oder ausgeblendet (Standard-Anzeige der API).
- **Realtime:** Kanal pro Spiel; steht er nicht (`onStatus(false)`), fragt die Ansicht alle 5 s selbst nach.
- **Hinweis:** Duell siehe „Stand nach Schritt 5“. Tastaturbedienung der Rate-Karte: siehe „Stand nach Schritt 6“.
- **Getestet** mit Playwright (Supabase-Mock mit nachgebauter Server-Logik + Google-Maps-Mock, die Testskripte liegen nicht im Repo): Solo-Komplettspiel (Lobby → 3 Runden → Endabrechnung, Punkte = Datenbank),
  Zeitablauf ohne Tipp (0 Punkte) bei 3 s Serverversatz, alle Einschränkungskombinationen (Zurücksetzen von Blick/Position/Zoom), Kompass/Zurück zum Start, Party (Warten → Auflösung per Realtime → Liste → nächste Runde, Nicht-Host),
  Fehler beim Tippen (Toast, Knopf frei), unbekannter Raum, beendetes Spiel, kein Key (Spiel + Lobby), abgelehnter Key; Desktop 1280×800, Mobil 360/375/390 px (kein seitliches Scrollen),
  `prefers-reduced-motion`, keine Konsolenfehler. **Noch nicht** gegen die echte Google-Maps-API und das echte Supabase getestet (braucht Noahs Key, siehe „Was Noah noch selbst tun muss“, Punkt 4).

## Frontend – Stand nach Schritt 4 (Lobby, Party, Rangliste)

- `js/views/lobby.js` (Klasse `LobbyView`): Wer `#/lobby/CODE` öffnet und nicht im Raum ist, tritt per `join_game` bei (Fehler wie „Der Raum ist voll.“ als Meldungs-Karte).
  Raum-Code groß (`.code-display`), „Code kopieren“ / „Einladungslink kopieren“ (`js/ui/clipboard.js`, Link = `origin + pathname + #/lobby/CODE`), Spielerliste live
  (`subscribeGame` + zur Sicherheit alle 6 s Abfrage; Toasts bei Beitritt/Verlassen/Host-Wechsel), Einstellungen sichtbar, Host: „Ändern“ (Dialog → `update_settings`),
  „Starten“ (Ortssuche `findLocation()` → `start_game`; Duell erst bei genau 2 Spielern, Party ab 1), andere: „Warten auf {Host} …“, „Raum verlassen“ (`leave_game`).
  Solo: keine Spielerliste/Kopier-Knöpfe. Status `playing`/`finished` → Weiterleitung auf `#/spiel/CODE`.
- `js/settings-form.js` – gemeinsame Einstellungsfelder (`settingsFields`, `bindSettingsFields`, `readSettings`, `normalizeSettings`, `fmtTimeLimit`, `MODE_NAME`); `home.js` und Lobby benutzen sie.
- `js/game-state.js`: `subscribeGame` lauscht zusätzlich **ungefiltert auf DELETE von `game_players`** (gefilterte DELETE-Ereignisse liefert Supabase nicht) und prüft `old.game_id` selbst.
- Spielansicht (Party): `js/game/players-strip.js` – Spielerleiste unter der Kopfzeile mit Avataren und Haken (`guessed_round >= round_no`), Label „x von y haben geraten“ bzw. „Warten auf n Spieler …“;
  der Host sieht nach eigenem Tipp „Runde beenden“ (`finish_round` mit `p_force: true`, nach Bestätigung) – nötig, wenn jemand weg ist und es kein Zeitlimit gibt.
  Ergebnis: **Rangliste nach der Runde** (Platz, ▲/▼ gegenüber der Vorrunde, Distanz, +Punkte, Gesamt zählt hoch). Host-Wechsel mitten im Spiel: Toast, „{Name} startet gleich die nächste Runde …“,
  neuer Host sucht den nächsten Ort vorab.
- `js/game/final.js`: Endabrechnung mit **Podium** (Platz 1–3, Stufen wachsen), „Weitere Plätze“, **Punkte-Verlauf** (SVG-Liniendiagramm, beste 6 + du, feste Farbpalette, auf dem Handy schmalere Fassung)
  und **Tabelle „Punkte je Runde“** (seitlich scrollbar, Name sticky). Solo bleibt wie vorher (Balken + Rundenleiste).
- **Neue Migration** `20261206000003_party_host_handover.sql` (**per MCP auf das Projekt angewendet**): `leave_game` in einem laufenden **Party**-Spiel gibt die Host-Rolle an den nächsten Mitspieler (nach `joined_at`);
  der Gehende bleibt in `game_players` (Stand bleibt, kommt über die Adresse zurück). Der Client ruft `leave_game` beim Verlassen nur auf, wenn Party-Host (oder Duell).
  Bekannte Grenze: Wer wegbleibt, blockiert die Runde bis zum Zeitlimit bzw. bis der Host „Runde beenden“ drückt.
- Kleinigkeiten: Icon `link` im Sprite; das „!“ im Icon `alert` nimmt die Farbe aus `--alert-mark` (im `.notice__icon` rot); Bugfix Rate-Karte auf schmalen Fenstern mit Maus (Hover-Größen überschrieben das Bottom-Sheet).
- Getestet mit Playwright (Supabase-Mock mit nachgebauter Server-Logik, Google-Maps-Mock; Skripte nicht im Repo): Lobby mit 3 Spielern (Beitritt per Link, Kopieren, Einstellungen ändern + Fehler-Toast, Verlassen, Host-Wechsel,
  Duell voll/1 Spieler, Solo), kompletter Party-Ablauf mit 3 Runden (Haken, „Runde beenden“, Rangliste mit Pfeilen, Host verlässt Spiel, Zeitlimit, Podium/Diagramm/Tabelle), ohne Echtzeit (Abfrage),
  Desktop 1280×800, Mobil 360/375 px ohne seitliches Scrollen, `prefers-reduced-motion`, keine Konsolenfehler. **Noch nicht** gegen echtes Supabase/Google getestet.

### Nachtrag zu Schritt 4: Solo sofort, Duell-Lebenspunkte

- **Solo hat keine Lobby mehr:** Dialog-Knopf „Los geht’s“ → `create_game` → `#/lobby/CODE` zeigt nur „Dein Ort wird gesucht …“, sucht den Ort, ruft `start_game` und leitet auf `#/spiel/CODE`.
  Klappt die Ortssuche nicht (oder fehlt der Maps-Key), erscheint die normale Lobby mit „Starten“. Solo hat serverseitig max. 1 Spieler (`join_game` lehnt andere ab).
- **Duell-Lebenspunkte einstellbar:** Regler „Lebenspunkte“ (1.000–20.000, Schritt 500) in `js/settings-form.js` (Erstellen-Dialog und Lobby-„Ändern“), Anzeige in der Lobby; `settings.start_hp`.
  **Migration** `20261206000004_duel_start_hp.sql` (per MCP angewendet, getestet): `_clean_settings` übernimmt `start_hp` im Duell (auf 100 gerundet, begrenzt), `start_game` setzt `game_players.hp` beider Spieler auf `start_hp`.
  Die Duell-Ansicht (`js/game/duel.js`, `startHp()`) zeichnet die HP-Balken mit `settings.start_hp` als Maximum; die Revanche übernimmt die Lebenspunkte.



## Frontend – Stand nach Schritt 5 (Duell)

- **`js/game/duel.js`** (neu) – alles Duell-Spezifische, nur aus dem Spielstand abgeleitet (gerechnet wird auf dem Server in `_finish_round`):
  `duelSides` (ich links, Gegner rechts), `startHp`, `multLevel` (×1→1, ×1,5→2, ×2→3, ab ×2,5→4 für `.mult-badge[data-level]`), `hpBefore(st, uid, roundNo)`,
  `hpHistory` (Start, nach jeder Runde; Aufgeben hängt einen 0-Punkt an), `surrenderedId` (HP 0, ohne dass der Rundenschaden reicht = aufgegeben),
  `roundDamage` + `damageFormula` („4.200 − 1.800 = 2.400 × 1,5 = 3.600 HP“, Wert = `guesses.damage`), `duelHudMarkup`/`updateDuelHud` (HP-Kopf `.duel-top`
  mit zwei `hpBar`, Haken „hat getippt“, Countdown `.duel-countdown` mit `.progress--countdown`, per JS nach Serveruhr gefüllt: `rounds.ends_at`, Dauer `settings.guess_countdown_s`),
  `duelResultMarkup` (Überschrift „Treffer! Du verlierst …“ / „Du triffst …“ / „Unentschieden – kein Schaden“ / „K.o.!“, zwei Zeilen mit Distanz/Punkten/−HP, Rechenweg),
  `playHit` (Treffer: `damage()` aus `hp.js` = Geister-Segment + Schadenszahl + Wackeln, Avatar zuckt, roter Rand-Blitz `.duel-flash` + kurzes Vibrieren nur beim Getroffenen),
  `duelFinalMarkup`/`animateDuelFinal` (Sieg/Niederlage nach `games.winner_id`, Grund „K.o. in Runde n“ / „… hat aufgegeben“, letzter Treffer auf den Verlierer, Kacheln,
  HP-Verlauf als Liniendiagramm, Runden-Tabelle mit Multiplikator/Punkten/HP-Verlust, Knöpfe „Revanche“ und „Zur Startseite“).
- `js/game/final.js`: Liniendiagramm als `lineChart(series, { meId, max, label, desc, colors })` herausgezogen (Party-Punkteverlauf und Duell-HP-Verlauf nutzen es).
- `js/views/game.js` (Duell-Zweige, `get duel()`): Runde zeigt den HP-Kopf **statt** der Party-Spielerleiste; Knopf „Warten auf {Gegner} …“; Multiplikator poppt beim Rundenstart.
  Läuft der 15-s-Countdown ab, greift wie bisher `timeUp` → `finish_round`. Ergebnis: HP-Balken starten beim Stand **vor** der Runde, nach Karte + Punkte-Balken kommt der Treffer.
  **Weiter ohne Knopf:** beide zählen bis `finished_at + DUEL_AUTO_NEXT_MS` (8 s, Serveruhr; mindestens `DUEL_NEXT_DELAY_MS` = 4 s des Servers) „Nächste Runde in 3 …“ und rufen
  dann `advance_round` (idempotent über `p_from_round`, bis zu 5 Versuche, danach Knopf als Rückfall); der Ort wird schon beim Ergebnis vorab gesucht. Ist das Duell entschieden,
  bleibt der K.o. `DUEL_AUTO_FINAL_MS` (3,5 s) stehen, dann Endbildschirm (Knopf „Zum Endbildschirm“ geht sofort). Endet ein Spiel mitten in der Runde (Aufgeben), geht die Ansicht
  direkt zum Endbildschirm; der Gegner bekommt einen Toast. Wer aufgibt (`bindExit` → `leave_game`), sieht danach selbst den Endbildschirm (Niederlage) statt der Startseite.
  **Revanche:** `create_game('duel', {time_limit_s, moving, zooming, rotating})` wie im alten Spiel → Einladungslink (`inviteLink` aus `lobby.js`) in die Zwischenablage → Lobby.
  Der Gegner wird **nicht** automatisch benachrichtigt (dafür bräuchte es eine Migration, z. B. Spalte `games.rematch_code`); er bekommt den Link vom Host.
- `js/game/result-map.js`: neue Option `padTop` (Duell: Pins nicht unter den HP-Kopf legen).
- CSS (`css/game.css`, Abschnitt „Duell“): `.duel-top` (Desktop ab 1100 px oben mittig zwischen HUD-Seiten, darunter unter dem HUD, Handy volle Breite; Kompass rückt im Duell nach unten),
  `.duel-side`, `.duel-countdown`, `.duel-flash`, `.duel-rows`/`.duel-row`, `.duel-calc`, `.duel-next`, `.duel-top--static` (Endbildschirm), `.duel-stats`, `.duel-table`.
  Bei `prefers-reduced-motion` laufen Countdowns weiter, Wackeln/Blitz/Vibrieren entfallen.
- Lobby-Duell geprüft (keine Änderung nötig): „Warten auf Gegner“ bei 1 Spieler, Starten erst bei genau 2, dritter Spieler „Der Raum ist voll.“
- Getestet mit Playwright (Supabase-Mock mit nachgebauter Server-Logik inkl. `_finish_round`/`_finish_game` fürs Duell, Google-Maps-Mock, zwei Spieler in getrennten Browser-Kontexten;
  Skripte nicht im Repo): Lobby → Start → Countdown nach erstem Tipp bei beiden → Treffer mit Rechenweg (= Datenbankwerte) → automatisch nächste Runde (genau eine) →
  Unentschieden → ×1,5 ab Runde 3 → K.o. → Sieg/Niederlage → Revanche (gleiche Einstellungen, Link kopiert); Zeitablauf ohne Tipp (0 Punkte, „kein Tipp“) mit 2,5 s Uhrversatz,
  Neuladen mitten im Ergebnis, Aufgeben (beide Seiten, Toast, `winner_id`), Fehler-Toasts (Tipp, Revanche); Desktop 1280×800, Mobil 360/375 px ohne seitliches Scrollen,
  `prefers-reduced-motion`, keine Konsolenfehler. **Noch nicht** gegen echtes Supabase/Google getestet.


## Deployment (GitHub Pages)

- Workflow **`.github/workflows/pages.yml`**: bei Push auf **`main`** (und von Hand: Actions → Pages → Run workflow) werden
  `index.html`, `404.html`, `manifest.webmanifest`, `css/`, `js/`, `fonts/`, `img/`, `vendor/`, `LICENSE`, `NOTICE.md`,
  `THIRD_PARTY.md` nach `_site/` kopiert, `.nojekyll` angelegt und per `actions/upload-pages-artifact@v3` +
  `actions/deploy-pages@v4` veröffentlicht. **Kein Build.** Nicht veröffentlicht: `supabase/`, `.github/`, `CLAUDE.md`,
  `README.md` und alles, was nicht in der Liste steht (zusätzlich löscht ein Sicherheitsnetz `*.sql`/`*.ts`).
  Neue Dateien im Wurzelordner, die online gebraucht werden, **in die `cp`-Zeile des Workflows aufnehmen**.
- Geprüft mit actionlint (inkl. shellcheck) und yamllint; der Kopierschritt wurde lokal nachgestellt.
- **Hash-Routing** braucht keine 404-Tricks. `404.html` fängt nur echte Pfade ab (z. B. `…/Geoquest/lobby/ABC123` →
  `…/Geoquest/#/lobby/ABC123`, sonst Startseite); alles darin ist eingebettet, weil GitHub sie unter der falschen Adresse ausliefert.
- **Stand 31.12.:** `main` gibt es, darf aber nicht auf Pages veröffentlichen (Schutzregel der Umgebung). Veröffentlichen: auf `main` **und** `claude/laughing-gates-hfuile` (Standard-Branch) pushen,
  dann den Workflow von Hand für `claude/laughing-gates-hfuile` starten.
- **Branch (ursprünglicher Plan):** Standard-Branch ist `claude/laughing-gates-hfuile`. Noah legt `main` an (GitHub →
  Branches → New branch, Quelle `claude/laughing-gates-hfuile`) und setzt ihn als Default. Die Umgebung `github-pages` lässt
  standardmäßig nur den Default-Branch deployen; sonst unter Settings → Environments → github-pages → Deployment branches `main` erlauben.
  Danach: Arbeits-Branch nach `main` mergen = veröffentlichen.
- **Repo-Einstellung:** Settings → Pages → Source: „GitHub Actions“. Privates Repo: braucht bezahlten Plan, sonst öffentlich machen.

## Frontend – Stand nach Schritt 6 (Deployment, README, Mobil-Layout, Feinschliff)

- **README.md** (Deutsch): Spielidee, Screenshot-Platzhalter, Modi/Regeln (Punkte-Formel, Duell-HP/Multiplikator), Bedienung,
  Technik, lokal starten, Einrichtung (Migrationen, Edge Function, Twitch, URLs, Allowlist, Schulplaner, Google-Key, Pages),
  Lizenz/Name+Logo nicht mitlizenziert/kein Bezug zu GeoGuessr, Drittlizenzen.
- **Meta/Manifest:** `index.html` hat description, theme-color, color-scheme, Open Graph + Twitter-Card (Bild `img/og-image.png`
  1200×630, nur eigenes Logo, absolute Pages-Adresse), `manifest.webmanifest` (start_url/scope `./`, standalone), Icons
  `img/icon-192.png`, `img/icon-512.png` (auch maskable), `img/apple-touch-icon.png` – alle aus `img/favicon.svg` gerendert.
- **Mobil-Layout** (`css/game.css`): Medienabfragen `SHEET_MQ = (max-width: 720px)` (Hochformat) und
  `SIDE_MQ = (orientation: landscape) and (max-height: 520px)` (Handy quer; steht in CSS **und** oben in `views/game.js`).
  - Hochformat: Rate-Karte als Bottom-Sheet (`--sheet: min(62dvh, 480px)`); die Knöpfe „Karte/Zuklappen“ + „Raten“ bleiben unten
    (offen: volle Breite im Sheet-Fuß), die Karte endet darüber; das Street-View-Bild endet über dem offenen Sheet
    (`.game--play:has(.guess-map[data-open="true"]) .game__pano`), damit kein Google-Logo verdeckt ist.
  - Querformat: Rate-Karte als Seiten-Sheet rechts unter dem HUD (`--side: min(56vw, 540px)`), Knöpfe im Sheet-Fuß; Ergebnis als Spalte links
    (`--result-w`), Karte rechts daneben; Duell-Kopf oben mittig (Runde) bzw. über der Karte (Ergebnis); HUD-Mitte wird mit
    `visibility: hidden` (nicht `display: none`, sonst rutscht die rechte HUD-Seite in die Mitte) ausgeblendet.
  - Ergebnis-Karte: Googles Zoom-Knöpfe unten rechts (`RIGHT_BOTTOM`), oben rechts liegt „Spiel verlassen“.
  - Desktop-Rate-Karte unten fast eckig (`--r-sm`), damit Googles Quellenangaben in der Ecke nicht abgeschnitten werden.
  - iOS-Safe-Areas: Kopfzeile (Höhe + `padding-top`), Seitenränder (`--gutter-l/-r` in `.app`), Fußzeile, Toasts, Spiel-HUD, Sheets.
    `100dvh` für Body/App/Sheets. Touch-Ziele ≥ 44 px unter `@media (pointer: coarse)` (`.btn--sm`, Schalter, Segmente, Kopfzeilen-Avatar,
    `.logo`). Code-Eingabe: `enterkeyhint="go"`, `maxlength`, bei Tastatur-Öffnung wird das Formular sichtbar gescrollt.
  - Toasts in der Spielansicht unten (über den Knöpfen) statt oben; beim Spielstart werden Info-Toasts der Lobby geschlossen (`toast.clearInfo()`).
- **Barrierefreiheit:** Rate-Karte per Tastatur (`js/game/guess-map.js`): fokussierbar (`role="application"` + Anleitung im
  `aria-label`; bringt Google ein eigenes fokussierbares Element mit, wird unseres `tabindex=-1`), Pfeiltasten (Umschalt = weiter),
  `+`/`−`, Enter/Leertaste setzt den Pin in die Mitte (gelbes Fadenkreuz `.guess-map__cross`, nur bei Tastaturbedienung),
  Live-Region `#gm-live` („Pin gesetzt …“), Escape klappt Sheet/große Karte zu. Fokus: Ergebnis-Überschrift bekommt den Fokus,
  Tastaturnutzer landen in jeder neuen Runde auf der Karte, Endabrechnung fokussiert die Überschrift. `confirmDialog({ danger: true })`
  fokussiert „Abbrechen“ (Aktion `autofocus`). `--text-dim` auf `#a0a0d4` (≥ 4,5:1 auch auf `--bg-card-hi`).
- **Einheitlich:** `js/ui/status.js` – `loaderHtml(text)` und `messageCard({ icon, title, text, retry, home, actions })` für Router,
  Lobby und Spielansicht (vorher drei Varianten). Begriffe: „Tipp“/„getippt“ (nicht „geraten“), „Runde“, „Host“ (nicht „Gastgeber“).
- **Bugfix:** Nach dem Tipp bzw. Zeitablauf klappt das Sheet zu **und** der Knopf heißt wieder „Karte“ (`this.setGuessOpen`).
  `redirectTo`/`zurueck` und Einladungslink ohne `index.html`.
- **Getestet** mit Playwright (Supabase-Mock mit nachgebauter Server-Logik, Google-Maps-Mock mit „Google“-Logo/Quellenangaben, die
  automatisch auf Verdeckung geprüft werden; Skripte nicht im Repo): alle Seiten (Login, Startseite, Dialog, Lobby, Profil, Styleguide, 404)
  und ein Solo-Spiel in 1280×800, 360×740, 430×932, 740×360, 932×430 und 375×667 mit `prefers-reduced-motion`; Party mit 3 Spielern
  (Hochformat/Querformat/Desktop gleichzeitig) bis zum Podium; Duell Querformat gegen 360 px inkl. Countdown, Treffer, Aufgeben, Endbildschirm;
  Tastatur (Tab-Reihenfolge, Pin per Enter, Fokus), Escape im Sheet; GitHub-Pages-Nachbau unter `/Geoquest/` (Unterpfad, 404-Weiterleitung,
  Manifest/Icons/og:image erreichbar, `supabase/`/`CLAUDE.md` nicht ausgeliefert). Kein seitliches Scrollen, Touch-Ziele ≥ 44 px, keine
  Konsolenfehler/-warnungen. **Noch nicht** gegen echtes Supabase/Google/Twitch/Schulplaner getestet (braucht Noahs Einstellungen oben).


## Teams (fertig und im Browser getestet)

Vorbild GeoGuessr „Team Duels“ (Quellen: Wikipedia „GeoGuessr“, Greasy-Fork-Skript „Team Duels advanced options“):
jeder tippt selbst, gewertet wird pro Team. Party-Teams gibt es bei GeoGuessr offiziell nicht – die Wertung ist eigene Entscheidung.

**Regeln (so implementiert):**
- `settings.teams`: Party `0 | 2 | 3 | 4`, Duell `0 | 2` (Team-Duell), Solo immer 0. `settings.team_scoring` (nur Party): `'best'` (bester Tipp des Teams zählt) oder `'avg'` (gerundeter Durchschnitt).
- **Team-Duell:** 2 Teams, bis 8 Spieler, gemeinsame HP (alle Mitglieder tragen denselben `hp`-Wert). Teamwert je Runde = bester Tipp; das schlechtere Team verliert
  `(bester Teamwert − eigener Teamwert) × Multiplikator`; `guesses.damage` steht bei **jedem** Mitglied auf dem Team-Schaden. Erster Tipp irgendwem → 15-s-Countdown für alle.
  Verlassen im laufenden Team-Duell: `left_at` wird gesetzt, das Team spielt weiter; geht der Letzte eines Teams, gibt das Team auf. Wer gegangen ist, kann nicht mehr tippen und blockiert keine Runde.
- **Party mit Teams:** feste Rundenzahl; Team-Gesamt = Summe der Rundenwerte (best/avg). `games.winner_team` = Siegerteam, `winner_id` bleibt bester Einzelspieler.
- Neue Spieler teilt der Server ins kleinste Team ein (`_assign_teams`, auch bei `create_game`/`join_game`/`update_settings`/`start_game`).
- Start: Team-Duell braucht 2 besetzte Teams, Party mit Teams mindestens 2 besetzte Teams; Duell ohne Teams weiterhin genau 2 Spieler.

**Datenbank (angewendet per MCP, lokal mit Postgres 16 getestet):**
- `20261206000005_teams.sql` (MCP-Name `geoquest_teams`): Spalten `game_players.team` (1–4), `game_players.left_at`, `games.winner_team`; `_clean_settings`, `_smallest_team`,
  `_assign_teams` (beide nicht aufrufbar für Clients), `create_game`, `join_game` (Team-Duell max. 8), `update_settings` (Fehler, wenn Duell mit >2 Spielern auf 1-gegen-1 gestellt wird),
  **neue RPC `set_team(p_game_id, p_user_id, p_team)`** (nur Lobby; `p_user_id = null` = ich selbst, andere verschieben darf nur der Host), `leave_game`, `start_game`, `_finish_round`, `_finish_game`.
- `20261206000006_team_left_players.sql` (MCP `geoquest_team_left_players`): `submit_guess`/`finish_round` zählen nur Spieler mit `left_at is null`; Gegangene bekommen „Du hast das Spiel verlassen.“

**Oberfläche (geschrieben, Syntax geprüft, noch nicht im Browser getestet):**
- `js/teams.js` – `TEAMS` (Blau/Rot/Grün/Gelb mit Farben), `teamInfo`, `teamCount`, `hasTeams`, `teamsOf`, `teamRoundValue`, `teamStandings` (rechnet wie `_finish_game`), `teamStyle` (`--team`), `isActive`.
- `js/settings-form.js` – Party „Teams“ (Aus/2/3/4) + „Teamwertung“ (Bester Tipp/Durchschnitt, nur sichtbar bei Teams), Duell „Spielart“ (1 gegen 1 / Team-Duell); `.segmented--fit` in `components.css`.
- `js/views/lobby.js` – Spieler nach Team gruppiert (`.lobby-team`, CSS in `pages.css`), „Beitreten“ je Team (`set_team` mit `p_user_id: null`), Host verschiebt per `<select>` neben dem Namen;
  `startBlocker()` spiegelt die Startprüfungen; max. Spieler Team-Duell 8; Einstellungen zeigen Spielart/Teams/Teamwertung. Liste wird nur bei Änderung neu gezeichnet (`data-sig`).
- `js/game/duel.js` – verallgemeinert auf **Seiten**: `duelSides` liefert `{ key: 'me'|'opp', team, members, lead, name, color, isTeam }` (1-gegen-1 = Seite mit einem Mitglied, `name` = Spielername);
  `sideBest`, `surrenderedSide` (ersetzt `surrenderedId`), HUD zeigt im Team-Duell Teamname + Mitglieder-Avatare mit eigenem Haken (`.duel-member[data-member]`, Gegangene grau),
  Ergebnis mit Team-Kopfzeile (bester Tipp, Schaden) und Mitgliedszeilen (Krone = zählt fürs Team), Endbildschirm nach `winner_team`, HP-Verlauf je Team in Teamfarben.
- `js/game/teams-ui.js` – Party: Team-Rangliste im Rundenergebnis (`teamResultMarkup`), Teamwertung + Titel in der Endabrechnung (`teamFinalMarkup`, `teamFinalTitle`), danach „Beste Einzelspieler“ (Podium).
- `js/game/players-strip.js` – Party-Leiste nach Team sortiert, Ring in Teamfarbe. `js/views/game.js` – Wartetext im Team-Duell „Warten auf die anderen …“,
  Verlassen: Team spielt ohne dich weiter (bzw. Letzter = Team gibt auf), Aufgabe-Toast mit Teamname, Revanche übernimmt `teams: 2`. CSS-Block „Teams“ am Ende von `css/game.css`.

**Getestet** (Playwright; der „Server“ war ein **echtes Postgres 16** mit allen Migrationen, per kleiner Brücke an einen Supabase-Client-Mock gehängt – so läuft die echte SQL-Logik;
Google Maps gemockt; Spieler in getrennten Browser-Kontexten; Skripte nicht im Repo): Lobby (Einteilung, „Beitreten“, Host verschiebt, Startsperre, Einstellungen Teams an/aus + Wertung, Team-Duell-Dialog),
Team-Duell 2 gegen 2 (HUD mit Haken + Countdown, Rechenweg = Datenbank, Treffer, automatisch nächste Runde, K.o., Sieg/Niederlage nach `winner_team`, Profil-Statistik, Revanche mit `teams: 2`),
Verlassen (Team spielt weiter, Runde ohne Gegangenen, Letzter gibt auf), Party mit 3 Teams (`best` und `avg`: Team-Rangliste, Teamsummen = Datenbank, Titel, Podium),
Regression 1 gegen 1 und Party ohne Teams (keine Team-Texte). Desktop 1280×800, Mobil 360/375 px, Querformat 740×360, `prefers-reduced-motion`: kein seitliches Scrollen, keine Konsolenfehler.
Dabei behoben: Team-Zeile der Rangliste brach auf schmalen Bildschirmen um; „(dein Team)“ schnitt Teamnamen ab (auf Handys nur noch für Screenreader); Querformat-Ergebnis zu schmal (Entfernung ausgeblendet);
Gegangene Teammitglieder wurden mitten in der Runde nicht ausgegraut; Endbildschirm las „überlegt noch“ vor; Auto-Weiter feuerte nach Aufgabe noch einmal.
**Noch nicht** gegen echtes Supabase/Google/Twitch getestet (siehe „Was Noah noch selbst tun muss“). Punkte-Formel unverändert: **`map_size_km` bleibt 14916,862** (Konstante der GeoGuessr-Weltkarte; Noah hat am 06.12. entschieden, nicht milder zu machen – 20000 wäre z. B. 1000 km ≈ 3033 statt 2558 Punkte). Falls doch: `_clean_settings` per neuer Migration ändern (gilt nur für neue Spiele, der Wert steht in `games.settings`).


## Nachtrag: Bewegen / iOS-Bewegungsabfrage

- „Bewegung und Ausrichtung“-Abfrage auf iOS kam von Google Street View (Gerätesensoren). `js/maps.js` ersetzt `DeviceOrientationEvent/DeviceMotionEvent.requestPermission` durch „denied“, `panorama.js` setzt `motionTracking:false`. Auf echtem iOS noch nicht geprüft.
- „Bewegen geht nicht“ ließ sich ohne echten Google-Key nicht nachstellen; `js/location.js` nimmt jetzt nur Panoramen mit Verknüpfungen (`links`) und Google-Copyright. Falls es weiter auftritt: Gerät, Modus und Einstellung „Bewegen“ erfragen.

## Nachtrag: Layout `.mult-chip` (Duell-HP-Kopf)

- Geprüft mit Playwright (Test-Seite rendert `hudMarkup` + `duelHudMarkup`/`duelFinalMarkup` mit Mock-Spielstand; nicht im Repo) in 360×740, 375×667, 740×360 und 1280×800,
  1 gegen 1 (kurze und 20-Zeichen-Namen) und Team-Duell, Runde/Ergebnis/Endbildschirm: kein seitliches Scrollen, keine Konsolenfehler.
- Behoben: Rechts stand das Schild außen neben dem Avatar (`order: -1` mit `row-reverse`) – jetzt spiegelbildlich innen. Auf schmalen Handys/quer blieben vom Namen nur „N…“:
  dort jetzt kompaktes Schild, „(du)“ nur für Screenreader (grüner Ring zeigt „du“), das Runden-Schild in der Mitte entfällt (Runde steht im HUD bzw. über dem Ergebnis).
  Team-Duell: Zeile 1 Teamname + Schild, Zeile 2 Mitglieder (vorher rutschte das Schild je nach Namenslänge in eine andere Zeile); „(dein Team)“ im HP-Kopf nur für Screenreader.
- „Bewegen geht nicht“: laut Noah (06.12.) geht es jetzt – vermutlich durch die Panorama-Auswahl mit `links` in `js/location.js` (Commit 652eb76). Erledigt; falls es wieder auftritt: Gerät, Browser, Modus, Einstellung „Bewegen“ erfragen.


## Nachtrag: Soundeffekte und rote Überlagerung (letzte Sekunden)

- **`js/ui/sound.js`** – alle Töne werden per Web Audio **im Browser erzeugt** (keine Audiodateien → keine Fremdlizenz). `play(name, …)`:
  `pin`, `guess`, `round`, `tick`/`tickHigh`, `alarm` (Duell: Gegner hat getippt), `timeUp`, `reveal` (Flagge fällt), `score(frac 0–1)`,
  `hit(meGetroffen)`, `win`, `lose`, `finish`. Der AudioContext entsteht erst bei der ersten Geste (`pointerdown`/`keydown`, Listener global,
  deshalb wird das Modul in `main.js` importiert); Töne davor werden verworfen – keine Konsolenwarnung.
  **Ton an/aus:** jeder Knopf mit `[data-sound-toggle]` (`soundToggleMarkup(cls)`), Zustand `localStorage['geoquest:sound'] = 'on'|'off'`;
  Icons `sound`/`sound-off` im Sprite. Knopf im HUD neben „Spiel verlassen“; auf ≤ 420 px während der Runde stattdessen links unter Kompass/Start.
- Einbau: `views/game.js` (Rundenstart, Pin, Tipp, Ticken, Zeit um, Ergebnis, Endabrechnung `win`/`finish` über `isMyWin()`), `game/duel.js` (`playHit`), Duell-Ende `win`/`lose`.
- **Rote Überlagerung** `.game__danger` (über dem Bild, unter HUD und Rate-Karte, `pointer-events: none`): an, solange ich **nicht** getippt habe und
  höchstens `DANGER_MS` (10 s) übrig sind – im Duell also sobald der Gegner getippt hat und der 15-s-Countdown unter 10 s fällt, sonst in den letzten
  10 s des Zeitlimits. Stärke über `--danger` (0→1), pulsiert (bei `prefers-reduced-motion` statisch); dazu Ticken je Sekunde (ab 3 s höher). Logik in `GameView.danger()`.
- Getestet (Playwright, Mocks): Duell 360 px gegen Desktop – Töne werden erzeugt, Überlagerung nur beim, der noch nicht getippt hat, verschwindet nach dem Tipp,
  Stumm-Zustand bleibt über Runden erhalten; Rundgang in allen Größen ohne seitliches Scrollen/Konsolenfehler. Auf echten Geräten noch nicht angehört (iOS: Ton erst nach dem ersten Tippen).


## Nachtrag: Ton auf dem Handy, Countdown-Ton neu (07.12.)

- **Rückmeldung Noah:** Auf dem Handy kam gar kein Ton; der Countdown-Ton („Ticken“ in den letzten Sekunden) gefiel nicht.
- **Ton auf Handys (`js/ui/sound.js`)** – Ursachen, soweit ohne echtes Gerät erkennbar, und Gegenmaßnahmen:
  - iOS zählt `pointerdown` nicht als Audio-Geste → Entsperren jetzt zusätzlich bei `touchstart`, `touchend`, `click`, `keydown`; in der ersten Geste wird ein stiller 1-Sample-Puffer abgespielt (iOS-Freischaltung).
  - iOS-Stumm-Schalter schaltet Web Audio sonst ab → `navigator.audioSession.type = 'playback'` (Safari ab 16.4). Bewusst **kein** dauerhaft laufendes stilles `<audio>` (würde eine Medien-Benachrichtigung zeigen).
  - Kontext ist nach App-/Tab-Wechsel oft `suspended`/`interrupted` → `visibilitychange` und jedes `play()` rufen `resume()` auf (der verpasste Ton geht verloren, der nächste klappt).
  - Zu leise: Master `0,45 → 1,0`, dahinter ein `DynamicsCompressor` (kein Übersteuern); Handylautsprecher geben tiefe/leise Töne kaum wieder.
  - Ton-Knopf: nach dem Einschalten Hörprobe erst nach `resume()`.
  - **Auf echtem iOS/Android weiter ungeprüft** – falls es immer noch stumm ist: Gerät/Browser, Stumm-Schalter, Ton-Knopf-Symbol (durchgestrichen?) erfragen.
- **Countdown-Ton neu** (`tick(c, n)`, `tickHigh(c, n)`, `n` = verbleibende Sekunden): heller, runder Piep (Sinus + Oberton) einmal pro Sekunde, wird bis 1 s Rest etwas höher; letzte 3 s
  Doppel-Piep, letzte Sekunde ein langer, hoher Ton. **Original-GeoGuessr-Ton nicht verwendet** (urheberrechtlich geschützt, deshalb selbst synthetisiert, nur „ähnlich im Charakter“).
  Das Spiel-Intervall `tickTimer` läuft jetzt alle 100 ms (vorher 250 ms), damit die Piepser sauber im Sekundentakt sitzen.
- **Zeitlimit Solo „am Handy nicht da, am PC schon“ – kein Fehler:** Die Einstellungen aus dem Erstellen-Dialog werden **pro Gerät/Browser** in `localStorage` (`geoquest:settings:<modus>`) gemerkt.
  Solo-Standard ist `time_limit_s = 0` („Kein Zeitlimit“, `DEFAULTS` in `js/settings-form.js`). Wer am PC einmal ein Limit eingestellt hat, hat es dort gespeichert; das Handy startet mit dem Standard.
  Der Server übernimmt den Wert 1:1 (`_clean_settings`). Falls gewünscht: Solo-Standard auf z. B. 120 s setzen oder die Einstellung am Konto statt am Gerät speichern (bräuchte Migration).
- Getestet (Playwright, Handy-Kontext mit Touch, Test-Seite mit echtem `AudioContext` und Zähler für Oszillatoren; Skript nicht im Repo): vor der ersten Geste kein Kontext/kein Ton und keine Konsolenwarnung,
  nach Tap `running`, Ton-Knopf schaltet stumm/an mit Hörprobe, `tick`/`tickHigh`/`alarm` erzeugen je die erwartete Zahl Töne. Spielansicht nur per Syntaxprüfung (Mocks aus früheren Schritten liegen nicht mehr vor).


## Nachtrag: Countdown nach Vorbild-Video, Ergebnis-Animationen (07.12., 2. Runde)

Noah hat ein Video eines Duell-Rundenendes (Streamer-Aufnahme, 25 s, Ton + Bild) geschickt: „Ton so in der Art, und mehr Animationen mit Karte und Schaden“.
Ausgewertet per ffmpeg (Frames, Spektrogramm). **Nichts davon ist kopiert** – Töne selbst synthetisiert, Animationen eigene Umsetzung des Ablaufs.

- **Was das Video zeigt:** Countdown **jede Sekunde ein Tick, immer gleich** (kein Hochziehen, kein Doppel-Piep, kein Alarm beim Start): trockener Klick + kurzer Anschlag + leiser, metallischer Nachklang
  (Obertöne um 1,8 / 2,65 / 3,55 / 4,6 kHz, ~0,4–0,8 s); Tick läuft die ganze Countdown-Zeit (im Video ~15–18 s), roter Rand fängt früh und schwach an. Bei 0: **heller Glockenschlag** (~1,65 / 2,5 / 3,3 / 4,2 kHz, ~1,5–2 s).
  Danach: Street View blendet zur Karte, Karte startet **weit weg**, Pins erscheinen nacheinander, Kamera **zoomt stufenweise heran**, gestrichelte Linie zum echten Ort; oben zählen **zwei große Punktzahlen** hoch
  (links ich, rechts Gegner) – die Zahl des Verlierers wird zum **Schaden** („244“ = Differenz × Multiplikator), danach leert sich der HP-Balken.
- **Ton (`js/ui/sound.js`):** `tick(c, n)` neu (Klick = Hochpass-Rauschen 12 ms, Anschlag 190→95 Hz, vier Sinus-Partiale; in den letzten 3 s etwas lauter), `tickHigh` ruft nur noch `tick`, `timeUp` = Glockenschlag
  (vorher tiefer Summer). Der Alarm-Ton beim Duell-Countdown-Start entfällt (`alarm` bleibt als Funktion, wird nicht mehr gespielt). `noise()` hat jetzt `filter: 'lowpass'|'highpass'`.
  `DANGER_MS` (Ticken + roter Rand) von 10 s auf **15 s** (= ganzer Duell-Countdown); die Randstärke wächst weiter linear von 0 → 1.
- **Karte (`js/game/result-map.js`):** nach `fitBounds` wird die Endansicht gemerkt, die Karte geht bis 3 Zoomstufen zurück (Überblick), Pins fallen ein (Gegner/andere, dann ich), dann **Zoom Stufe für Stufe**
  (330 ms je Stufe, Google animiert jede Stufe selbst; **kein mapId** nötig, deshalb keine fließende Bruchzoom-Fahrt), dann Linie, zuletzt die Flagge. Gesamt ~3,4 s (vorher ~2,3 s). `prefers-reduced-motion`: sofort Endansicht.
  Ohne Tipp: wie bisher nur Ziel. `css/game.css`: `.game--result .game__map` blendet mit leichtem Zoom/Unschärfe ein (`result-map-in`, 0,7 s) statt harter Schnitt.
- **Duell-Schaden (`js/game/duel.js`, `css/game.css` Ende):** `duelHudMarkup(..., { scores })` + `scoreTag` → `.duel-score` unter jedem HP-Balken (große weiße Kursivzahl mit dunklem Rand). `roundScores(st, round, meId)`,
  `playScores(root)` zählt beide Zahlen 1,5 s hoch (läuft parallel zum Punkte-Balken, `revealScores` in `views/game.js`); danach in `playHit` 450 ms Pause, Gewinnerzahl gelb (`.is-win`), Verliererzahl wird zu „−Schaden“ in Rot
  mit Pop (`.is-dmg`, `.is-dmg-pop`), dann HP-Balken wie bisher. Die schwebende Zahl am Balken (`.hp-damage`) ist dort ausgeblendet (wäre doppelt). Team-Duell: Zahl = Teamwert (bester Tipp).
- **Getestet** (Playwright, Test-Seiten mit Mock-`google.maps` bzw. Mock-Spielstand, nicht im Repo): Kamera-Reihenfolge und Zeiten (Überblick → Pins → Zoom 4→7 → Linie → Flagge → `done`; reduziert: sofort; ohne Tipp), große Zahlen
  (Zählen, Gewinner/Verlierer, Unentschieden = keine Schadenszahl, Gewinn), 390/1280/740×360/360 reduziert ohne seitliches Scrollen und Konsolenfehler, Tick/Glocke erzeugen je 5 Oszillatoren. **Nicht** getestet: komplette
  Spielansicht gegen Supabase-Mock (liegt nicht mehr vor), echter Google-Maps-Zoom (Animation der Stufen), Klang auf echten Geräten.


## Nachtrag: Start-Gong, leisere Ticks (07.12., 3. Runde)

- Noah hat eine iPhone-Bildschirmaufnahme (Solo, 30 s Limit) geschickt: **Ton kommt auf dem iPhone an** (Pin-Plopp, Ticks). Die Aufnahme enthielt noch den **ersten** Umbau (Piep ~900 Hz, steigt je Sekunde um ~24 Hz, roter Rand ab ~10 s),
  nicht den Klick-mit-Nachklang-Tick vom Commit 4debea0 (GitHub Pages zeigt nur `main`, Noah mergt selbst). Sein Eindruck: das Original (GeoGuessr-Aufnahme) klingt „geiler“, am Anfang sei „noch so ein Gong“, die Animation dort „cleaner“.
- **Messung am Vorbild-Video** (Band >2,5 kHz): der **erste Schlag** des Countdowns (1,02 s) ist ~15–20 dB lauter als die folgenden Ticks und klingt ~0,5–1 s nach; die Schlussglocke bei 0 ist genauso laut wie der Start-Gong (~0,65 s bis −20 dB); normale Ticks klingen nur 40–190 ms nach.
- **Umgesetzt (`js/ui/sound.js`, `views/game.js`):** neuer Ton `gong` (Klick + tiefe Glocke 415/830 Hz + Partiale 1,25–4,2 kHz, bis 2,2 s Ausklang), gespielt als **erster Schlag**, wenn der Countdown bei ≥ 13 s Rest einsetzt (Duell: Gegner hat getippt; sonst 15 s vor Zeitablauf);
  danach Ticks, jetzt **kürzer und leiser im Nachklang** (~0,28 s, Partiale ~⅔ so laut). Kürzere Limits (< 13 s) starten ohne Gong. Schlussglocke `timeUp` unverändert.
- **Offen:** „Animation cleaner“ ist noch nicht konkretisiert (Ergebnis-Übergang? Treffer? Karte?) – bei Noah nachfragen. Fließender Kamera-Zoom bräuchte eine Vektor-Karten-ID (`googleMapId` in `js/config.js`, Rückfall = Zoomstufen); Noah hat sich dazu noch nicht entschieden.
- Getestet: Handy-Kontext, `gong` erzeugt 7 Oszillatoren, alle Töne ohne Konsolenfehler; Zusammenspiel in der Spielansicht nur per Syntaxprüfung.


## Nachtrag: Kamerafahrt im Ergebnis wie im Vorbild (07.12., 4. Runde)

- Noah meinte mit „cleaner“ die **Kamera**: Video noch einmal Bild für Bild (10 fps) angesehen. Ablauf im Vorbild: Street-View-Bild des echten Ortes blendet zur Karte (Zoom ~5, Überblick über die Tipps), Pins fallen nacheinander ein
  (Gegner rot, eigene blau), dann **zoomt die Kamera stufenlos auf den eigenen Tipp heran** und **fährt entlang der gestrichelten Linie zum echten Ort** (schwarzer Pin), während die Punktzahlen hochzählen;
  am Ende (Zoom ~7) bleiben Tipp und Ort im Bild stehen. Die Karte bleibt danach ruhig.
- **Umsetzung (`js/game/result-map.js`, neu aufgebaut):** Schlüsselbilder Start (Endansicht −2 Zoomstufen) → Pins fallen → **Nahaufnahme meines Tipps** (Zoom = Endzoom − 0,3, Mittelpunkt = Tipp plus derselbe Versatz wie in der Endansicht,
  damit HP-Kopf/Ergebnis-Karte nichts verdecken; 1,1 s) → **Fahrt zur Endansicht** (1,2 s) **gleichzeitig mit dem Linienzeichnen** (1,1 s) → Flagge fällt. Gesamt ~3,7 s. Ohne eigenen Tipp: nur Fahrt/Flagge. `prefers-reduced-motion`: sofort Endansicht.
  Zwei Wege: **mit Vektor-Karten-ID** (`CONFIG.googleMapId` in `js/config.js`, Option `mapId` von `createResultMap`) fährt die Kamera **stufenlos** per `map.moveCamera` je Bild (Ease-In-Out, Zoom und Mittelpunkt interpoliert);
  **ohne ID** (Standard, jetzt leer) bleibt es bei der Rasterkarte: `panTo` + ganze Zoomstufen (Google animiert jede Stufe).
- **Noah muss für die stufenlose Fahrt** eine Karten-ID anlegen: Google Cloud Console → Google Maps Platform → Map Management → Karten-ID erstellen (Kartentyp JavaScript, Rendering **Vektor**) und in `js/config.js` bei `googleMapId` eintragen.
  Nur die Ergebnis-Karte nutzt sie (Rate-Karte/Street View unverändert). Vektorkarten brauchen WebGL; der Stil kommt dann aus dem Cloud-Stil der ID. Nicht gegen die echte API getestet (eigene `htmlMarker` sollten laufen).
- Getestet (Playwright, Mock-`google.maps` mit `moveCamera`/`panTo`): Reihenfolge Pins → Nahaufnahme (panTo/Zoom bzw. moveCamera) → Fahrt + Linie → Flagge → `done`, 140 Kamera-Bilder mit Zoom 5 → 7, reduziert sofort, ohne Tipp nur Flagge. Echte Google-Karte: nicht getestet.

- **Karten-ID eingetragen (07.12.):** `googleMapId: 'd012ae68c837927b8fd8f805'` in `js/config.js` (öffentlich, kein Geheimnis). Noah hat sie selbst in der Cloud Console angelegt (Typ JavaScript; ob **Vektor** gewählt wurde, ist nicht bestätigt –
  bei Raster bleibt `moveCamera` ohne Bruchzoom und die Fahrt wirkt wie die Stufen-Variante). Erst nach Merge nach `main` online. Prüfen, sobald Noah es ausprobiert hat: fährt die Kamera stufenlos, laufen die Pins mit, sieht die Karte (Cloud-Stil) okay aus?
  Beim ersten Start mit ID erscheint evtl. Googles Hinweis „Die Karte wird mit dem Standardstil geladen“ o. ä. nicht; falls die Karte grau bleibt/Konsolenfehler zur Karten-ID: ID in der Console prüfen (Typ, Projekt gleich wie der API-Key, Maps JavaScript API aktiv).



## Nachtrag: Kamerafahrt flüssiger, Überblenden Street View → Karte, heller Start-Gong (07.12., 5. Runde)

- **Rückmeldung Noah (nach Merge auf `main`):** Kamerafahrt „bisschen lame, nicht wie im echten GeoGuessr“; Countdown/Ticks passen, **Ton auf dem Handy geht**;
  Gong soll mehr wie im Vorbild klingen; Überblenden Street View → Karte: **ja**; Solo-Zeitlimit: **so lassen (kein Limit)**.
- **Kamera (`js/game/result-map.js`, neu aufgebaut):**
  - `renderingType: VECTOR` + `isFractionalZoomEnabled` werden erzwungen (egal, ob die Karten-ID in der Console Raster oder Vektor ist). Läuft die Karte trotzdem nicht als Vektor
    (`getRenderingType()`, z. B. kein WebGL), Rückfall auf `panTo` + ganze Zoomstufen.
  - Bahn nach **Van Wijk & Nuij** (Zoom + Schwenk in Mercator-Weltkoordinaten, wie `d3.interpolateZoom`, selbst geschrieben) statt linear in Grad – wirkt gleichmäßig.
  - **Endansicht selbst berechnet** (`fitView`, wie `fitBounds` mit Rändern) → die Karte startet direkt im Überblick (vorher: erst Endansicht, dann sichtbarer Sprung zurück).
    Punkte jenseits der Datumsgrenze werden fürs Rechnen verschoben (`unwrap`).
  - Pins auf der Vektorkarte als **`AdvancedMarkerElement`** (Bibliothek `marker`, sitzt synchron auf der WebGL-Karte; vorher schwammen die `OverlayView`-Pins mit ganzzahligen Pixeln hinterher);
    ohne Vektor weiter `htmlMarker`. CSS `.map-marker--adv`.
  - Ablauf: Kacheln der Startansicht da (`tilesloaded`, max. 2 s) → `beforePlay` (Überblenden) → Pins fallen (andere, dann ich) → Zoom auf meinen Tipp (1,15 s) →
    `onTravel` (Punkte zählen ab hier hoch, wie im Vorbild) → Fahrt zur Endansicht, Linie wächst im selben Takt (1,5 s) → Flagge → `done` (danach Duell-Treffer).
  - Fasst jemand die Karte an (Zeiger/Rad), stoppt die Kamera. Während der Fahrt kein `backdrop-filter` über der Karte (`.game--result.is-flying`, kostet auf Handys Bilder/s).
- **Überblenden (`views/game.js` `takePano()`, `buildResult(token, keptPano)`):** Wechselt die Ansicht von `round:<id>` zu `result:<id>` derselben Runde, wird das Street-View-Element
  nicht zerstört, sondern ins Ergebnis übernommen (`.game__pano--out`, `inert`). Die Karte steht unsichtbar (`data-fade="wait"`) in der Startansicht; sind die Kacheln da, blendet sie in 0,9 s ein
  (`data-fade="in"`), das Street-View-Bild zoomt dabei leicht weiter und verschwimmt, danach wird es zerstört. Beim Neuladen mitten im Ergebnis (kein Bild da) blendet die Karte aus dem Dunkel ein.
  `prefers-reduced-motion`: kein Übernehmen, keine Übergänge.
- **Gong (`sound.js` `gong`)**: jetzt **hell** wie gemessen (vorher tiefer 415-Hz-Gong): Metall-Klick, kurzer tiefer Körper (240→160 Hz), Glocken-Partiale ~1,25 / 1,98 / 2,69 / 3,44 / 4,3 kHz,
  die unteren je doppelt und leicht verstimmt (Schwebung, „schimmernd“), Ausklang bis ~2,4 s (−20 dB nach ~0,6 s). Etwas tiefer als die Schlussglocke `timeUp` (1,65 kHz). Ticks unverändert.
- Getestet (Playwright; Supabase per `page.route` gemockt mit gepflanzter Sitzung, Google-Maps-Mock mit `moveCamera`/`AdvancedMarkerElement`; Skripte nicht im Repo): Solo 1280×800, Duell 390×844 und 740×360,
  Solo 360×740 reduziert – Street View bleibt bis zum Überblenden liegen und wird danach entfernt, 161 Kamera-Bilder (max. 0,11 Zoomstufen pro Bild), Pins als AdvancedMarker, Punkte = Datenbank,
  kein seitliches Scrollen, keine Konsolenfehler; Gong/Tick/Glocke mit echtem `AudioContext` ohne Fehler. **Nicht** geprüft: echte Google-Vektorkarte (Bildrate auf dem Handy), Klang auf echten Geräten.


## Nachtrag: Lern-Seite „Lernen“ (07.12., 6. Runde)

- Noahs Wunsch: eigene Seite mit Guides („wenn die Sonne da ist, ist es da“, „Leitpfosten in Deutschland sehen so aus“ + Bild).
- **Route `#/lernen`** (öffentlich, kein Login nötig): `js/views/guide.js`, Inhalte in **`js/guide-data.js`** (`BASICS` = Grundlagen, `COUNTRIES` = Länder-Steckbriefe).
  Erreichbar über Menü „Lernen“ und Kasten `.guide-teaser` unten auf der Startseite. CSS-Block „Lernen“ am Ende von `css/pages.css` (Karten als CSS-Spalten).
  - Grundlagen: Sonne/Schatten (eigene SVG-Skizze Nord-/Südhalbkugel), Fahrseite, Schrift/Sonderzeichen, Domains, Kennzeichen, Mittellinien, Leitpfosten.
  - 19 Länder (DE, AT, CH, FR, NL, PL, NO, SE, GB, IE, RU, US, CA, BR, JP, TH, AU, NZ, ZA): Fahrseite, Domain, Sprache, kurze Merkmale; Suche (durchsucht auch die Merkmale, z. B. „gelb“) + Regionsfilter.
  - Texte: `**fett**` wird zu `<strong>` (Rest escaped). **Nur sichere Fakten** eintragen – falsche Lern-Tipps sind schlimmer als keine.
- **Bilder:** selbst hosten unter `img/guide/` (JPG, ~440 px breit), in den Daten `img: { src, alt, caption, credit }`; `credit` (Urheber + Lizenz) ist Pflicht und steht unter dem Bild.
  Fremdbilder nie direkt verlinken (DSGVO). Bisher nur `img/guide/de-leitpfosten.jpg` – **Foto von Noah geschickt**, beschriftet „Foto: eigene Aufnahme (Geoquest)“
  – **laut Noah von Wikimedia Commons**, genaue Datei-Seite fehlt noch; Beschriftung vorläufig „Foto: Wikimedia Commons (Urheber und Lizenz werden nachgetragen)“. Sobald der Link da ist: Urheber + Lizenz (z. B. CC BY-SA 4.0) in `credit` und in `THIRD_PARTY.md` eintragen; ist die Lizenz nicht frei, Foto entfernen. Länder ohne Bild zeigen „Foto folgt“.
- **Wikimedia Commons ging nicht:** Die API antwortete aus der Cloud-Umgebung nur mit „too many requests“ (Rate-Limit für die gemeinsame Proxy-Adresse). Dafür wurde eine eigene
  Umgebung „Geoquest“ (Hosts commons.wikimedia.org, upload.wikimedia.org) angelegt – kann Noah löschen, wenn sie nicht gebraucht wird. Bilder also von Noah schicken lassen
  (mit Herkunft) oder er lädt freie Bilder selbst von Commons und gibt den Link/Lizenz mit.
- Getestet (Playwright, Supabase gemockt): 1280×800, 360×740, 390×844 (reduziert) – 19 Länder, Suche, Regionsfilter, „Kein Land gefunden“, Bild lädt, kein seitliches Scrollen, keine Konsolenfehler;
  Startseite (360 px) mit Kasten → `#/lernen`, Menü zeigt „Lernen“.
- **Nachtrag (Abdeckung, Strommasten):** Abschnitt „Abdeckung: Wo kann ein Ort vorkommen?“ (`coverageSection()` in `views/guide.js`): Balken je Gebiet mit Chance in %
  **direkt aus `REGIONS` in `js/location.js`** (jetzt exportiert, 6. Feld = Name; Liste ändern = Lern-Seite stimmt automatisch). Knopf „Karte anzeigen“ lädt erst dann Google Maps:
  Gebiete als lila `Rectangle`, dazu Googles **`StreetViewCoverageLayer`** (blaue Linien = echte Street-View-Abdeckung, per Schalter aus). Neue Grundlage „Strommasten“
  (keine Kabel = unterirdisch DE/NL, Holz + Trafo-Tonnen USA/Kanada, Betonmasten JP/TH) und passende Länder-Merkmale. Getestet (Maps-Mock): 24 Balken, Karte + Ebene an/aus,
  Suche „trafo“ → USA, 1280/360 px ohne seitliches Scrollen, keine Konsolenfehler. Echte Google-Karte auf der Seite nicht getestet.
- **Nachtrag (Google-Auto):** Grundlage „Das Google-Auto“ (nach unten schauen: Motorhaube/Dachträger/Antennen; Kenia-Schnorchel; Kamera-Generationen 2/3/4 an der Bildqualität;
  verwischter Fleck unten) und Länder-Steckbrief **Kenia** (jetzt 20 Länder). Weitere Auto-Merkmale nur mit sicherer Quelle ergänzen.


## Nachtrag: Geo-Bingo (11.12.)

Noahs Wunsch: Spielmodus „Geo-Bingo“ – große Street-View-Karte, auf jede Straße/jedes Panorama klicken, vorher festgelegte Begriffe (z. B. Rollstuhl) suchen,
„Screenshot“-Taste, am Ende sehen alle die Bilder der anderen und stimmen ab, ob es zählt.

- **Datenbank** `20261211000008_bingo.sql` (MCP-Name `geoquest_bingo`, **angewendet** und lokal mit Postgres 16 durchgespielt): `games.mode` + `bingo`, `games.status` + `voting`, `games.ends_at` (Ende der Suchphase),
  `game_players.done_at / votes_done_at / bingo_found / bingo_lines`, Tabellen **`bingo_shots`** (ein Bild je Spieler und Begriff: `pano_id`, `lat/lng`, `heading/pitch/zoom`, nach Auswertung `yes_votes/no_votes/accepted`)
  und **`bingo_votes`**. RLS: eigene Bilder immer, die der anderen erst in `voting`/`finished`; Stimmen nur die eigenen. Nicht in der Realtime-Publication (Ansicht lädt bei `games`/`game_players`-Ereignissen nach).
  Settings (`_clean_bingo_settings`): `grid` 3–5, `terms` (genau grid² Begriffe, ≤ 40 Zeichen, ohne Doppelte), `time_limit_s` (0 = keins, sonst 60–7200). Max. 12 Spieler. `leave_game` kennt Bingo (Gehender gilt als fertig, Host geht weiter).
- **Ablauf:** Lobby → `bingo_start` (Host) → `playing` (alle suchen, `bingo_shot`/`bingo_remove_shot`, `bingo_done` = „Ich bin fertig“; Zeit um: jeder Client ruft `bingo_end_play(false)`, der Server wartet 2 s; Host kann mit `force` beenden)
  → `voting` (`bingo_vote(shot_id, ok|null)`, `bingo_votes_done`; Host kann mit `bingo_end_voting` beenden; wer nichts zu bewerten hat, ist sofort fertig) → `finished`.
- **Wertung (Server, `_bingo_finish`):** Bild zählt bei **Ja ≥ Nein** (Gleichstand/ohne Stimmen zählt); 1 Punkt je Begriff + 2 je vollständiger Linie (Reihe/Spalte/2 Diagonalen); Sieger nach Punkten, dann mehr Begriffen, dann Beitrittszeit.
  Profil: nur `games_played` +1 (Punkte fließen **nicht** in `total_points/best_game`, die gelten für 5000er-Runden). Allein spielen: keine Abstimmung, alles zählt.
- **„Screenshot“ = nur Verweis** (Panorama-ID + Blick + Zoom), kein Bild – kein Speicherplatz, nichts von Google kopiert, passt zu „nichts zwischenspeichern“. In der Abstimmung wird dasselbe Panorama live gezeigt, auf den Screenshot festgesetzt (Umschauen per Schalter, Rückfall auf die Koordinate, wenn die ID nicht mehr abrufbar ist).
- **Oberfläche:** `js/views/bingo.js` (Route `#/bingo/CODE`, `chrome = 'game'`; Klassen `PlayPhase`, `WaitPhase`, `VotePhase`, `ResultPhase`), `js/bingo-state.js` (`fetchBingo`), `js/bingo-data.js` (Begriffsvorrat `TERM_POOL`, `randomTerms`, `completeTerms`, Linien/Punkte für die Live-Anzeige),
  `css/bingo.css`, Icons `camera` und `grid`, Ton `shutter` in `sound.js`. Einstellungen in `settings-form.js` (Feldgröße, Suchzeit in 5-Min-Schritten, Begriffe als Textfeld + „Neu würfeln“; fehlende Begriffe ergänzt `readSettings` zufällig), Karte „Geo-Bingo“ in `home.js`, Lobby zeigt Begriffe-Vorschau.
  Suche: große Karte mit `StreetViewCoverageLayer`, Klick → `StreetViewService.getPanorama` (Radius ≈ 30 Bildpunkte, nur OUTDOOR) → `map.getStreetView()` sichtbar; „Zufälliger Ort“ nutzt `findLocation()`; Kamera-Knopf → Dialog „Welcher Begriff?“ → `bingo_shot`.
- **Kosten (Google, Stand Recherche 11.12., vor Verlass bitte auf der offiziellen Preisseite prüfen):** „Dynamic Street View“ ist ein **Pro**-Posten mit nur **5.000 kostenlosen Aufrufen/Monat**, „Dynamic Maps“ und „Static Street View“ je 10.000. Abgerechnet wird laut Google „pro Panorama“ –
  ob das Weiterklicken im selben Panorama-Objekt je einen Aufruf zählt, ist nicht eindeutig dokumentiert (Worst Case: jedes angeklickte Panorama zählt). Deshalb pro Phase nur **ein** `StreetViewPanorama`-Objekt (Suche: das der Karte, Abstimmung: ein eigenes), Abstimmung ohne Bewegung.
  **Empfehlung an Noah:** in der Google Cloud Console unter Kontingente für „Street View … (dynamic)“ ein Tageslimit setzen (z. B. 150/Tag), damit nie Kosten entstehen; und nach dem ersten Bingo-Abend unter „Nutzung“ ablesen, wie viele Aufrufe ein Spiel wirklich kostet.
  Supabase (Free: ~500 MB DB, 5 GB Egress): ein Bingo-Spiel schreibt nur wenige Zeilen (kein Bild!), unkritisch.
- **Getestet** (Playwright; „Server“ = **echtes Postgres 16** mit allen Migrationen, per kleiner Brücke an einen Supabase-Client-Mock gehängt, Google Maps gemockt; 3 Spieler in getrennten Kontexten, einer im Handy-Format; Skripte nicht im Repo):
  Dialog (Feldgröße 3/4/5, Begriffe ergänzen/würfeln, Suchzeit), Lobby (Vorschau, Ändern), Start, Karte → Street View → Screenshot → Begriff wählen (Ersetzen zählt nicht doppelt, Linie markiert), Zufälliger Ort, „Ich bin fertig“ → Warten → Abstimmung (Reihenfolge, Ja/Nein, Zurücknehmen, abschließen) → Auswertung
  (Punkte = Datenbank, Rangliste, Felder der anderen), Timer mit Limit; SQL separat: Zeitlimit, Host-Force, Verlassen, RLS (fremde Bilder erst in der Abstimmung). Keine Konsolenfehler. **Nicht** getestet: echte Google-Karte/-Street-View (Klick-Toleranz der blauen Linien, Pegman, Bedienung am Handy), Realtime gegen echtes Supabase.
- **Offen / Ideen:** Bild-Vorschau in der Auswertung (würde wieder Street-View-Aufrufe kosten), eigene Begriffe-Listen speichern, Bingo-Rangliste im Profil, Hinweis in der Lobby, wenn jemand wegbleibt (Host kann Suche/Abstimmung per Knopf beenden).

### Nachtrag: Länderregel im Geo-Bingo (11.12.)

- Noahs Wunsch: im Bingo einstellen, dass nur in bestimmten Ländern bzw. in bestimmten Ländern **nicht** gesucht werden darf.
- **Einstellungen:** `settings.country_mode` = `off` | `only` | `except`, `settings.countries` = ISO-Alpha-2-Codes (ohne Länder immer `off`). **Migration** `20261211000009_bingo_countries.sql`
  (MCP `geoquest_bingo_countries`, angewendet, lokal getestet): `_clean_bingo_settings` bereinigt beides (Großschreibung, Doppelte, ≤ 250, nur `^[A-Z]{2}$`). Der Server **prüft Orte nicht**, die Regel wird im Browser durchgesetzt (wie Bewegen/Zoomen bei den anderen Modi).
- **Land eines Punktes ohne Google-Dienst:** `js/country-lookup.js` (`loadCountryShapes`, `countryAt`, `randomPointIn`, `makeCountryRule`) mit eigenen Grenzen `js/data/countries.json` (353 KB, lazy geladen) + Namenliste `js/countries.js`,
  beides erzeugt von `tools/build-countries.py` aus Natural Earth 1:50m (gemeinfrei, `THIRD_PARTY.md`). Grenzen ≈ 2 km genau, Küstenpunkte werden mit kleinem Umkreis gesucht; **Monaco/Vatikan** werden als FR/IT erkannt.
  Ein Geocoder wäre eine weitere Google-API (Key ist auf „Maps JavaScript API“ beschränkt, kostet extra) – deshalb nicht benutzt.
- **Oberfläche:** `settings-form.js` – Feld „Länder“ (Überall / Nur diese / Außer diese, Suche, Chips, Erdteil-Knöpfe „+ Europa …“, Leeren), CSS `.country-pick` in `css/bingo.css`. Lobby zeigt „Länder“.
  Suche (`PlayPhase` in `views/bingo.js`): Plakette `.bingo__rule` oben (Regel + „Hier: Land“), Klick auf nicht erlaubtes Land → Toast „Falsches Land“; Weiterlaufen über die Grenze → zurück zum letzten erlaubten Panorama (`checkPosition`);
  Screenshot dort abgelehnt (`saveShot`); „Zufälliger Ort“ nutzt `findLocation({ sample, accept })` (bei „nur“: Punkte aus den Ländern, 60 Versuche). Abstimmung: Land des Bildes steht beim Namen, rot bei Regelverstoß.
- **Getestet:** SQL (Bereinigung), Lookup mit Node (Berlin, Wien, Zürich, Tokio, Guayana = FR …, 0,2 ms je Abfrage), Einstellungsformular in Playwright (Modi, Chips, Suche, Erdteile, Leeren, ohne Konsolenfehler, 420 px).
  **Nicht** getestet: Spielansicht mit Regel gegen echtes Google (Grenzrückkehr, Toasts), Zufallsort in kleinen Ländern (Trefferquote hängt von der Abdeckung ab).

### Nachtrag: Bingo – Limit je Land, Nachspielzeit, Zurück zum Bild, Gleichstand (11.12., 2. Runde)

- **Rückmeldung Noah:** (1) „nur 3 mal in Deutschland, sonst muss man was löschen“, (2) „in den letzten Sekunden ging das Eintragen nicht mehr“, (3) von der Karte kam man nicht mehr zum Street-View-Bild zurück, (4) bei gleichen Punkten stand nur „Noah gewinnt“.
- **Limit je Land:** `settings.max_per_country` (0 = unbegrenzt, 1–25; UI „Bilder pro Land“ 0/1/2/3/5). Wird **im Browser** durchgesetzt (`PlayPhase.saveShot`: Land über `countryAt`, eigene Bilder im selben Land ohne den ersetzten Begriff zählen; bei Erreichen Toast + nichts gespeichert,
  Bild im Feld antippen = löschen). Plakette oben zeigt „höchstens n je Land · Hier: Land“, der Zuordnen-Dialog zeigt „du hast x von n aus <Land>“, im Feld-Dialog steht das Land je Bild; beim Abstimmen steht das Land beim Namen.
  Die Länderdaten werden geladen, sobald Länderregel **oder** Limit aktiv ist (`needShapes`). Revanche übernimmt Länderregel + Limit.
- **Nachspielzeit:** Migration `20261211000010_bingo_limits.sql` (MCP `geoquest_bingo_limits`, angewendet, lokal getestet): `bingo_shot` nimmt Bilder bis **8 s** nach `ends_at` an (vorher 3 s), `bingo_end_play` (ohne Force) beendet die Suche frühestens **10 s** nach `ends_at` (vorher 2 s);
  der Zähler zeigt nach 0:00 „Nachspielzeit“, die Client-Schleife `endIfDue` wartet bis zu 25 s. Vermutete Ursache des Fehlers: Server hat nach 3 s abgelehnt bzw. nach 2 s auf Abstimmung umgeschaltet (Dialog schloss sich) – **nicht** am echten Gerät nachgestellt.
- **Zurück zum Bild:** Knopf „Zurück zum Bild“ (`data-act="resume"`, nur sichtbar, wenn die Karte offen ist und schon ein Panorama geöffnet wurde: `data-pano="true"`) ruft `sv.setVisible(true)` – dasselbe Panorama, gleiche Blickrichtung. Escape bzw. „Zur Karte“ blendet es weiter aus.
- **Gleichstand:** `ResultPhase.places()` – gleiche Punkte = gleicher Platz (1, 1, 3 …), alle auf Platz 1 bekommen die Krone, Überschrift „Gleichstand: du teilst Platz 1 mit …“ bzw. „Gleichstand: A und B sind vorn“; Reihenfolge innerhalb des Platzes weiter nach Begriffen/Beitritt.
  `games.winner_id` bleibt ein einzelner Spieler (nur Anzeige hängt nicht mehr daran).
- **Getestet:** SQL (Limit-Bereinigung, Annahme nach 5 s, Ablehnung nach 9 s, Spielende nach 11 s), Einstellungsformular (Playwright), Plätze-Formel. **Nicht** im Browser getestet: Spielansicht (Limit-Toast, „Zurück zum Bild“, Gleichstand-Anzeige) – Mocks liegen nicht mehr vor.


## Nachtrag: Zugänge, Twitch-Freigabe, Präsentation (31.12.)

- **Admins:** `profiles.is_admin` (Schulplaner-Konten Noah und Emanuel). Weitere nur per SQL: `update profiles set is_admin = true where id = '…';`.
  Alle Admin-RPCs prüfen `_require_admin()`. Ob jemand im Schulplaner Admin ist, erfährt Geoquest nicht (steht nicht im Ausweis).
  Oberfläche: zwei Karten im Profil (`js/ui/access-admin.js`), nur für Admins sichtbar.
- **Zugangscodes** (Migration `20261231000011_access_codes.sql`, angewendet): Tabelle `access_codes` (nur SHA-256 des 12-stelligen Codes, Klartext wird einmal gezeigt),
  RPC `access_list/create/renew/set_active`. Provider `zugang`, `provider_user_id` = `access_codes.id`. Sperren wirkt sofort (`is_player()`); ein neuer Code beendet laufende Sitzungen **nicht**.
  Login: `signInWithCode` (`js/auth.js`) → Edge Function `zugang-login` (deployt, `verify_jwt=false`, keine eigenen Secrets) → `verifyOtp`.
- **Twitch freigeben** (Migration `20261231000012_twitch_admin.sql`, angewendet): Admin trägt den Twitch-Namen ein (`allowed_twitch_names`); beim nächsten Login schreibt `ensure_profile` ihn auf die
  feste Twitch-ID um (`allowed_twitch_ids`) und löscht den Namen. RPC `twitch_list/allow/remove`.
- **Präsentation** `#/praesentation` (Code-Eingabe) und `#/praesentation/CODE` (`js/views/stage.js`, `css/stage.css`): für Fernseher/Beamer, Party/Duell/Bingo, reine Anzeige.
  Läuft auf **jedem Gerät ohne Anmeldung**, der Raum-Code genügt (Menü „Präsentation“, Link auf der Login-Seite, Knopf in der Lobby). Daten nur aus RPC `stage_state(code)`
  (Migration `20261231000013_stage_state.sql`, angewendet, auch für `anon`; kein Solo, Räume ≤ 1 Tag alt, bis 1 h nach Spielende), Abfrage alle 1,5 s (Realtime geht ohne Anmeldung nicht).
  **Regel:** Während einer Runde nichts zeigen, was hilft. Der Server liefert Ort und Tipps erst nach `finished_at` und zieht die Punkte der laufenden Runde ab
  (`game_players.total_score` steigt schon beim Tippen!). Der Endstand folgt 12 s nach der letzten Runde. Lädt je Auflösung eine zusätzliche Google-Karte.
- **Getestet:** SQL mit lokalem Postgres 16 (Rechte, Sperren, Twitch-Freigabe inkl. Entfernen/Wiederfreigeben), Oberfläche mit Playwright und Mocks (Code-Login, Verwaltung, Präsentation in Lobby/Runde/Auflösung/
  Endstand/Duell/Bingo/Teams, 360 und 1280 px). **Nicht** getestet: Code-Login gegen das echte Supabase, Präsentation mit echter Google-Karte.
