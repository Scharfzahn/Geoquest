// Copyright (C) 2026 CraftCode Studios
// SPDX-License-Identifier: AGPL-3.0-or-later
// Geoquest – Spielstand laden und live halten. Empfehlung aus CLAUDE.md: bei jedem Realtime-Ereignis
// den ganzen (kleinen) Spielstand neu laden, statt einzelne Ereignisse zusammenzusetzen.

import { sb } from './supabase.js';
import { ApiError, friendlyMessage } from './api.js';

/**
 * Lädt Spiel, Mitspieler (mit Namen), Runden und Tipps. Gibt null zurück, wenn es das Spiel nicht gibt
 * oder man nicht dabei ist (die Sicherheitsregeln zeigen Fremden nichts).
 * Tipps der anderen sind erst nach Auflösung der Runde lesbar – das regelt die Datenbank.
 */
export async function fetchGame(code) {
  if (!sb) throw new ApiError(friendlyMessage(null));
  try {
    const { data: game, error } = await sb.from('games').select('*').eq('code', code).maybeSingle();
    if (error) throw error;
    if (!game) return null;
    const [players, rounds, guesses] = await Promise.all([
      sb.from('game_players').select('*, profile:profiles(display_name, avatar_url)').eq('game_id', game.id).order('joined_at'),
      sb.from('rounds').select('*').eq('game_id', game.id).order('round_no'),
      sb.from('guesses').select('*').eq('game_id', game.id),
    ]);
    for (const r of [players, rounds, guesses]) if (r.error) throw r.error;
    return {
      game,
      players: players.data.map((p) => ({ ...p, name: p.profile?.display_name ?? 'Spieler', avatar: p.profile?.avatar_url ?? '' })),
      rounds: rounds.data,
      guesses: guesses.data,
    };
  } catch (err) {
    console.warn('fetchGame:', err);
    throw new ApiError(friendlyMessage(err), err?.code ?? '');
  }
}

/**
 * Bei Änderungen am Spiel `onChange()` aufrufen (leicht gebündelt).
 * `onStatus(ok)` meldet, ob die Echtzeit-Verbindung steht (sonst fragt die Ansicht selbst regelmäßig nach).
 * Gibt eine Funktion zum Beenden zurück.
 */
export function subscribeGame(gameId, onChange, onStatus = () => {}) {
  if (!sb) { onStatus(false); return () => {}; }
  let timer = 0;
  const fire = () => { clearTimeout(timer); timer = setTimeout(onChange, 120); };
  const channel = sb.channel(`game-${gameId}-${Math.random().toString(36).slice(2, 8)}`);
  const tables = [['games', `id=eq.${gameId}`], ['game_players', `game_id=eq.${gameId}`], ['rounds', `game_id=eq.${gameId}`], ['guesses', `game_id=eq.${gameId}`]];
  for (const [table, filter] of tables) {
    channel.on('postgres_changes', { event: '*', schema: 'public', table, filter }, fire);
  }
  // Beim Löschen (z. B. jemand verlässt die Lobby) liefert Supabase keine gefilterten Ereignisse – also ohne Filter lauschen
  // und selbst prüfen, ob es unser Spiel betrifft.
  channel.on('postgres_changes', { event: 'DELETE', schema: 'public', table: 'game_players' }, (payload) => {
    const gid = payload?.old?.game_id;
    if (!gid || gid === gameId) fire();
  });
  channel.subscribe((status) => onStatus(status === 'SUBSCRIBED'));
  return () => { clearTimeout(timer); sb.removeChannel(channel); };
}

// ───────────────────────── Ableitungen ─────────────────────────

export const currentRound = (st) => st.rounds.find((r) => r.round_no === st.game.current_round) ?? null;
export const guessOf = (st, roundId, userId) => st.guesses.find((g) => g.round_id === roundId && g.user_id === userId) ?? null;
export const playerOf = (st, userId) => st.players.find((p) => p.user_id === userId) ?? null;
export const totalRounds = (game) => Number(game.settings?.rounds) || 0; // 0 = unbegrenzt (Duell)
export const MAX_POINTS_PER_ROUND = 5000;

/** Punkte pro Runde (1…n) einer Person, null wenn (noch) keine Runde/Tipp vorhanden ist. */
export function pointsByRound(st, userId) {
  return st.rounds.map((r) => (r.finished_at ? guessOf(st, r.id, userId)?.score ?? 0 : null));
}
