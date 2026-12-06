// Copyright (C) 2026 CraftCode Studios
// SPDX-License-Identifier: AGPL-3.0-or-later
// Geoquest – Endabrechnung: Gesamtpunkte, Podium (Platz 1–3), Rangliste, Punkte-Verlauf und Tabelle je Runde.

import { html, fmtNum, $, $$ } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { avatar } from '../ui/avatar.js';
import { animateScore, countUp, nextFrame } from '../ui/motion.js';
import { roundBar } from './hud.js';
import { hasTeams } from '../teams.js';
import { teamFinalMarkup, teamFinalTitle, animateTeamFinal } from './teams-ui.js';
import { MAX_POINTS_PER_ROUND, guessOf, pointsByRound, totalRounds } from '../game-state.js';

/** Rangliste: nach Gesamtpunkten, bei Gleichstand wer zuerst beigetreten ist (wie die Datenbank). */
export function ranking(st) {
  return [...st.players].sort((a, b) => b.total_score - a.total_score || (a.joined_at < b.joined_at ? -1 : 1));
}

/** Aufgelöste Runden in der Reihenfolge des Spiels. */
const finishedRounds = (st) => st.rounds.filter((r) => r.finished_at);

/** Punkte je aufgelöster Runde für eine Person (fehlender Tipp = 0). */
function scoresOf(st, userId) {
  return finishedRounds(st).map((r) => guessOf(st, r.id, userId)?.score ?? 0);
}

// ───────────────────────── Podium ─────────────────────────

const PLACE_LABEL = ['1. Platz', '2. Platz', '3. Platz'];

function podium(list, meId) {
  const top = list.slice(0, 3);
  return html`
    <ol class="podium podium--${top.length}" aria-label="Siegerehrung">
      ${top.map((p, i) => html`
        <li class="podium__place podium__place--${i + 1} ${p.user_id === meId ? 'is-me' : ''}" style="--i:${i}">
          <div class="podium__who">
            ${i === 0 ? html`<span class="podium__crown">${icon('crown', { cls: 'icon--lg' })}</span>` : ''}
            ${avatar({ name: p.name, url: p.avatar, size: i === 0 ? 'lg' : 'md', ring: i === 0 ? 'yellow' : '' })}
            <span class="podium__name">${p.name}</span>
            <span class="podium__points num" data-points="${p.total_score}">0</span>
          </div>
          <div class="podium__step"><span class="podium__no">${i + 1}</span><span class="sr-only">${PLACE_LABEL[i]}</span></div>
        </li>`)}
    </ol>`;
}

// ───────────────────────── Verlauf (Liniendiagramm) ─────────────────────────

// Gut unterscheidbare Linienfarben (nach Platz vergeben; Namen und Avatar-Farben können sich ähneln)
const LINE_COLORS = ['#fed843', '#5cc8ff', '#7fd33a', '#ff9a3d', '#ff7ac8', '#b7a2ff', '#ff6b72'];
const PAD = { l: 50, r: 16, t: 14, b: 32 };

function niceMax(v) {
  if (v <= 0) return MAX_POINTS_PER_ROUND;
  const step = v > 40000 ? 10000 : v > 15000 ? 5000 : v > 6000 ? 2500 : 1000;
  return Math.ceil(v / step) * step;
}

/**
 * Liniendiagramm (SVG) über die Runden: `series` = [{ p, pts: [Start, nach R1, nach R2 …] }], eine Linie je Eintrag.
 * Wird auch für den HP-Verlauf im Duell benutzt (js/game/duel.js).
 */
