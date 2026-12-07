// Copyright (C) 2026 CraftCode Studios
// SPDX-License-Identifier: AGPL-3.0-or-later
// Geoquest – Kopfzeile (HUD) der Spielansicht: Runde, Punkte, Rundenleiste, Zeit.

import { html, fmtNum } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { soundToggleMarkup } from '../ui/sound.js';

/** 125000 ms → „2:05“ (aufgerundet, damit „0:00“ erst bei Ablauf erscheint). */
export function fmtClock(ms) {
  const s = Math.max(0, Math.ceil(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

/** Rundenleiste (kompakt). `pts[i]` = Punkte der Runde i+1 (oder null). `doneUpTo`: Runden bis hier sind erledigt. */
export function roundBar({ total, current, doneUpTo, pts = [], compact = true }) {
  return html`
    <ol class="round-bar ${compact ? 'round-bar--compact' : ''}" aria-label="Runden">
      ${Array.from({ length: total }, (_, i) => {
        const no = i + 1;
        const state = no <= doneUpTo ? 'done' : no === current ? 'current' : 'todo';
        return html`<li class="round-bar__step is-${state}" ${state === 'current' ? html`aria-current="step"` : ''}>
          <span class="round-bar__dot">${state === 'done' ? icon('check', { cls: 'icon--sm' }) : no}</span>
          <span class="round-bar__pts">${pts[i] == null ? '' : fmtNum(pts[i])}</span>
        </li>`;
      })}
    </ol>`;
}

/**
 * HUD oben. `timer`: true = Zeitanzeige einbauen. `close`: Knopf zum Verlassen.
 * Linke Seite: Runde + Punkte; Mitte: Rundenleiste (nur bis 10 Runden, nicht auf Handys); rechts: Zeit + Verlassen.
 */
export function hudMarkup({ roundNo, total, score, current, doneUpTo, pts, timer = false }) {
  return html`
    <header class="game__hud">
      <div class="game__hud-side">
        <div class="hud-stat"><span class="hud-stat__label">Runde</span><span class="hud-stat__value" id="hud-round">${total ? `${roundNo} / ${total}` : roundNo}</span></div>
        <div class="hud-stat"><span class="hud-stat__label">Punkte</span><span class="hud-stat__value" id="hud-score">${fmtNum(score)}</span></div>
      </div>
      ${total > 0 && total <= 10 ? html`<div class="game__hud-center">${roundBar({ total, current, doneUpTo, pts })}</div>` : html`<div class="game__hud-center"></div>`}
      <div class="game__hud-side game__hud-side--end">
        ${timer ? html`<span class="timer" id="timer" role="timer" aria-label="Verbleibende Zeit">${icon('clock')}<span id="timer-text">–:––</span></span>` : ''}
        ${soundToggleMarkup('btn btn--ghost btn--icon btn--round game__sound')}
        <button class="btn btn--ghost btn--icon btn--round game__exit" type="button" id="btn-exit" aria-label="Spiel verlassen">${icon('close')}</button>
      </div>
    </header>`;
}
