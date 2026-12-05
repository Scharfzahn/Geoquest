// Copyright (C) 2026 CraftCode Studios
// SPDX-License-Identifier: AGPL-3.0-or-later
// Geoquest – Bewegungs-Helfer (respektieren prefers-reduced-motion)

import { fmtNum } from './dom.js';

const mq = window.matchMedia('(prefers-reduced-motion: reduce)');

/** Will der Nutzer weniger Bewegung? */
export const prefersReducedMotion = () => mq.matches;

/** Auf das nächste gezeichnete Bild warten (damit CSS-Übergänge sicher starten). */
export const nextFrame = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));

const easeOutCubic = (t) => 1 - Math.pow(1 - t, 3);

/** Zahl in einem Element hochzählen. Gibt ein Promise zurück, das am Ende auflöst. */
export function countUp(el, to, { from = 0, duration = 1300, format = fmtNum } = {}) {
  if (el._countRaf) cancelAnimationFrame(el._countRaf);
  if (prefersReducedMotion() || duration <= 0 || from === to) {
    el.textContent = format(to);
    return Promise.resolve();
  }
  return new Promise((resolve) => {
    const t0 = performance.now();
    const step = (now) => {
      const p = Math.min(1, (now - t0) / duration);
      el.textContent = format(from + (to - from) * easeOutCubic(p));
      if (p < 1) el._countRaf = requestAnimationFrame(step);
      else { el._countRaf = 0; resolve(); }
    };
    el._countRaf = requestAnimationFrame(step);
  });
}

/**
 * Punkte-Balken füllen und die Zahl hochzählen.
 * Markup siehe .score-bar in css/components.css (Elemente .score-bar__points / __fill).
 */
export async function animateScore(bar, points, max = 5000) {
  const num = bar.querySelector('.score-bar__points');
  bar.classList.remove('is-full');
  bar.style.setProperty('--value', '0');
  if (num) num.textContent = fmtNum(0);
  await nextFrame();
  bar.style.setProperty('--value', String(Math.max(0, Math.min(1, points / max))));
  if (num) await countUp(num, points, { duration: prefersReducedMotion() ? 0 : 1300 });
  if (points >= max) bar.classList.add('is-full');
}

/** CSS-Animation einer Klasse neu starten. */
export function replayClass(el, cls) {
  el.classList.remove(cls);
  void el.offsetWidth; // Reflow erzwingen
  el.classList.add(cls);
}
