// Copyright (C) 2026 CraftCode Studios
// SPDX-License-Identifier: AGPL-3.0-or-later
// Geoquest – Konfiguration. Alles hier ist öffentlich (läuft im Browser); keine Geheimnisse eintragen.

export const CONFIG = Object.freeze({
  appName: 'Geoquest',

  // Supabase-Projekt „Geoquest“ (eu-central-1). Der Publishable Key darf ins Frontend;
  // geschützt wird über Row Level Security und RPC-Funktionen in der Datenbank.
  supabaseUrl: 'https://wthwrvdvamqlpwsrxrkj.supabase.co',
  supabaseKey: 'sb_publishable_iBXxjOruyoWYxA3KyedDOQ_3dOV-r6S',

  // Google Maps JavaScript API (Street View + Karte). TODO(Noah): Key eintragen und in der
  // Google Cloud Console per HTTP-Referrer auf die Pages-Adresse beschränken.
  googleMapsKey: 'AIzaSyDkyZKdOydGost0Zjy04UYRWlDxIkGYoJk',
  // Optional: Karten-ID (Google Cloud Console → Google Maps Platform → Map Management, Typ JavaScript, Rendering „Vektor“).
  // Mit ID fährt die Kamera in der Ergebnis-Karte stufenlos; leer lassen = Rasterkarte, Zoom in ganzen Stufen.
  googleMapId: 'd012ae68c837927b8fd8f805',

  // Schulplaner (zweiter Login-Weg): Adresse des Raspberry-Pi-Servers.
  schulplanerUrl: 'https://schulplaner.cyou',
  // Name, der im Schulplaner auf der Freigabe-Seite angezeigt wird (?server=...).
  schulplanerServerName: 'Geoquest',

  // AGPL §13: Link „Quellcode“ in Fußzeile und Menü.
  repoUrl: 'https://github.com/Scharfzahn/Geoquest',
  licenseName: 'AGPL-3.0-or-later',
  copyright: '© 2026 CraftCode Studios',
});

/** Ist ein Google-Maps-Key eingetragen? (Spielansicht prüft das, bevor sie Karten lädt.) */
export const hasGoogleKey = () => CONFIG.googleMapsKey.trim().length > 0;
