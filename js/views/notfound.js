// Copyright (C) 2026 CraftCode Studios
// SPDX-License-Identifier: AGPL-3.0-or-later
// Geoquest – Ansicht für unbekannte Adressen

import { html, render } from '../ui/dom.js';
import { icon } from '../ui/icons.js';

export const title = 'Seite nicht gefunden';

export function mount(root) {
  render(root, html`
    <div class="container container--narrow page text-center stack stack--lg">
      <div class="text-center"><span class="badge badge--purple">Fehler 404</span></div>
      <h1 class="h1">Hier ist nichts. <span class="accent">Gar nichts.</span></h1>
      <p class="lead">Diese Adresse gibt es nicht – vielleicht hast du dich verlaufen. Zum Glück kennen wir den Weg zurück.</p>
      <div class="cluster cluster--center"><a class="btn btn--lg" href="#/">${icon('compass')} Zur Startseite</a></div>
    </div>`);
}
