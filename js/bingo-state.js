// Copyright (C) 2026 CraftCode Studios
// SPDX-License-Identifier: AGPL-3.0-or-later
// Geoquest – Bingo-Spielstand: Spiel + Mitspieler (game-state.js) plus Bilder („Screenshots“) und eigene Stimmen.
// Eigene Bilder sind immer lesbar, die der anderen erst in der Abstimmung (Sicherheitsregeln der Datenbank).

import { sb } from './supabase.js';
import { ApiError, friendlyMessage } from './api.js';
import { fetchGame } from './game-state.js';

export { subscribeGame } from './game-state.js';

export async function fetchBingo(code) {
  const st = await fetchGame(code);
  if (!st) return null;
  try {
    const [shots, votes] = await Promise.all([
      sb.from('bingo_shots').select('*').eq('game_id', st.game.id),
      sb.from('bingo_votes').select('*').eq('game_id', st.game.id),
    ]);
    for (const r of [shots, votes]) if (r.error) throw r.error;
    return { ...st, shots: shots.data, votes: votes.data };
  } catch (err) {
    console.warn('fetchBingo:', err);
    throw new ApiError(friendlyMessage(err), err?.code ?? '');
  }
}

export const shotsOf = (st, userId) => st.shots.filter((s) => s.user_id === userId);
/** Menge der Feld-Nummern, zu denen es ein Bild gibt. */
export const shotSet = (st, userId) => new Set(shotsOf(st, userId).map((s) => s.term_idx));
/** Nur die anerkannten Bilder (erst nach der Auswertung gesetzt). */
export const acceptedSet = (st, userId) => new Set(shotsOf(st, userId).filter((s) => s.accepted).map((s) => s.term_idx));