export function lineChart(series, { meId, max, label, desc, colors = LINE_COLORS }) {
  const rounds = Math.max(0, ...series.map((s) => s.pts.length - 1));
  if (rounds < 1) return '';
  // Auf dem Handy schmaler zeichnen, damit die Beschriftung lesbar bleibt
  const compact = window.matchMedia('(max-width: 560px)').matches;
  const W = compact ? 360 : 640, H = compact ? 260 : 280;
  const x = (i) => PAD.l + (i / rounds) * (W - PAD.l - PAD.r);
  const y = (v) => PAD.t + (1 - v / max) * (H - PAD.t - PAD.b);
  const ticks = [0, 0.25, 0.5, 0.75, 1].map((f) => f * max);
  const every = rounds > (compact ? 6 : 12) ? 2 : 1;

  return html`
    <figure class="chart" aria-label="${label}">
      <svg class="chart__svg" viewBox="0 0 ${W} ${H}" role="img" aria-label="${desc}">
        ${ticks.map((t) => html`
          <line class="chart__grid" x1="${PAD.l}" x2="${W - PAD.r}" y1="${y(t)}" y2="${y(t)}"/>
          <text class="chart__tick" x="${PAD.l - 8}" y="${y(t) + 4}" text-anchor="end">${fmtNum(t)}</text>`)}
        ${Array.from({ length: rounds + 1 }, (_, i) => (i === 0 || i % every === 0 || i === rounds)
          ? html`<text class="chart__tick" x="${x(i)}" y="${H - 10}" text-anchor="middle">${i === 0 ? 'Start' : `R${i}`}</text>` : '')}
        ${series.map(({ p, pts }, k) => html`
          <g class="chart__series ${p.user_id === meId ? 'is-me' : ''}" style="--c:${colors[k % colors.length]};--i:${k}">
            <path class="chart__line" pathLength="1" d="${pts.map((v, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)} ${y(v).toFixed(1)}`).join(' ')}"/>
            ${pts.map((v, i) => html`<circle class="chart__dot" cx="${x(i).toFixed(1)}" cy="${y(v).toFixed(1)}" r="${p.user_id === meId ? 4.5 : 3.5}"/>`)}
          </g>`)}
      </svg>
      <figcaption class="chart__legend">
        ${series.map(({ p }, k) => html`<span class="chart__key ${p.user_id === meId ? 'is-me' : ''}" style="--c:${colors[k % colors.length]}"><i></i>${p.name}${p.user_id === meId ? ' (du)' : ''}</span>`)}
      </figcaption>
    </figure>`;
}

/** Gesamtpunkte nach jeder Runde (Start bei 0), eine Linie je Spieler. Zeigt die besten 6 und dich. */
function progressChart(st, list, meId) {
  const shown = list.filter((p, i) => i < 6 || p.user_id === meId);
  const series = shown.map((p) => {
    let sum = 0;
    return { p, pts: [0, ...scoresOf(st, p.user_id).map((s) => (sum += s))] };
  });
  const max = niceMax(Math.max(...series.map((s) => s.pts[s.pts.length - 1])));
  return lineChart(series, {
    meId, max,
    label: 'Punkteverlauf über alle Runden',
    desc: 'Liniendiagramm: Gesamtpunkte der Spieler nach jeder Runde',
  });
}

// ───────────────────────── Tabelle je Runde ─────────────────────────

function roundTable(st, list, meId) {
  const rounds = finishedRounds(st);
  if (!rounds.length) return '';
  const rows = list.map((p) => ({ p, pts: scoresOf(st, p.user_id) }));
  const best = rounds.map((_, i) => Math.max(...rows.map((r) => r.pts[i])));
  return html`
    <div class="table-scroll" tabindex="0" role="region" aria-label="Punkte je Runde (seitlich scrollbar)">
      <table class="round-table">
        <thead><tr><th class="round-table__name" scope="col">Spieler</th>${rounds.map((r) => html`<th scope="col">R${r.round_no}</th>`)}<th scope="col">Summe</th></tr></thead>
        <tbody>
          ${rows.map(({ p, pts }) => html`
            <tr class="${p.user_id === meId ? 'is-me' : ''}">
              <th class="round-table__name" scope="row">${p.name}</th>
              ${pts.map((v, i) => html`<td class="num ${v >= MAX_POINTS_PER_ROUND ? 'is-max' : v === 0 ? 'is-zero' : best[i] === v ? 'is-best' : ''}">${fmtNum(v)}</td>`)}
              <td class="num round-table__sum">${fmtNum(p.total_score)}</td>
            </tr>`)}
        </tbody>
      </table>
    </div>`;
}

// ───────────────────────── Ansicht ─────────────────────────

