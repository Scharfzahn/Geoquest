// Copyright (C) 2026 CraftCode Studios
// SPDX-License-Identifier: AGPL-3.0-or-later
// Geoquest – „In welchem Land liegt dieser Punkt?“ ohne Google-Dienst: eigene, vereinfachte Ländergrenzen
// (Natural Earth, gemeinfrei, siehe THIRD_PARTY.md) in js/data/countries.json, erst bei Bedarf geladen (~350 KB).
// Genauigkeit ≈ 2 km an den Grenzen – gut genug für „nur in diesen Ländern suchen“, kein Ersatz für Vermessung.
// Außerdem: `makeCountryRule(settings)` übersetzt die Bingo-Einstellungen (`country_mode`, `countries`) in eine Prüffunktion.

import { countryName, isCountry } from './countries.js';

let shapesPromise = null;
let shapes = null; // [{ code, name, box:[w,s,e,n], rings:[Float32Array,…] }] (Grad)

/** Lädt die Grenzen einmalig. Wirft bei Netzfehler (nächster Aufruf versucht es erneut). */
export function loadCountryShapes() {
  if (shapes) return Promise.resolve(shapes);
  shapesPromise ??= fetch(new URL('./data/countries.json', import.meta.url))
    .then((r) => { if (!r.ok) throw new Error(`HTTP ${r.status}`); return r.json(); })
    .then((data) => {
      const out = [];
      for (const [code, c] of Object.entries(data)) {
        for (const p of c.p) {
          out.push({
            code, box: p.b.map((n) => n / 100),
            rings: p.r.map((flat) => {
              // Differenzen → absolute Längen/Breiten
              const a = new Float32Array(flat.length);
              let x = flat[0], y = flat[1];
              a[0] = x / 100; a[1] = y / 100;
              for (let i = 2; i < flat.length; i += 2) { x += flat[i]; y += flat[i + 1]; a[i] = x / 100; a[i + 1] = y / 100; }
              return a;
            }),
          });
        }
      }
      shapes = out;
      return out;
    })
    .catch((err) => { shapesPromise = null; throw err; });
  return shapesPromise;
}

export const shapesReady = () => !!shapes;

function inRing(ring, lng, lat) {
  let inside = false;
  const n = ring.length;
  for (let i = 0, j = n - 2; i < n; j = i, i += 2) {
    const xi = ring[i], yi = ring[i + 1], xj = ring[j], yj = ring[j + 1];
    if ((yi > lat) !== (yj > lat) && lng < ((xj - xi) * (lat - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

// Erstes Loch-/Ring-Verfahren: Punkt im Außenring und in keinem Loch (gerade/ungerade genügt: Ringe gerade zählen)
function inShape(s, lng, lat) {
  const [w, so, e, n] = s.box;
  if (lng < w || lng > e || lat < so || lat > n) return false;
  let hits = 0;
  for (const r of s.rings) if (inRing(r, lng, lat)) hits++;
  return hits % 2 === 1;
}

function exact(lat, lng) {
  for (const s of shapes) if (inShape(s, lng, lat)) return s.code;
  return null;
}

/**
 * ISO-Code des Landes an dieser Stelle, `null` auf See/unbekannt.
 * Liegt der Punkt knapp neben der vereinfachten Küste, wird in der Nähe (bis ≈ 12 km) weitergesucht.
 * Grenzen müssen vorher geladen sein (`await loadCountryShapes()`), sonst `undefined`.
 */
export function countryAt(lat, lng) {
  if (!shapes) return undefined;
  const hit = exact(lat, lng);
  if (hit) return hit;
  for (const d of [0.04, 0.12]) {
    const k = d / Math.max(0.2, Math.cos((lat * Math.PI) / 180));
    for (const [dy, dx] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]]) {
      const c = exact(lat + dy * d, lng + dx * k);
      if (c) return c;
    }
  }
  return null;
}

/** Zufälliger Punkt in einem der Länder (nach Fläche gewichtet) oder `null`, wenn keins gefunden wurde. */
export function randomPointIn(codes) {
  if (!shapes) return null;
  const set = new Set(codes);
  const parts = shapes.filter((s) => set.has(s.code));
  if (!parts.length) return null;
  const weight = (s) => Math.max(0.01, (s.box[2] - s.box[0]) * (s.box[3] - s.box[1]) * Math.cos((((s.box[1] + s.box[3]) / 2) * Math.PI) / 180));
  const total = parts.reduce((t, s) => t + weight(s), 0);
  for (let tries = 0; tries < 60; tries++) {
    let pick = Math.random() * total;
    let part = parts[0];
    for (const s of parts) { pick -= weight(s); if (pick <= 0) { part = s; break; } }
    const [w, so, e, n] = part.box;
    const lat = so + Math.random() * (n - so);
    const lng = w + Math.random() * (e - w);
    if (inShape(part, lng, lat)) return { lat, lng };
  }
  return null;
}

/** Nur gültige ISO-Codes, ohne Doppelte (für Einstellungen aus Datenbank/Speicher). */
export function cleanCountries(list) {
  return [...new Set((Array.isArray(list) ? list : []).map((c) => String(c).toUpperCase()).filter(isCountry))];
}

/**
 * Länderregel aus den Spiel-Einstellungen.
 * `active` = es gibt eine Einschränkung; `allows(lat, lng)` → true/false (unbekanntes Land: bei „nur“ nein, bei „außer“ ja);
 * `describe()` → Kurztext wie „Nur: Deutschland, Österreich“.
 */
export function makeCountryRule(settings) {
  const mode = settings?.country_mode === 'only' || settings?.country_mode === 'except' ? settings.country_mode : 'off';
  const codes = cleanCountries(settings?.countries);
  const active = mode !== 'off' && codes.length > 0;
  const set = new Set(codes);
  const allowsCode = (code) => (!active ? true : mode === 'only' ? set.has(code) : !set.has(code));
  return {
    active, mode: active ? mode : 'off', codes: active ? codes : [],
    allowsCode,
    allows(lat, lng) {
      if (!active) return true;
      const c = countryAt(lat, lng);
      if (c === undefined) return true; // Grenzen nicht geladen: nicht aussperren
      if (c === null) return mode === 'except';
      return allowsCode(c);
    },
    describe(max = 4) {
      if (!active) return 'Überall';
      const names = codes.map(countryName);
      const shown = names.length > max ? `${names.slice(0, max).join(', ')} + ${names.length - max} weitere` : names.join(', ');
      return `${mode === 'only' ? 'Nur' : 'Nicht'}: ${shown}`;
    },
  };
}
