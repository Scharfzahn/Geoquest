// Copyright (C) 2026 CraftCode Studios
// SPDX-License-Identifier: AGPL-3.0-or-later
// Geoquest – Ortssuche im Browser: zufällige Koordinate → nächstes offizielles Street-View-Panorama.
// Der Server prüft den Ort nicht; er speichert, was der Host/Client ihm schickt (start_game / advance_round).

import { loadMaps, MapsError } from './maps.js';

// Grobe Gebiete mit viel Street-View-Abdeckung: [Gewicht, Süd, West, Nord, Ost, Name].
// Die Lern-Seite (#/lernen, „Wo kann ein Ort vorkommen?“) zeigt genau diese Liste.
// Reine Zufallskoordinaten würden fast immer im Meer oder in der Wüste landen.
export const REGIONS = [
  [10, 36, -9.5, 60, 30, 'Europa (West/Mitte/Süd)'],
  [3, 55, 4, 70, 30, 'Skandinavien'],
  [3, 50, -10.5, 59, 2, 'Großbritannien & Irland'],
  [3, 44, 20, 56, 40, 'Osteuropa & Westrussland'],
  [3, 36, 26, 41, 45, 'Türkei'],
  [8, 26, -124, 48.5, -67, 'USA'],
  [3, 43, -123, 53, -53, 'Kanada (Süden)'],
  [3, 15, -105, 32, -86, 'Mexiko & Mittelamerika'],
  [5, -33, -58, -3, -35, 'Brasilien (Osten/Süden)'],
  [3, -42, -73, -23, -62, 'Argentinien & Chile'],
  [3, -6, -81, 11, -66, 'Kolumbien, Peru, Ecuador'],
  [4, -38, 142, -18, 153.5, 'Australien (Osten)'],
  [1, -46.5, 167, -36.5, 178, 'Neuseeland'],
  [4, 31, 130, 44, 144, 'Japan'],
  [2, 34, 126, 38, 129.5, 'Südkorea'],
  [2, 21.5, 120, 25.2, 122, 'Taiwan'],
  [3, 5, 98, 20, 106, 'Thailand, Malaysia, Kambodscha'],
  [2, -8.5, 105.5, -6, 114.5, 'Indonesien (Java)'],
  [2, 7, 117, 18.5, 126.5, 'Philippinen'],
  [5, 8, 70, 29, 88, 'Indien'],
  [3, -34.5, 18, -23, 32, 'Südafrika'],
  [1, -4.5, 33.5, 4, 42, 'Kenia'],
  [1, 5, -3, 10, 3, 'Westafrika (Ghana)'],
  [1, 30, -9, 36, -2, 'Marokko'],
];
const TOTAL = REGIONS.reduce((s, r) => s + r[0], 0);

export function randomPoint() {
  let pick = Math.random() * TOTAL;
  let region = REGIONS[0];
  for (const r of REGIONS) {
    pick -= r[0];
    if (pick <= 0) { region = r; break; }
  }
  const [, s, w, n, e] = region;
  // Gleichverteilt auf der Kugel (sin der Breite), nicht auf der Karte
  const sinS = Math.sin((s * Math.PI) / 180);
  const sinN = Math.sin((n * Math.PI) / 180);
  const lat = (Math.asin(sinS + Math.random() * (sinN - sinS)) * 180) / Math.PI;
  const lng = w + Math.random() * (e - w);
  return { lat, lng };
}

const round6 = (x) => Math.round(x * 1e6) / 1e6;

/**
 * Sucht einen zufälligen Ort mit offiziellem Street-View-Panorama.
 * Löst mit { lat, lng, pano } auf; wirft MapsError, wenn nach `attempts` Versuchen nichts gefunden wurde.
 * Optional: `sample()` liefert die Suchpunkte (Standard: `randomPoint`), `accept(lat, lng)` lehnt gefundene Orte ab
 * (Geo-Bingo: Länderregel).
 */
export async function findLocation({ attempts = 36, radius = 50000, sample = randomPoint, accept = null } = {}) {
  const maps = await loadMaps();
  const service = new maps.StreetViewService();
  const one = async () => {
    const p = sample();
    if (!p) throw new Error('kein Suchpunkt');
    try {
      const res = await service.getPanorama({
        location: p,
        radius,
        preference: maps.StreetViewPreference.NEAREST,
        source: maps.StreetViewSource.OUTDOOR, // nur offizielle Außenaufnahmen, keine Nutzerfotos
      });
      const data = res?.data;
      const loc = data?.location;
      if (!loc?.pano || !loc.latLng) throw new Error('leer');
      // Nur Orte, von denen aus man sich bewegen kann (sonst klappt „Bewegen“ nicht) und mit Aufnahmen von Google
      if (!data.links?.length) throw new Error('keine Verbindungen');
      if (data.copyright && !/google/i.test(data.copyright)) throw new Error('kein Google-Material');
      const found = { lat: round6(loc.latLng.lat()), lng: round6(loc.latLng.lng()), pano: loc.pano };
      if (accept && !accept(found.lat, found.lng)) throw new Error('Ort nicht erlaubt');
      return found;
    } catch (err) {
      throw err ?? new Error('keine Abdeckung');
    }
  };

  // Je Runde ein paar Anfragen gleichzeitig; die erste Treffer-Antwort gewinnt.
  const PARALLEL = 3;
  for (let i = 0; i < attempts; i += PARALLEL) {
    try {
      return await Promise.any(Array.from({ length: PARALLEL }, one));
    } catch { /* alle ohne Abdeckung: weiter */ }
  }
  throw new MapsError('Es wurde kein passender Ort gefunden. Bitte versuche es noch einmal.', 'load');
}
