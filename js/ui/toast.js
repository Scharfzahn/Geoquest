// Copyright (C) 2026 CraftCode Studios
// SPDX-License-Identifier: AGPL-3.0-or-later
// Geoquest – Toasts (kurze Hinweise oben mittig). toast('Gespeichert', { type: 'success' })

import { html, toEl, $ } from './dom.js';
import { icon } from './icons.js';

const ICONS = { info: 'info', success: 'check', warning: 'alert', error: 'alert' };
const MAX_TOASTS = 4;

function region() {
  let r = $('.toast-region');
  if (!r) {
    r = document.createElement('div');
    r.className = 'toast-region';
    r.setAttribute('aria-live', 'polite');
    r.setAttribute('aria-atomic', 'false');
    document.body.appendChild(r);
  }
  return r;
}

/**
 * Hinweis anzeigen. type: 'info' | 'success' | 'warning' | 'error'.
 * duration in ms (0 = bleibt, bis man ihn schließt). Gibt eine Funktion zum Schließen zurück.
 */
export function toast(message, { type = 'info', title = '', duration = 5000 } = {}) {
  const r = region();
  const node = toEl(html`
    <div class="toast toast--${type} ${duration ? '' : 'is-sticky'}" role="${type === 'error' ? 'alert' : 'status'}"
         style="--duration:${duration}ms">
      <span class="toast__icon">${icon(ICONS[type] ?? 'info')}</span>
      <div class="toast__text">${title ? html`<strong class="toast__title">${title}</strong>` : ''}${message}</div>
      <button type="button" class="btn btn--ghost btn--icon btn--sm btn--round toast__close" aria-label="Hinweis schließen">${icon('close', { cls: 'icon--sm' })}</button>
    </div>`);

  let done = false;
  const dismiss = () => {
    if (done) return;
    done = true;
    node.classList.add('is-leaving');
    const remove = () => node.remove();
    node.addEventListener('animationend', remove, { once: true });
    setTimeout(remove, 400); // Absicherung, falls keine Animation läuft
  };

  node.querySelector('.toast__close').addEventListener('click', dismiss);
  if (duration) {
    // Der Countdown-Streifen (::after) läuft genau so lange wie der Toast; Maus drüber = Pause.
    node.addEventListener('animationend', (e) => {
      if (e.animationName === 'countdown') dismiss();
    });
  }

  r.appendChild(node);
  while (r.children.length > MAX_TOASTS) r.firstElementChild.remove();
  return dismiss;
}

toast.success = (m, o) => toast(m, { ...o, type: 'success' });
toast.error = (m, o) => toast(m, { ...o, type: 'error', duration: o?.duration ?? 8000 });
toast.warning = (m, o) => toast(m, { ...o, type: 'warning' });
toast.info = (m, o) => toast(m, { ...o, type: 'info' });
/** Alle Info-Hinweise schließen (z. B. „Mia ist beigetreten.“ aus der Lobby, wenn das Spiel startet). */
toast.clearInfo = () => document.querySelectorAll('.toast-region .toast--info .toast__close').forEach((b) => b.click());
