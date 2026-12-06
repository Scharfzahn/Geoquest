// Copyright (C) 2026 CraftCode Studios
// SPDX-License-Identifier: AGPL-3.0-or-later
// Geoquest – einheitliche Lade-Anzeige und Meldungs-Karte (Router, Lobby, Spielansicht).

import { html } from './dom.js';
import { icon } from './icons.js';

/** Lade-Anzeige mit hüpfendem Pin, z. B. loaderHtml('Lade Raum …'). */
export function loaderHtml(text = 'Lade …') {
  return html`<div class="loader" role="status"><div class="pin-loader" aria-hidden="true"><span class="pin-loader__pin">${icon('pin')}</span><span class="pin-loader__shadow"></span></div><span>${text}</span></div>`;
}

/**
 * Meldungs-Karte (Fehler, leerer Zustand). `actions`: fertiges html`…` mit Knöpfen.
 * Standard-Knopf „Zur Startseite“ mit `home: true`; „Erneut versuchen“ mit `retry: true` (data-act="retry").
 */
export function messageCard({ icon: ic = 'info', title, text, retry = false, home = true, actions = '' }) {
  return html`
    <div class="card message-card stack" role="${ic === 'alert' ? 'alert' : 'status'}">
      <span class="card__icon card__icon--yellow">${icon(ic, { cls: 'icon--lg' })}</span>
      <h1 class="h2">${title}</h1>
      ${text ? html`<p class="muted">${text}</p>` : ''}
      <div class="cluster cluster--center">
        ${retry ? html`<button class="btn btn--secondary" type="button" data-act="retry">${icon('return')} Erneut versuchen</button>` : ''}
        ${actions}
        ${home ? html`<a class="btn btn--ghost" href="#/">${icon('flag')} Zur Startseite</a>` : ''}
      </div>
    </div>`;
}
