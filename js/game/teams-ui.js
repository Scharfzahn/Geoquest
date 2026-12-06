// Copyright (C) 2026 CraftCode Studios
// SPDX-License-Identifier: AGPL-3.0-or-later
// Geoquest – Party mit Teams: Team-Rangliste im Ergebnis einer Runde und in der Endabrechnung.
// Die Werte rechnet js/teams.js genauso wie der Server (_finish_game): je Runde bester Tipp oder Durchschnitt.

import { html, fmtNum, $$ } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { avatar } from '../ui/avatar.js';
import { countUp } from '../ui/motion.js';
import { teamStandings, teamStyle, scoringAvg, SCORING_LABEL, teamInfo } from '../teams.js';

/** Team-Rangliste nach einer Runde: Platz, Team, +Rundenwert, Gesamt (zählt hoch). */
export function teamResultMarkup(st, round, meId) {
  const now = teamStandings(st, round.round_no);
  if (!now.length) return '';
  const before = new Map(teamStandings(st, round.round_no - 1).map((t) => [t.no, t.total]));
  const mine = st.players.find((p) => p.user_id === meId)?.team;
  const label = SCORING_LABEL[scoringAvg(st.game) ? 'avg' : 'best'];
  return html`
    <div class="stack stack--sm team-result" style="--gap:6px">
      <div class="result__list-head"><span>Teams nach Runde ${round.round_no} · ${label}</span><span>Gesamt</span></div>
      <ol class="result__list team-list" aria-label="Team-Rangliste">
        ${now.map((t, i) => html`
          <li class="result__row team-row ${t.no === mine ? 'is-me' : ''}" style="${teamStyle(t.no)}">
            <span class="result__rank num">${i + 1}</span>
            <span class="team-row__dot" aria-hidden="true"></span>
            <span class="result__name team-row__name">${t.name}${t.no === mine ? html` <span class="muted small">(dein Team)</span>` : ''}</span>
            <span class="result__dist team-row__members" aria-label="${t.members.length} Spieler">${t.members.slice(0, 4).map((p) => avatar({ name: p.name, url: p.avatar, size: 'sm' }))}</span>
            <span class="result__pts num">+${fmtNum(t.per[t.per.length - 1] ?? 0)}</span>
            <span class="result__total num" data-from="${before.get(t.no) ?? 0}" data-to="${t.total}">${fmtNum(before.get(t.no) ?? 0)}</span>
          </li>`)}
      </ol>
    </div>`;
}

/** Endabrechnung: Sieger-Team groß, darunter alle Teams mit Gesamtpunkten und Mitgliedern. */
export function teamFinalMarkup(st, meId) {
  const w = st.game.winner_team;
  // Bei Gleichstand entscheidet der Server (games.winner_team) – der steht dann oben
  const list = teamStandings(st).sort((a, b) => b.total - a.total || (a.no === w ? -1 : b.no === w ? 1 : a.no - b.no));
  if (!list.length) return '';
  const mine = st.players.find((p) => p.user_id === meId)?.team;
  const label = SCORING_LABEL[scoringAvg(st.game) ? 'avg' : 'best'];
  return html`
    <div class="team-final stack">
      <h2 class="h4 muted">Teamwertung · ${label}</h2>
      <ol class="team-final__list">
        ${list.map((t, i) => html`
          <li class="team-final__row ${i === 0 ? 'is-winner' : ''} ${t.no === mine ? 'is-me' : ''}" style="${teamStyle(t.no)};--i:${i}">
            <span class="team-final__rank num">${i === 0 ? icon('crown', { cls: 'icon--sm' }) : i + 1}</span>
            <span class="team-final__name">${t.name}${t.no === mine ? html` <span class="muted small">(dein Team)</span>` : ''}</span>
            <span class="team-final__members">${t.members.map((p) => html`<span class="team-final__member">${avatar({ name: p.name, url: p.avatar, size: 'sm' })}<span>${p.name}</span></span>`)}</span>
            <span class="team-final__points num" data-points="${t.total}">0</span>
          </li>`)}
      </ol>
    </div>`;
}

/** Überschrift der Endabrechnung mit Teams. */
export function teamFinalTitle(st, meId) {
  const w = st.game.winner_team ?? teamStandings(st)[0]?.no;
  if (!w) return 'Spiel beendet';
  const mine = st.players.find((p) => p.user_id === meId)?.team;
  return w === mine ? html`Dein Team hat <span class="accent">gewonnen</span>!` : html`<span style="color:${teamInfo(w).color}">${teamInfo(w).name}</span> gewinnt!`;
}

export function animateTeamFinal(root) {
  $$('.team-final__points', root).forEach((el) => countUp(el, Number(el.dataset.points), { duration: 1300, format: fmtNum }));
}
