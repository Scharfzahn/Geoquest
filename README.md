<!--
  Copyright (C) 2026 CraftCode Studios
  SPDX-License-Identifier: AGPL-3.0-or-later
-->

# Geoquest

**Wo auf der Welt bist du?** Geoquest setzt dich an einem zufälligen Ort der Erde ab. Du siehst nur ein
Street-View-Panorama, schaust dich um und setzt deinen Tipp auf der Weltkarte. Je näher du dran bist, desto mehr
Punkte gibt es. Spiele allein, als Party mit Freunden oder im Duell eins gegen eins.

Geoquest läuft komplett im Browser (auch auf dem Handy, im Hoch- und Querformat) und ist für einen kleinen Kreis
von Freunden gedacht: Angemeldet wird mit Twitch (freigeschaltete Konten) oder über den Schulplaner.

**Spielen:** <https://scharfzahn.github.io/Geoquest/>

> Geoquest ist ein eigenständiges Hobbyprojekt. Es besteht **keine Verbindung zu GeoGuessr** oder GeoGuessr AB,
> es nutzt weder deren Namen noch Logo, Schrift oder Grafiken.

## Screenshots

<!-- Platzhalter: Screenshots nach dem ersten Start mit echtem Google-Key unter img/screenshots/ ablegen
     und hier einbinden, z. B. ![Startseite](img/screenshots/startseite.png) -->

| Startseite | Runde (Handy) | Ergebnis | Duell |
| --- | --- | --- | --- |
| _Screenshot folgt_ | _Screenshot folgt_ | _Screenshot folgt_ | _Screenshot folgt_ |

## Spielmodi

| Modus | Spieler | Ablauf |
| --- | --- | --- |
| **Solo** | 1 | Startet sofort. Feste Rundenzahl (Standard 5), ohne Zeitlimit, wenn du willst. |
| **Party** | 1–20 | Der **Host** erstellt einen Raum und teilt den 6-stelligen Code oder den Einladungslink. Alle raten denselben Ort; nach jeder **Runde** gibt es eine Rangliste, am Ende ein Podium. Optional in **2–4 Teams**. |
| **Duell** | genau 2 | Beide starten mit gleich vielen Lebenspunkten (Standard 6.000). Wer schlechter tippt, verliert Lebenspunkte. Es geht so lange weiter, bis jemand bei 0 steht. |
| **Team-Duell** | 2–8 | Wie das Duell, aber zwei Teams mit gemeinsamen Lebenspunkten. Jeder tippt selbst, pro Team zählt der beste Tipp. |
| **Geo-Bingo** | 1–12 | Der Host legt ein Feld (3×3 bis 5×5) mit Begriffen fest, z. B. „Rollstuhl“. Alle durchsuchen Street View frei auf einer großen Karte und machen einen **Screenshot** zu jedem Begriff. Am Ende stimmen alle über die Bilder der anderen ab. |

Vor dem Start einstellbar: Rundenzahl (1–20, nicht im Duell), Zeitlimit pro Runde (aus oder 10 s bis 10 min),
ob Bewegen, Zoomen und Drehen im Panorama erlaubt sind, im Duell die Lebenspunkte (1.000–20.000) und die Spielart (1 gegen 1 oder Team-Duell),
in der Party die Teams (aus, 2, 3 oder 4) und die Teamwertung, im Geo-Bingo Feldgröße, Suchzeit und die Begriffe.

## Regeln

**Punkte je Runde:** höchstens 5.000. Bis 25 m Abstand gibt es die vollen 5.000 Punkte, danach

```
Punkte = 5000 · e^(−10 · Entfernung in km / 14.916,862)
```

(14.916,862 km ist die Größe der Weltkarte). Bei 5 Runden sind also höchstens 25.000 Punkte möglich.
Wer keinen Tipp abgibt (Zeit abgelaufen), bekommt 0 Punkte.

**Party/Solo:** Die Runde endet, sobald alle getippt haben oder die Zeit um ist. Der Host kann eine Runde vorzeitig
beenden (z. B. wenn jemand weg ist) und startet die nächste. Verlässt der Host ein laufendes Spiel, übernimmt der
nächste Mitspieler.

**Duell:**

- Nach jeder Runde verliert der Schlechtere `(Punkte des Besseren − eigene Punkte) × Multiplikator` Lebenspunkte.
- Jede Seite hat ihren **eigenen Multiplikator**: Er startet bei ×1, steigt mit jeder gewonnenen Runde um 0,5 (gilt ab der nächsten Runde) und fällt nach einer verlorenen Runde auf ×1 zurück. Bei Gleichstand ändert sich nichts. Es zählt der Multiplikator des Gewinners.
- Sobald einer getippt hat, bleiben dem anderen noch 15 Sekunden.
- Bei 0 Lebenspunkten ist das Duell verloren. Aufgeben zählt als Niederlage.
- Nach dem Ende gibt es eine Revanche mit denselben Einstellungen.

**Teams** (angelehnt an die Team-Duelle von GeoGuessr; Teams in der Party sind eine eigene Erweiterung):

