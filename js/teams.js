// Copyright (C) 2026 CraftCode Studios
// SPDX-License-Identifier: AGPL-3.0-or-later
// Geoquest – Teams: Namen, Farben und Wertung (nur Anzeige; gerechnet wird auf dem Server).
//
// settings.teams: 0 = ohne Teams, Party 2–4, Duell 2 (Team-Duell). game_players.team = 1–4.
// Party: settings.team_scoring 'best' (bester Tipp des Teams zählt) oder 'avg' (gerundeter Durchschnitt).
// Team-Duell: Teamwert = bester Tipp; alle Mitglieder eines Teams haben dieselben Lebenspunkte.

import { guessOf } from './game-state.js';

export const TEAMS = [
  { no: 1, name: 'Team Blau', short: 'Blau', color: '#5cc8ff' },
  { no: 2, name: 'Team Rot', short: 'Rot', color: '#ff6b72' },
  { no: 3, name: 'Team Grün', short: 'Grün', color: '#7fd33a' },
  { no: 4, name: 'Team Gelb', short: 'Gelb', color: '#fed843' },
];

export const teamInfo = (no) => TEAMS[(Number(no) || 1) - 1] ?? TEAMS[0];

/** Anzahl Teams laut Einstellungen (0 = ohne Teams). */
export const teamCount = (game) => {
  const n = Number(game?.settings?.teams) || 0;
  return n >= 2 ? Math.min(4, n) : 0;
};
export const hasTeams = (game) => teamCount(game) > 0;
export const scoringAvg = (game) => game?.settings?.team_scoring === 'avg';
export const SCORING_LABEL = { best: 'Bester Tipp zählt', avg: 'Durchschnitt zählt' };

/** Spieler nach Team gruppiert: [{ ...teamInfo, members: [...] }] für alle Teams des Spiels (auch leere). */
export function teamsOf(st) {
  const n = teamCount(st.game);
  return TEAMS.slice(0, n).map((t) => ({ ...t, members: st.players.filter((p) => p.team === t.no) }));
}

export const isActive = (p) => !p.left_at;

/** Teamwert einer aufgelösten Runde (best: höchster Tipp, avg: gerundeter Durchschnitt). */
export function teamRoundValue(st, round, members, avg = scoringAvg(st.game)) {
  if (!members.length) return 0;
  const scores = members.map((p) => guessOf(st, round.id, p.user_id)?.score ?? 0);
  return avg ? Math.round(scores.reduce((a, b) => a + b, 0) / scores.length) : Math.max(...scores);
}

/** Team-Rangliste (Party): Summe der Rundenwerte, wie _finish_game auf dem Server. */
export function teamStandings(st, uptoRoundNo = Infinity) {
  const rounds = st.rounds.filter((r) => r.finished_at && r.round_no <= uptoRoundNo);
  return teamsOf(st)
    .filter((t) => t.members.length)
    .map((t) => {
      const per = rounds.map((r) => teamRoundValue(st, r, t.members));
      return { ...t, per, total: per.reduce((a, b) => a + b, 0) };
    })
    .sort((a, b) => b.total - a.total || a.no - b.no);
}

/** Inline-Stil für Elemente in Teamfarbe. */
export const teamStyle = (no) => `--team:${teamInfo(no).color}`;
