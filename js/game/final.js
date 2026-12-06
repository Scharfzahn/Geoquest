// Copyright (C) 2026 CraftCode Studios
// SPDX-License-Identifier: AGPL-3.0-or-later
// Geoquest – Endabrechnung: Gesamtpunkte, Rangliste, Punkte je Runde.

import { html, fmtNum, $, $$ } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { avatar } from '../ui/avatar.js';
import { animateScore, countUp, nextFrame } from '../ui/motion.js';
import { roundBar } from './hud.js';
import { MAX_POINTS_PER_ROUND, pointsByRound, totalRounds } from '../game-state.js';

/** Rangliste: nach Gesamtpunkten, bei Gleichstand wer zuerst beigetreten ist (wie die Datenbank). */
export function ranking(st) {
  return [...st.players].sort((a, b) => b.total_score - a.total_score || (a.joined_at < b.joined_at ? -1 : 1));
}

export function finalMarkup(st, meId) {
  const { game } = st;
  const list = ranking(st);
  const me = st.players.find((p) => p.user_id === meId);
  const played = st.rounds.filter((r) => r.finished_at).length;
  const max = Math.max(1, (totalRounds(game) || played) * MAX_POINTS_PER_ROUND);
  const solo = st.players.length === 1;
  const won = game.winner_id === meId;
  const pts = pointsByRound(st, meId);
  const myRank = list.findIndex((p) => p.user_id === meId) + 1;

  return html`
    <div class="game game--final">
      <div class="final">
        <div class="final__card card stack stack--lg">
          <div class="final__head">
            <span class="final__trophy ${won ? 'is-winner' : ''}">${icon('trophy', { cls: 'icon--xl' })}</span>
            <span class="eyebrow">Endabrechnung</span>
            <h1 class="h1">${solo ? 'Geschafft!' : won ? html`Du hast <span class="accent">gewonnen</span>!` : myRank ? `Du bist Platz ${myRank}` : 'Spiel beendet'}</h1>
          </div>

          ${me ? html`
            <div class="score-bar" id="final-bar" data-points="${me.total_score}" data-max="${max}">
              <div class="score-bar__head"><span class="score-bar__points">0</span><span class="score-bar__max">/ ${fmtNum(max)} Punkte</span></div>
              <div class="score-bar__track"><div class="score-bar__fill"></div></div>
              <div class="score-bar__meta"><span>${played} ${played === 1 ? 'Runde' : 'Runden'}</span><span>Ø ${fmtNum(played ? me.total_score / played : 0)} je Runde</span></div>
            </div>` : ''}

          ${played > 0 && played <= 10 ? html`
            <div class="final__rounds">
              <h2 class="h4 muted">Deine Runden</h2>
              ${roundBar({ total: played, current: 0, doneUpTo: played, pts, compact: false })}
            </div>` : ''}

          ${!solo ? html`
            <div class="final__ranking">
              <h2 class="h4 muted">Rangliste</h2>
              <ol class="ranking">
                ${list.map((p, i) => html`
                  <li class="ranking__row ${p.user_id === meId ? 'is-me' : ''}" style="--i:${i}">
                    <span class="ranking__rank">${i === 0 ? icon('crown', { cls: 'icon--sm' }) : i + 1}</span>
                    ${avatar({ name: p.name, url: p.avatar, size: 'sm' })}
                    <span class="ranking__name">${p.name}</span>
                    <span class="ranking__points num" data-points="${p.total_score}">0</span>
                  </li>`)}
              </ol>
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
  $$('.ranking__points', root).forEach((el) => countUp(el, Number(el.dataset.points), { duration: 1100, format: fmtNum }));
}
