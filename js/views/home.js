// Copyright (C) 2026 CraftCode Studios
// SPDX-License-Identifier: AGPL-3.0-or-later
// Geoquest – Startseite (vorläufig; Login, Spielmodi und Profil folgen in Frontend 2)

import { html, render } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { toast } from '../ui/toast.js';

export const title = 'Startseite';

const MODES = [
  { id: 'solo', name: 'Solo', text: 'Allein auf Weltreise: 5 Runden, deine Punkte, dein Tempo.', icon: 'pin', tone: '' },
  { id: 'party', name: 'Party', text: 'Mit Freunden im selben Raum – wer liegt am nächsten dran?', icon: 'group', tone: 'card__icon--yellow' },
  { id: 'duel', name: 'Duell', text: 'Eins gegen eins. Wer schlechter rät, verliert Lebenspunkte.', icon: 'swords', tone: 'card__icon--green' },
];

export function mount(root) {
  render(root, html`
    <div class="container page stack stack--lg">
      <section class="stack" style="align-items:center;text-align:center;--gap:var(--s-5)">
        <img class="logo-hero" src="img/logo.svg" alt="Geoquest" width="290" height="64" style="width:min(420px,86vw);height:auto">
        <p class="lead" style="max-width:34em">Der Weltentdecker für dich und deine Freunde. Lass dich irgendwo auf der Erde absetzen und finde heraus, wo du bist.</p>
        <div class="cluster cluster--center">
          <button class="btn btn--lg" type="button" data-soon>${icon('play')} Spielen</button>
          <a class="btn btn--lg btn--ghost" href="#/styleguide">${icon('map')} Design-System</a>
        </div>
      </section>

      <section class="grid grid--3">
        ${MODES.map((m) => html`
          <a class="card card--interactive" href="#/" data-soon>
            <span class="card__icon ${m.tone}">${icon(m.icon, { cls: 'icon--lg' })}</span>
            <h2 class="card__title">${m.name}</h2>
            <p class="card__text" style="margin-top:6px">${m.text}</p>
          </a>`)}
      </section>
    </div>`);

  const onClick = (e) => {
    if (!e.target.closest('[data-soon]')) return;
    e.preventDefault();
    toast('Anmeldung und Spielstart kommen in den nächsten Schritten.', { title: 'Noch in Arbeit', type: 'info' });
  };
  root.addEventListener('click', onClick);
  return () => root.removeEventListener('click', onClick);
}
