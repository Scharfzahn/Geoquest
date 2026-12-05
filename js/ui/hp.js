// Copyright (C) 2026 CraftCode Studios
// SPDX-License-Identifier: AGPL-3.0-or-later
// Geoquest – HP-Balken (Duell). Markup: siehe .hp-bar in css/components.css.
// Der Balken selbst springt schnell zum neuen Wert, das helle „Geister“-Segment (.hp-bar__ghost)
// bleibt kurz stehen und zieht per CSS-Übergang langsam nach.

import { html, esc, fmtNum, raw } from './dom.js';
import { avatar } from './avatar.js';
import { countUp, replayClass } from './motion.js';

/** HP-Balken als HTML. side: 'left' (eigener Balken) oder 'right' (Gegner, gespiegelt). */
export function hpBar({ name = '', hp = 6000, max = 6000, side = 'left', id = '' } = {}) {
  const pct = Math.max(0, Math.min(100, (hp / max) * 100));
  return html`
    <div class="hp-bar ${side === 'right' ? 'hp-bar--right' : ''}" ${id ? raw(`id="${esc(id)}"`) : ''}
         style="--hp:${pct}" data-hp="${hp}" data-max="${max}" data-state="${stateFor(pct)}">
      ${name ? html`<div class="hp-bar__head"><span class="hp-bar__name">${name}</span></div>` : ''}
      <div class="hp-bar__track" role="progressbar" aria-label="Lebenspunkte ${name}"
           aria-valuemin="0" aria-valuemax="${max}" aria-valuenow="${hp}">
        <div class="hp-bar__ghost"></div>
        <div class="hp-bar__fill"></div>
        <span class="hp-bar__value num">${fmtNum(hp)}</span>
      </div>
    </div>`;
}

function stateFor(pct) {
  if (pct <= 20) return 'low';
  if (pct <= 45) return 'warn';
  return 'ok';
}

/** HP auf einen neuen Wert setzen (mit Ghost-Nachzieher). */
export function setHp(bar, hp, max = Number(bar.dataset.max) || 6000) {
  const from = Number(bar.dataset.hp);
  const pct = Math.max(0, Math.min(100, (hp / max) * 100));
  bar.dataset.hp = String(hp);
  bar.dataset.state = stateFor(pct);
  bar.style.setProperty('--hp', String(pct));
  const track = bar.querySelector('.hp-bar__track');
  track?.setAttribute('aria-valuenow', String(hp));
  const value = bar.querySelector('.hp-bar__value');
  if (value) countUp(value, hp, { from: Number.isFinite(from) ? from : hp, duration: 500 });
}

/** Schaden anzeigen: HP senken, wackeln, rote Zahl aufsteigen lassen. */
export function damage(bar, amount, max) {
  const now = Number(bar.dataset.hp) || 0;
  const next = Math.max(0, now - amount);
  replayClass(bar, 'is-hit');
  const pop = document.createElement('span');
  pop.className = 'hp-damage';
  pop.textContent = '−' + fmtNum(amount);
  bar.appendChild(pop);
  pop.addEventListener('animationend', () => pop.remove(), { once: true });
  setHp(bar, next, max);
  return next;
}

/** Spieler-Kopf für den Duell-Balken (Avatar + Name). */
export function hpPlayer(name, opts = {}) {
  return html`<span class="player">${avatar({ name, size: 'sm', ...opts })}<span class="player__name">${name}</span></span>`;
}
