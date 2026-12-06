// Copyright (C) 2026 CraftCode Studios
// SPDX-License-Identifier: AGPL-3.0-or-later
// Geoquest – Google Maps JavaScript API: Skript dynamisch nachladen, eigene Marker, Geo-Helfer.
// Es wird nur die offizielle API benutzt (mit Google-Logo und Quellenangaben in Karte/Street View);
// es werden keine Kacheln oder Bilder zwischengespeichert.

import { CONFIG, hasGoogleKey } from './config.js';

/** Fehler mit lesbarer Meldung; `kind` = 'no-key' | 'load' | 'auth'. */
export class MapsError extends Error {
  constructor(message, kind = 'load') {
    super(message);
    this.name = 'MapsError';
    this.kind = kind;
  }
}

// Street View fragt auf iPhone/iPad sonst von selbst nach „Bewegung und Ausrichtung“ (Kreisel/Neigung). Wir brauchen das
// nicht (Blick wird per Finger/Maus gesteuert) – die Anfrage läuft ins Leere, bevor Google sie stellen kann.
for (const name of ['DeviceOrientationEvent', 'DeviceMotionEvent']) {
  const Ev = window[name];
  if (Ev && typeof Ev.requestPermission === 'function') Ev.requestPermission = () => Promise.resolve('denied');
}

let loading = null;
let authFailed = false;

// Google ruft diese globale Funktion auf, wenn der Key abgelehnt wird (falscher Key, Referrer, Abrechnung).
window.gm_authFailure = () => {
  authFailed = true;
  document.dispatchEvent(new CustomEvent('geoquest:maps-auth-failure'));
};
export const mapsAuthFailed = () => authFailed;

/** Lädt die Maps-JavaScript-API genau einmal. Löst mit `google.maps` auf. */
export function loadMaps() {
  if (!hasGoogleKey()) {
    return Promise.reject(new MapsError('Es ist noch kein Google-Maps-Key eingetragen.', 'no-key'));
  }
  if (window.google?.maps?.importLibrary) return ensureLibraries();
  if (loading) return loading;

  loading = new Promise((resolve, reject) => {
    const cb = `__geoquestMapsReady${Date.now()}`;
    window[cb] = () => { delete window[cb]; resolve(); };
    const params = new URLSearchParams({
      key: CONFIG.googleMapsKey.trim(),
      v: 'weekly',
      loading: 'async',
      language: 'de',
      callback: cb,
    });
    const s = document.createElement('script');
    s.src = `https://maps.googleapis.com/maps/api/js?${params}`;
    s.async = true;
    s.onerror = () => {
      loading = null;
      s.remove();
      reject(new MapsError('Google Maps konnte nicht geladen werden. Bitte prüfe deine Verbindung (oder einen Werbeblocker).', 'load'));
    };
    document.head.appendChild(s);
  }).then(ensureLibraries);
  return loading;
}

async function ensureLibraries() {
  await Promise.all([
    google.maps.importLibrary('maps'),
    google.maps.importLibrary('streetView'),
  ]);
  return google.maps;
}

// ───────────────────────── Marker (HTML, mit CSS-Animation) ─────────────────────────

let MarkerClass = null;

/**
 * Marker aus normalem HTML (so lassen sich Pin-Drop & Co. per CSS animieren; kein mapId nötig).
 * `new (htmlMarker())({ map, position, element, zIndex })`
 */
export function htmlMarker() {
  if (MarkerClass) return MarkerClass;
  MarkerClass = class HtmlMarker extends google.maps.OverlayView {
    constructor({ map, position, element, zIndex = 1 }) {
      super();
      this.position = position;
      this.element = element; // innen: darf per CSS animiert werden (z. B. Pin-Drop)
      this.wrapper = document.createElement('div'); // außen: sitzt auf dem Kartenpunkt
      this.wrapper.className = 'map-marker';
      this.wrapper.style.zIndex = String(zIndex);
      this.wrapper.appendChild(element);
      this.setMap(map);
    }
    onAdd() { this.getPanes().overlayMouseTarget.appendChild(this.wrapper); }
    onRemove() { this.wrapper.remove(); }
    draw() {
      const p = this.getProjection()?.fromLatLngToDivPixel(new google.maps.LatLng(this.position));
      if (!p) return;
      this.wrapper.style.left = `${Math.round(p.x)}px`;
      this.wrapper.style.top = `${Math.round(p.y)}px`;
    }
    setPosition(position) { this.position = position; this.draw(); }
    remove() { this.setMap(null); }
  };
  return MarkerClass;
}

// ───────────────────────── Geo-Helfer ─────────────────────────

/** Entfernung in Metern (Haversine, wie in der Datenbank). */
export function distanceM(a, b) {
  const R = 6371008.8;
  const rad = (d) => (d * Math.PI) / 180;
  const h = Math.sin(rad(b.lat - a.lat) / 2) ** 2
    + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(rad(b.lng - a.lng) / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}

const nf1 = new Intl.NumberFormat('de-DE', { maximumFractionDigits: 1 });
const nf0 = new Intl.NumberFormat('de-DE', { maximumFractionDigits: 0 });

/** Entfernung für Menschen: „432 m“, „3,4 km“, „1.234 km“. */
export function fmtDistance(meters) {
  if (meters == null) return '–';
  if (meters < 1000) return `${nf0.format(meters)} m`;
  const km = meters / 1000;
  return `${(km < 10 ? nf1 : nf0).format(km)} km`;
}
