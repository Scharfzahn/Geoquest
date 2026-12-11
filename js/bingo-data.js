// Copyright (C) 2026 CraftCode Studios
// SPDX-License-Identifier: AGPL-3.0-or-later
// Geoquest – Geo-Bingo: Begriffe, Linien und Punkte. Die Datenbank rechnet am Ende selbst (`_bingo_finish`);
// hier steht dieselbe Regel für die Live-Anzeige: 1 Punkt je anerkanntem Begriff + 2 je vollständiger Linie.

/** Vorschläge für zufällige Begriffe (alles, was man in Street View mit etwas Suchen findet). */
export const TERM_POOL = [
  // Verkehr
  'Rollstuhl', 'Kinderwagen', 'Fahrradfahrer', 'Motorrad', 'Roller', 'Traktor', 'Bus', 'Straßenbahn', 'Zug', 'Lastwagen',
  'Krankenwagen', 'Polizeiauto', 'Feuerwehrauto', 'Taxi', 'Müllwagen', 'Wohnmobil', 'Anhänger', 'Boot', 'Schiff',
  'Flugzeug', 'Hubschrauber', 'Reiter auf Pferd', 'Pferdekutsche', 'Tuk-Tuk', 'Rotes Auto', 'Gelbes Auto', 'Oldtimer',
  'Fahrradständer', 'Parkplatz voller Autos', 'Schulbus',
  // Tiere
  'Hund', 'Katze', 'Kuh', 'Schaf', 'Ziege', 'Pferd', 'Esel', 'Kamel', 'Huhn', 'Vogel', 'Elefant', 'Affe', 'Schwan', 'Wildtier',
  // Straße & Gebäude
  'Briefkasten', 'Telefonzelle', 'Ampel', 'Stoppschild', 'Zebrastreifen', 'Kreisverkehr', 'Bahnübergang', 'Brücke', 'Tunnel',
  'Windrad', 'Strommast', 'Kirche', 'Moschee', 'Tempel', 'Burg', 'Leuchtturm', 'Denkmal', 'Brunnen', 'Spielplatz',
  'Fußballtor', 'Tankstelle', 'Supermarkt', 'Bushaltestelle', 'Baustelle', 'Kran', 'Bagger', 'Gerüst', 'Hochhaus',
  'Satellitenschüssel', 'Solaranlage', 'Schaukel', 'Sitzbank', 'Mülleimer', 'Straßenlaterne', 'Schranke', 'Zaun mit Stacheldraht',
  'Treppe', 'Friedhof', 'Schule', 'Café mit Tischen draußen', 'Eisenbahnschienen',
  // Natur & Wetter
  'Palme', 'Kaktus', 'Schnee', 'Regenbogen', 'Berg', 'See', 'Fluss', 'Wasserfall', 'Strand', 'Wald', 'Feld mit Heuballen',
  'Sonnenblumen', 'Pfütze',
  // Menschen & Alltag
  'Person mit Hut', 'Person in Uniform', 'Jogger', 'Person mit Regenschirm', 'Kind', 'Wäscheleine', 'Graffiti', 'Werbeplakat',
  'Flagge', 'Zelt', 'Sonnenschirm', 'Skateboard', 'Gartenzwerg', 'Statue', 'Weihnachtsdeko', 'Schild in fremder Schrift',
];

/** `n` zufällige Begriffe aus dem Vorrat, ohne die in `exclude` (Groß-/Kleinschreibung egal). */
export function randomTerms(n, exclude = []) {
  const taken = new Set(exclude.map((t) => t.toLowerCase()));
  const pool = TERM_POOL.filter((t) => !taken.has(t.toLowerCase()));
  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }
  return pool.slice(0, n);
}

/** Begriffe säubern wie die Datenbank (`_clean_terms`): trimmen, Leerzeichen zusammenfassen, 40 Zeichen, ohne Doppelte. */
export function cleanTerms(list, max = 25) {
  const out = [];
  const seen = new Set();
  for (const raw of list ?? []) {
    const t = String(raw ?? '').trim().replace(/\s+/g, ' ').slice(0, 40);
    const k = t.toLowerCase();
    if (!t || seen.has(k)) continue;
    seen.add(k);
    out.push(t);
    if (out.length >= max) break;
  }
  return out;
}

/** Genau `n` Begriffe: die eigenen (gesäubert) und, wenn welche fehlen, zufällige dazu. */
export function completeTerms(list, n) {
  const own = cleanTerms(list, n);
  return own.length >= n ? own : [...own, ...randomTerms(n - own.length, own)];
}

/** Alle Linien (Reihen, Spalten, zwei Diagonalen) als Listen von Feld-Nummern. */
export function lineIndexes(grid) {
  const lines = [];
  const idx = (r, c) => r * grid + c;
  for (let i = 0; i < grid; i++) {
    lines.push(Array.from({ length: grid }, (_, j) => idx(i, j)));
    lines.push(Array.from({ length: grid }, (_, j) => idx(j, i)));
  }
  lines.push(Array.from({ length: grid }, (_, j) => idx(j, j)));
  lines.push(Array.from({ length: grid }, (_, j) => idx(j, grid - 1 - j)));
  return lines;
}

/** Vollständige Linien bei gegebenen gefundenen Feldern (Set von Nummern). */
export const completedLines = (grid, found) => lineIndexes(grid).filter((line) => line.every((i) => found.has(i)));

/** Punkte: 1 je Begriff + 2 je Linie. */
export const bingoPoints = (grid, found) => found.size + 2 * completedLines(grid, found).length;

export const gridOf = (game) => Number(game?.settings?.grid) || 3;
export const termsOf = (game) => (Array.isArray(game?.settings?.terms) ? game.settings.terms : []);