- In der Lobby wählt jeder sein Team mit „Beitreten“, der Host kann andere verschieben. Wer neu kommt, landet im kleinsten Team.
- Gestartet wird erst, wenn mindestens zwei Teams besetzt sind.
- **Team-Duell (2 Teams, bis 8 Spieler):** Alle Mitglieder eines Teams teilen sich die Lebenspunkte. Jeder tippt selbst, pro Runde zählt der
  **beste Tipp** des Teams. Das schlechtere Team verliert `(bester Teamwert − eigener Teamwert) × Multiplikator des siegreichen Teams`. Nach dem ersten Tipp (von irgendwem)
  bleiben allen anderen 15 Sekunden. Wer das Spiel verlässt, lässt sein Team weiterspielen; geht der Letzte eines Teams, gibt das Team auf.
- **Party mit Teams (2–4 Teams):** feste Rundenzahl. Teamwertung je Runde wahlweise **Bester Tipp** oder **Durchschnitt** (gerundet); das Team mit der
  größten Summe gewinnt. Zusätzlich gibt es weiter das Podium der besten Einzelspieler.

**Geo-Bingo:**

- Karte mit Street-View-Abdeckung (blaue Linien): Klick auf eine Linie öffnet das Panorama, „Zufälliger Ort“ bringt dich irgendwohin. Der Kamera-Knopf
  speichert einen „Screenshot“ – gespeichert werden nur Panorama-ID, Blickrichtung und Zoom, **kein Bild**; alle sehen später dasselbe Street-View-Bild live bei Google.
- **Länderregel (optional):** „Nur diese Länder“ oder „Alle außer diesen“. Die Karte lässt dich nur an erlaubten Orten ins Street View, beim Weiterlaufen über eine Grenze geht es zurück, Screenshots und „Zufälliger Ort“ halten sich daran; beim Abstimmen steht das Land des Bildes dabei.
- Pro Begriff gilt ein Bild (ein neues ersetzt das alte). Die Suche endet nach der eingestellten Zeit (oder kein Limit), wenn alle „Ich bin fertig“ drücken oder der Host sie beendet.
- Abstimmung: Jeder sieht die Bilder der anderen (auf den Screenshot festgesetzt) und stimmt mit Ja/Nein ab, ob der Begriff zu sehen ist. Ein Bild **zählt, wenn mindestens so viele Ja- wie Nein-Stimmen** da sind (Gleichstand und „keine Stimme“ zählen).
- Punkte: 1 je anerkanntem Begriff, +2 je vollständiger Reihe, Spalte oder Diagonale. Allein gespielt gibt es keine Abstimmung, alle Bilder zählen.

Punkte, Entfernungen und Schaden rechnet die Datenbank, nicht der Browser.

## Bedienung

- **Maus/Touch:** Auf die Rate-Karte tippen setzt den Pin, nochmal tippen verschiebt ihn, „Raten“ gibt den Tipp ab.
  Auf dem Handy öffnet „Karte“ die Rate-Karte als Bottom-Sheet (im Querformat seitlich).
- **Tastatur:** Mit Tab zur Rate-Karte, Pfeiltasten verschieben die Karte (mit Umschalt weiter), `+`/`−` zoomen,
  Enter oder Leertaste setzt den Pin in die Mitte (Fadenkreuz), danach mit Tab zu „Raten“. Escape klappt die Karte zu.

## Technik

- **Frontend:** reines HTML, CSS und JavaScript (ES-Module), **kein Build-Schritt**. Gehostet auf **GitHub Pages**
  (Workflow `.github/workflows/pages.yml`). Hash-Routing (`#/`, `#/lobby/CODE`, `#/spiel/CODE`).
- **Backend:** **Supabase** – Anmeldung (Auth), Postgres mit Row Level Security, Echtzeit-Updates (Realtime) und eine
  Edge Function für die Schulplaner-Anmeldung. Die ganze Spiellogik liegt in Datenbank-Funktionen (RPC); der Browser
  schreibt nie direkt in Tabellen.
- **Karten:** **Google Maps JavaScript API** (Karte und Street View) über die offiziellen Schnittstellen, mit Googles
  Logo und Quellenangaben. Nichts wird zwischengespeichert.
- **Schrift:** Exo 2 (SIL OFL), selbst gehostet unter `fonts/` – keine Schrift-CDNs. `supabase-js` liegt lokal unter
  `vendor/`.

```
index.html, 404.html, manifest.webmanifest
css/        Design-Token, Layout, Komponenten, Seiten, Spielansicht
js/         main.js, router.js, auth.js, api.js (rpc), views/, game/, ui/
img/        Logo, Icons (SVG-Sprite), App-Icons
fonts/      Exo 2 (OFL)
vendor/     supabase-js (MIT)
supabase/   Migrationen (SQL) und Edge Function – wird nicht veröffentlicht
```

## Lokal starten

```bash
git clone https://github.com/Scharfzahn/Geoquest.git
cd Geoquest
python3 -m http.server 8080
```

