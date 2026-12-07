// Copyright (C) 2026 CraftCode Studios
// SPDX-License-Identifier: AGPL-3.0-or-later
// Geoquest – Lern-Seite (#/lernen): Grundlagen (Sonne, Fahrseite, Schrift …) und Länder-Steckbriefe mit Fotos.
// Inhalte stehen in js/guide-data.js.

import { html, render, raw, esc, $, $$ } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { BASICS, COUNTRIES } from '../guide-data.js';

export const title = 'Lernen';

/** **fett** → <strong>, alles andere escaped. */
const md = (s) => raw(esc(s).replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>'));

/** Eigene Skizzen (keine Fremdbilder). */
const SKETCH = {
  sun: () => raw(`
    <svg class="guide-sketch" viewBox="0 0 320 170" role="img" aria-label="Skizze: Mittags steht die Sonne auf der Nordhalbkugel im Süden und der Schatten fällt nach Norden; auf der Südhalbkugel umgekehrt">
      <g transform="translate(4 0)">
        <text x="75" y="16" text-anchor="middle" font-size="12" font-weight="800" font-style="italic" fill="#fff">Nordhalbkugel</text>
        <path d="M12 118 Q75 28 138 118" fill="none" stroke="#fed843" stroke-width="1.5" stroke-dasharray="4 4" opacity="0.6"/>
        <circle cx="112" cy="52" r="11" fill="#fed843"/>
        <path d="M6 120h138" stroke="#7fa8ff" stroke-width="2"/>
        <rect x="71" y="96" width="8" height="24" rx="3" fill="#fff"/>
        <circle cx="75" cy="90" r="6" fill="#fff"/>
        <path d="M75 121 L27 121" stroke="#000" stroke-opacity="0.75" stroke-width="5" stroke-linecap="round"/>
        <text x="8" y="138" font-size="11" font-weight="800" fill="#d6d6f5">N</text>
        <text x="136" y="138" font-size="11" font-weight="800" fill="#d6d6f5">S</text>
        <text x="75" y="150" text-anchor="middle" font-size="10" fill="#d6d6f5">Sonne im <tspan font-weight="800" fill="#fed843">Süden</tspan></text><text x="75" y="163" text-anchor="middle" font-size="10" fill="#d6d6f5">Schatten nach Norden</text>
      </g>
      <g transform="translate(166 0)">
        <text x="75" y="16" text-anchor="middle" font-size="12" font-weight="800" font-style="italic" fill="#fff">Südhalbkugel</text>
        <path d="M12 118 Q75 28 138 118" fill="none" stroke="#fed843" stroke-width="1.5" stroke-dasharray="4 4" opacity="0.6"/>
        <circle cx="38" cy="52" r="11" fill="#fed843"/>
        <path d="M6 120h138" stroke="#7fa8ff" stroke-width="2"/>
        <rect x="71" y="96" width="8" height="24" rx="3" fill="#fff"/>
        <circle cx="75" cy="90" r="6" fill="#fff"/>
        <path d="M75 121 L123 121" stroke="#000" stroke-opacity="0.75" stroke-width="5" stroke-linecap="round"/>
        <text x="8" y="138" font-size="11" font-weight="800" fill="#d6d6f5">N</text>
        <text x="136" y="138" font-size="11" font-weight="800" fill="#d6d6f5">S</text>
        <text x="75" y="150" text-anchor="middle" font-size="10" fill="#d6d6f5">Sonne im <tspan font-weight="800" fill="#fed843">Norden</tspan></text><text x="75" y="163" text-anchor="middle" font-size="10" fill="#d6d6f5">Schatten nach Süden</text>
      </g>
      <path d="M160 24v130" stroke="#ffffff" stroke-opacity="0.15"/>
    </svg>`),
};

function figure(img) {
  if (!img) return '';
  return html`
    <figure class="guide-fig">
      <img src="${img.src}" alt="${img.alt}" loading="lazy" decoding="async" width="440" height="759">
      <figcaption><span>${img.caption}</span><small>${img.credit}</small></figcaption>
    </figure>`;
}

function basicCard(b) {
  return html`
    <article class="card guide-basic" id="g-${b.id}">
      <h3 class="card__title guide-basic__title">${icon(b.icon)} ${b.title}</h3>
      <div class="guide-basic__body">
        <ul class="guide-list">${b.points.map((p) => html`<li>${md(p)}</li>`)}</ul>
        ${b.svg && SKETCH[b.svg] ? SKETCH[b.svg]() : ''}
        ${figure(b.img)}
      </div>
    </article>`;
}

function countryCard(c) {
  const search = `${c.name} ${c.code} ${c.region} ${c.lang} ${c.tld} ${c.drive}verkehr ${c.facts.join(" ")}`.replace(/\*\*/g, "").toLowerCase();
  return html`
    <article class="card guide-country" data-search="${search}" data-region="${c.region}">
      <header class="guide-country__head">
        <span class="guide-code" aria-hidden="true">${c.code}</span>
        <div>
          <h3 class="card__title">${c.name}</h3>
          <span class="muted guide-country__region">${c.region}</span>
        </div>
      </header>
      <dl class="guide-meta">
        <div><dt>Fahrseite</dt><dd class="${c.drive === 'links' ? 'is-left' : ''}">${c.drive}</dd></div>
        <div><dt>Domain</dt><dd>${c.tld}</dd></div>
        <div class="guide-meta__wide"><dt>Sprache</dt><dd>${c.lang}</dd></div>
      </dl>
      <ul class="guide-list">${c.facts.map((f) => html`<li>${md(f)}</li>`)}</ul>
      ${c.img ? figure(c.img) : html`<p class="guide-nophoto">${icon('info', { cls: 'icon--sm' })} Foto folgt</p>`}
    </article>`;
}

export function mount(root) {
  const regions = [...new Set(COUNTRIES.map((c) => c.region))];
  render(root, html`
    <div class="container page stack stack--lg guide">
      <header class="stack stack--sm">
        <span class="eyebrow">Besser werden</span>
        <h1 class="h1">Lernen: <span class="accent">Woran erkenne ich das Land?</span></h1>
        <p class="lead">Kleine Hinweise, die in Street View fast immer zu sehen sind. Erst die Grundlagen, dann die Länder.</p>
        <nav class="cluster" aria-label="Abschnitte">
          <a class="btn btn--secondary btn--sm" href="#/lernen" data-jump="g-basics">Grundlagen</a>
          <a class="btn btn--secondary btn--sm" href="#/lernen" data-jump="g-countries">Länder</a>
        </nav>
      </header>

      <section class="stack" aria-labelledby="g-basics">
        <h2 class="h2" id="g-basics" tabindex="-1">Grundlagen</h2>
        <div class="guide-basics">${BASICS.map(basicCard)}</div>
      </section>

      <section class="stack" aria-labelledby="g-countries">
        <h2 class="h2" id="g-countries" tabindex="-1">Länder</h2>
        <div class="guide-filter">
          <label class="sr-only" for="g-search">Land suchen</label>
          <input class="input" id="g-search" type="search" placeholder="Land, Sprache oder Domain suchen …" autocomplete="off">
          <div class="segmented segmented--fit" role="radiogroup" aria-label="Region">
            ${['', ...regions].map((r) => html`<label><input type="radio" name="g-region" value="${r}" ${r ? '' : 'checked'}><span>${r || 'Alle'}</span></label>`)}
          </div>
        </div>
        <div class="guide-countries" id="g-list">${COUNTRIES.map(countryCard)}</div>
        <p class="muted" id="g-empty" hidden>Kein Land gefunden.</p>
      </section>
    </div>`);

  let region = '';
  const filter = () => {
    const q = $('#g-search', root).value.trim().toLowerCase();
    let shown = 0;
    $$('.guide-country', root).forEach((el) => {
      const ok = (!q || el.dataset.search.includes(q)) && (!region || el.dataset.region === region);
      el.hidden = !ok;
      if (ok) shown++;
    });
    $('#g-empty', root).hidden = shown > 0;
  };
  const onInput = (e) => {
    if (e.target.name === 'g-region') region = e.target.value;
    filter();
  };
  const onClick = (e) => {
    const jump = e.target.closest('[data-jump]');
    if (jump) {
      e.preventDefault();
      const t = document.getElementById(jump.dataset.jump);
      t?.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' });
      t?.focus({ preventScroll: true });
    }
  };
  $('.guide-filter', root).addEventListener('input', onInput);
  $('.guide-filter', root).addEventListener('change', onInput);
  root.addEventListener('click', onClick);
  return () => root.removeEventListener('click', onClick);
}
