// Copyright (C) 2026 CraftCode Studios
// SPDX-License-Identifier: AGPL-3.0-or-later
// Geoquest – Dialoge auf Basis von <dialog> (Fokusfalle, Esc, Tastatur inklusive).

import { html, toEl } from './dom.js';
import { icon } from './icons.js';

let counter = 0;

/**
 * Dialog öffnen. Gibt ein Promise mit dem `value` des gedrückten Buttons zurück
 * (null, wenn per Esc, Schließen-Knopf oder Klick daneben geschlossen).
 * body: HTML (html`…`) oder Text. actions: [{ label, value, variant: 'primary'|'success'|'secondary'|'ghost'|'danger', autofocus? }]
 * (leer lassen, wenn der Inhalt eigene Knöpfe mitbringt, z. B. ein Formular).
 * Das Promise hat zusätzlich `.el` (das <dialog>) und `.close(value)` zum Schließen von außen.
 */
export function openDialog({ title, body = '', actions = [{ label: 'OK', value: true, variant: 'primary' }], dismissible = true } = {}) {
  const id = `dlg-${++counter}`;
  const node = toEl(html`
    <dialog class="dialog" aria-labelledby="${id}-t" aria-describedby="${id}-b">
      <div class="dialog__panel">
        ${dismissible ? html`<button type="button" class="btn btn--ghost btn--icon btn--sm btn--round dialog__close" data-close aria-label="Schließen">${icon('close', { cls: 'icon--sm' })}</button>` : ''}
        <h2 class="dialog__title" id="${id}-t">${title}</h2>
        <div class="dialog__body" id="${id}-b">${body}</div>
        ${actions.length ? html`<div class="dialog__actions">
          ${actions.map((a, i) => html`<button type="button" class="btn btn--${a.variant ?? 'primary'}" data-i="${i}" ${a.autofocus ? html`autofocus` : ''}>${a.label}</button>`)}
        </div>` : ''}
      </div>
    </dialog>`);
  document.body.appendChild(node);

  let closeFn = () => {};
  const promise = new Promise((resolve) => {
    let result = null;
    let closing = false;
    const finish = () => {
      if (closing) return;
      closing = true;
      node.classList.add('is-closing');
      const end = () => { node.close(); node.remove(); resolve(result); };
      node.addEventListener('animationend', end, { once: true });
      setTimeout(end, 350); // Absicherung
    };
    node.addEventListener('click', (e) => {
      if (e.target === node && dismissible) return finish(); // Klick auf den Hintergrund
      const closeBtn = e.target.closest('[data-close]');
      if (closeBtn) return finish();
      const btn = e.target.closest('[data-i]');
      if (btn) {
        result = actions[Number(btn.dataset.i)].value ?? null;
        finish();
      }
    });
    node.addEventListener('cancel', (e) => { e.preventDefault(); if (dismissible) finish(); });
    closeFn = (value = null) => { result = value; finish(); };
    node.showModal();
    (node.querySelector('[autofocus]') ?? node.querySelector('.dialog__actions .btn:last-child'))?.focus({ preventScroll: true });
  });
  promise.el = node;
  promise.close = (value) => closeFn(value);
  return promise;
}

/** Bestätigen/Abbrechen. Gibt true/false zurück. */
export async function confirmDialog({ title, message, confirmLabel = 'Bestätigen', cancelLabel = 'Abbrechen', danger = false } = {}) {
  const r = await openDialog({
    title,
    body: html`<p>${message}</p>`,
    actions: [
      // Bei gefährlichen Aktionen (Aufgeben, Runde beenden) liegt der Fokus auf „Abbrechen“
      { label: cancelLabel, value: false, variant: 'ghost', autofocus: danger },
      { label: confirmLabel, value: true, variant: danger ? 'danger' : 'primary' },
    ],
  });
  return r === true;
}

/** Einfacher Hinweis mit einem OK-Knopf. */
export function alertDialog({ title, message, okLabel = 'OK' } = {}) {
  return openDialog({ title, body: html`<p>${message}</p>`, actions: [{ label: okLabel, value: true, variant: 'primary' }] });
}
