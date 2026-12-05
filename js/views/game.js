// Copyright (C) 2026 CraftCode Studios
// SPDX-License-Identifier: AGPL-3.0-or-later
// Geoquest – Spielansicht (Platzhalter, wird in Frontend 3 gebaut)

import { html, render } from '../ui/dom.js';
import { icon } from '../ui/icons.js';

export const title = 'Spiel';

export function mount(root, { params }) {
  render(root, html`
    <div class="container container--narrow page stack stack--lg text-center">
      <span class="eyebrow">Spiel</span>
      <h1 class="h1">Runde läuft in <span class="accent">${params.code}</span></h1>
      <p class="lead">Street View, Rate-Karte und Timer kommen in Frontend 3.</p>
      <div class="cluster cluster--center"><a class="btn btn--secondary" href="#/">${icon('flag')} Zur Startseite</a></div>
    </div>`);
}