export function finalMarkup(st, meId) {
  const { game } = st;
  const list = ranking(st);
  const me = st.players.find((p) => p.user_id === meId);
  const played = finishedRounds(st).length;
  const max = Math.max(1, (totalRounds(game) || played) * MAX_POINTS_PER_ROUND);
  const solo = st.players.length === 1;
  const won = game.winner_id === meId;
  const pts = pointsByRound(st, meId);
  const myRank = list.findIndex((p) => p.user_id === meId) + 1;
  const rest = list.slice(3);
  const teams = !solo && hasTeams(game);
  const myTeamWon = teams && game.winner_team != null && me?.team === game.winner_team;

  return html`
    <div class="game game--final">
      <div class="final ${solo ? '' : 'final--wide'}">
        <div class="final__card card stack stack--lg">
          <div class="final__head">
            <span class="final__trophy ${(teams ? myTeamWon : won) ? 'is-winner' : ''}">${icon('trophy', { cls: 'icon--xl' })}</span>
            <span class="eyebrow">Endabrechnung</span>
            <h1 class="h1">${teams ? teamFinalTitle(st, meId) : solo ? 'Geschafft!' : won ? html`Du hast <span class="accent">gewonnen</span>!` : myRank ? `Du bist Platz ${myRank}` : 'Spiel beendet'}</h1>
          </div>

          ${teams ? teamFinalMarkup(st, meId) : ''}
          ${teams ? html`<h2 class="h4 muted text-center">Beste Einzelspieler</h2>` : ''}
          ${!solo ? podium(list, meId) : ''}

          ${me ? html`
            <div class="score-bar" id="final-bar" data-points="${me.total_score}" data-max="${max}">
              <div class="score-bar__head"><span class="score-bar__points">0</span><span class="score-bar__max">/ ${fmtNum(max)} Punkte</span></div>
              <div class="score-bar__track"><div class="score-bar__fill"></div></div>
              <div class="score-bar__meta"><span>${played} ${played === 1 ? 'Runde' : 'Runden'}</span><span>Ø ${fmtNum(played ? me.total_score / played : 0)} je Runde</span></div>
            </div>` : ''}

          ${solo && played > 0 && played <= 10 ? html`
            <div class="final__rounds">
              <h2 class="h4 muted">Deine Runden</h2>
              ${roundBar({ total: played, current: 0, doneUpTo: played, pts, compact: false })}
            </div>` : ''}

          ${!solo && rest.length ? html`
            <div class="final__ranking">
              <h2 class="h4 muted">Weitere Plätze</h2>
              <ol class="ranking" start="4">
                ${rest.map((p, i) => html`
                  <li class="ranking__row ${p.user_id === meId ? 'is-me' : ''}" style="--i:${i}">
                    <span class="ranking__rank">${i + 4}</span>
                    ${avatar({ name: p.name, url: p.avatar, size: 'sm' })}
                    <span class="ranking__name">${p.name}</span>
                    <span class="ranking__points num" data-points="${p.total_score}">0</span>
                  </li>`)}
              </ol>
            </div>` : ''}

          ${!solo && played > 0 ? html`
            <div class="final__progress stack">
              <h2 class="h4 muted">Punkte-Verlauf</h2>
              ${progressChart(st, list, meId)}
              <h2 class="h4 muted">Punkte je Runde</h2>
              ${roundTable(st, list, meId)}
            </div>` : ''}

          <div class="cluster cluster--center">
            <a class="btn btn--lg" href="#/">${icon('flag')} Neues Spiel</a>
          </div>
        </div>
      </div>
    </div>`;
}

/** Zahlen und Balken der Endabrechnung zum Leben erwecken. */
export async function animateFinal(root) {
  await nextFrame();
  const bar = $('#final-bar', root);
  if (bar) animateScore(bar, Number(bar.dataset.points), Number(bar.dataset.max));
  $$('.podium__points', root).forEach((el) => countUp(el, Number(el.dataset.points), { duration: 1400, format: fmtNum }));
  $$('.ranking__points', root).forEach((el) => countUp(el, Number(el.dataset.points), { duration: 1100, format: fmtNum }));
  animateTeamFinal(root);
}
