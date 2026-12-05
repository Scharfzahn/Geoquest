// Copyright (C) 2026 CraftCode Studios
// SPDX-License-Identifier: AGPL-3.0-or-later
// Geoquest – Lobby (Platzhalter, wird in Frontend 4 gebaut)

import { html, render } from '../ui/dom.js';
import { icon } from '../ui/icons.js';

export const title = 'Lobby';

export function mount(root, { params }) {
  render(root, html`
    <div class="container container--narrow page stack stack--lg text-center">
      <span class="eyebrow">Lobby</span>
      <h1 class="h1">Raum <span class="accent">${params.code}</span></h1>
      <div><span class="code-display" aria-label="Raum-Code ${params.code}">${Array.from(params.code).map((c) => html`<span>${c}</span>`)}</span></div>
      <p class="lead">Die Lobby mit Mitspielern in Echtzeit kommt in einem späteren Schritt (Frontend 4).</p>
      <div class="cluster cluster--center"><a class="btn btn--secondary" href="#/">${icon('flag')} Zur Startseite</a></div>
    </div>`);
}