Dann <http://localhost:8080> öffnen. Ein Build ist nicht nötig. Damit die Anmeldung lokal klappt, muss
`http://localhost:8080` in Supabase als Redirect-URL eingetragen sein (siehe unten). Die Schulplaner-Anmeldung kehrt
nur zu der Adresse zurück, die im Schulplaner eingetragen ist (normalerweise die Pages-Adresse).

Das Design-System (Farben, Knöpfe, Komponenten) ist unter `#/styleguide` zu sehen, auch ohne Anmeldung.

## Eigene Instanz einrichten

Alle Werte in `js/config.js` sind öffentlich (sie landen im Browser). **Keine Geheimnisse ins Repository!**
Geheime Schlüssel gehören nur in die Supabase-Einstellungen.

1. **Supabase-Projekt anlegen** und in `js/config.js` die Projekt-URL und den *Publishable Key* eintragen.
2. **Migrationen** aus `supabase/migrations/` der Reihe nach anwenden (SQL-Editor im Dashboard oder
   `supabase db push` mit der Supabase-CLI).
3. **Edge Function** `supabase/functions/schulplaner-login` deployen, ohne JWT-Prüfung:
   `supabase functions deploy schulplaner-login --no-verify-jwt`.
   Secrets (Edge Functions → Secrets): `SCHULPLANER_KEY` (Schlüssel aus dem Schulplaner) und optional
   `ALLOWED_ORIGINS` (kommagetrennt, Standard `https://scharfzahn.github.io`; `localhost` ist immer erlaubt).
4. **Twitch-Anmeldung:** App auf <https://dev.twitch.tv/console> anlegen, als OAuth-Redirect
   `https://<projekt>.supabase.co/auth/v1/callback` eintragen. Client-ID und Secret in Supabase unter
   Authentication → Sign In / Providers → Twitch eintragen.
5. **URL-Konfiguration** (Authentication → URL Configuration): *Site URL* = Pages-Adresse
   (z. B. `https://scharfzahn.github.io/Geoquest/`), als Redirect-URLs `https://scharfzahn.github.io/Geoquest/**`
   und `http://localhost:8080/**`.
   Genauso `supabase/functions/zugang-login` (Anmeldung mit Zugangscode, ohne JWT-Prüfung, ohne Secrets).
   Admins (`profiles.is_admin = true`) vergeben Zugangscodes und geben Twitch-Namen im Profil frei.
6. **Allowlist:** Nur freigeschaltete Twitch-Konten dürfen spielen. Die numerische Twitch-ID eintragen (SQL-Editor):
   ```sql
   insert into allowed_twitch_ids (twitch_id, note) values ('12345678', 'Name zur Erinnerung');
   ```
7. **Schulplaner:** Im Schulplaner unter Verwaltung → Einstellungen die Karte „Geoquest“ einschalten, als
   Rückkehr-Adresse die Pages-Adresse eintragen (Standard `https://scharfzahn.github.io/Geoquest/`), den angezeigten
   Schlüssel als `SCHULPLANER_KEY` in Supabase speichern (Schritt 3).
8. **Google-Maps-Key:** In der Google Cloud Console die *Maps JavaScript API* aktivieren (Abrechnungskonto nötig),
   einen API-Key anlegen, ihn auf **Websites (HTTP-Referrer)** beschränken – `https://scharfzahn.github.io/*`
   und für lokale Tests `http://localhost:8080/*` – und auf die Maps JavaScript API begrenzen. Den Key in
   `js/config.js` bei `googleMapsKey` eintragen. Der Key ist öffentlich sichtbar; geschützt wird er über die
   Referrer-Beschränkung.
9. **GitHub Pages:** Settings → Pages → *Source: GitHub Actions*. Jeder Push auf den Branch `main` veröffentlicht
   die Seite; von Hand geht es im Reiter *Actions* → *Pages* → *Run workflow* (siehe `CLAUDE.md`, Abschnitt
   „Deployment“). Pages für private Repositories braucht einen bezahlten GitHub-Plan.

## Lizenz

Copyright (C) 2026 CraftCode Studios

Geoquest ist freie Software unter der **GNU Affero General Public License, Version 3 oder später**
(`AGPL-3.0-or-later`), siehe [`LICENSE`](LICENSE) und die deutsche Kurzfassung in [`NOTICE.md`](NOTICE.md).
Wer eine veränderte Version weitergibt oder als Webdienst betreibt, muss den Quellcode dieser Version ebenfalls
unter der AGPL bereitstellen. In der Oberfläche steht dafür der Link „Quellcode“.

**Name und Logo** „Geoquest“ sind **nicht** mitlizenziert (AGPL §7): Eigene Instanzen bitte anders nennen und das
Logo nicht verwenden.

## Bestandteile von Dritten

Schrift und Bibliotheken behalten ihre eigenen Lizenzen; Details und Lizenztexte stehen in
[`THIRD_PARTY.md`](THIRD_PARTY.md):

- **Exo 2** (Schrift) – SIL Open Font License 1.1
- **supabase-js** – MIT-Lizenz
- **Google Maps / Street View** – über die offiziellen APIs, es gelten die Nutzungsbedingungen von Google
- Twitch-Glyphe und Schulplaner-Logo auf den Anmelde-Knöpfen – siehe `THIRD_PARTY.md`
