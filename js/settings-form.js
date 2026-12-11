// Copyright (C) 2026 CraftCode Studios
// SPDX-License-Identifier: AGPL-3.0-or-later
// Geoquest – Spiel-Einstellungen: Formularfelder (Runden, Zeitlimit, Bewegen/Zoomen/Drehen), die Startseite
// (Raum erstellen) und Lobby (Einstellungen ändern) gemeinsam benutzen, dazu Zusammenfassung und Standardwerte.
// Teams: Party „Teams“ Aus/2/3/4 + „Teamwertung“ (bester Tipp / Durchschnitt), Duell „1 gegen 1“ / „Team-Duell“.

import { html, fmtNum } from './ui/dom.js';
import { completeTerms, randomTerms } from './bingo-data.js';
import { icon } from './ui/icons.js';
import { COUNTRIES, CONTINENTS, countryName } from './countries.js';
import { cleanCountries } from './country-lookup.js';

export const MODE_NAME = { solo: 'Solo', party: 'Party', duel: 'Duell', bingo: 'Bingo' };

/** Standardwerte je Modus (Duell: Runden unbegrenzt, 0). */
export const DEFAULTS = {
  solo: { rounds: 5, time_limit_s: 0 },
  party: { rounds: 5, time_limit_s: 120, teams: 0, team_scoring: 'best' },
  duel: { rounds: 0, time_limit_s: 180, start_hp: 6000, teams: 0 },
  bingo: { grid: 3, time_limit_s: 1200, terms: [], country_mode: 'off', countries: [], max_per_country: 0 },
};

/** 0 → „Kein Zeitlimit“, 90 → „1:30 Min“, 30 → „30 Sek“ */
export function fmtTimeLimit(sec) {
  if (!sec) return 'Kein Zeitlimit';
  if (sec < 60) return `${sec} Sek`;
  const m = Math.floor(sec / 60), r = sec % 60;
  return r ? `${m}:${String(r).padStart(2, '0')} Min` : `${m} Min`;
}

/** Länderregel: `country_mode` 'off' | 'only' (nur diese Länder) | 'except' (alle außer diesen), ohne Länder = 'off'. */
export function normalizeCountries(saved = {}) {
  const countries = cleanCountries(saved.countries);
  const mode = (saved.country_mode === 'only' || saved.country_mode === 'except') && countries.length ? saved.country_mode : 'off';
  return { country_mode: mode, countries: mode === 'off' ? [] : countries };
}

/** Einstellungen aus einer beliebigen Quelle (localStorage, Datenbank) auf gültige Werte bringen. */
export function normalizeSettings(mode, saved = {}) {
  const base = DEFAULTS[mode];
  if (mode === 'bingo') {
    const grid = [3, 4, 5].includes(Number(saved.grid)) ? Number(saved.grid) : base.grid;
    const tl = Number(saved.time_limit_s);
    return {
      grid,
      time_limit_s: Number.isFinite(tl) ? (tl <= 0 ? 0 : Math.min(7200, Math.max(300, Math.round(tl / 300) * 300))) : base.time_limit_s,
      terms: completeTerms(Array.isArray(saved.terms) ? saved.terms : [], grid * grid),
      ...normalizeCountries(saved),
      max_per_country: Number.isInteger(Number(saved.max_per_country)) ? Math.min(25, Math.max(0, Number(saved.max_per_country))) : 0,
    };
  }
  return {
    rounds: Number.isFinite(saved.rounds) && mode !== 'duel' ? Math.min(20, Math.max(1, saved.rounds)) : base.rounds,
    time_limit_s: Number.isFinite(saved.time_limit_s) ? Math.min(600, Math.max(0, saved.time_limit_s)) : base.time_limit_s,
    moving: saved.moving !== false,
    zooming: saved.zooming !== false,
    rotating: saved.rotating !== false,
    // Lebenspunkte gibt es nur im Duell (1.000–20.000, in 500er-Schritten im Regler)
    ...(mode === 'party' ? {
      teams: [2, 3, 4].includes(Number(saved.teams)) ? Number(saved.teams) : 0,
      team_scoring: saved.team_scoring === 'avg' ? 'avg' : 'best',
    } : {}),
    ...(mode === 'duel' ? { teams: Number(saved.teams) >= 2 ? 2 : 0 } : {}),
    ...(mode === 'duel' ? { start_hp: Number.isFinite(saved.start_hp) ? Math.min(20000, Math.max(1000, Math.round(saved.start_hp / 100) * 100)) : base.start_hp } : {}),
  };
}

const setPct = (range) => range.style.setProperty('--pct', ((range.value - range.min) / (range.max - range.min)) * 100 + '%');

function segmented(name, label, options, value, hint = '') {
  return html`
    <div class="field">
      <span class="field__label" id="lbl-${name}">${label}</span>
      <div class="segmented segmented--fit" role="radiogroup" aria-labelledby="lbl-${name}">
        ${options.map(([v, text]) => html`<label><input type="radio" name="${name}" value="${v}" ${String(v) === String(value) ? 'checked' : ''}><span>${text}</span></label>`)}
      </div>
      ${hint ? html`<span class="field__hint" data-hint="${name}">${hint}</span>` : ''}
    </div>`;
}

const SCORING_HINT = {
  best: 'Pro Runde zählt der beste Tipp jedes Teams. Gut für Teams mit einem Experten.',
  avg: 'Pro Runde zählt der Durchschnitt aller Tipps im Team. Jeder Tipp ist wichtig.',
};

/** Team-Felder (Party: Anzahl + Wertung, Duell: 1 gegen 1 / Team-Duell). */
function teamFields(mode, s) {
  if (mode === 'party') {
    return html`
      ${segmented('teams', 'Teams', [[0, 'Aus'], [2, '2 Teams'], [3, '3'], [4, '4']], s.teams,
        'Jeder tippt selbst, die Punkte zählen fürs Team. Einteilen könnt ihr euch in der Lobby.')}
      <div data-scoring ${s.teams ? '' : html`hidden`}>
        ${segmented('team_scoring', 'Teamwertung', [['best', 'Bester Tipp'], ['avg', 'Durchschnitt']], s.team_scoring, SCORING_HINT[s.team_scoring])}
      </div>`;
  }
  if (mode === 'duel') {
    return segmented('teams', 'Spielart', [[0, '1 gegen 1'], [2, 'Team-Duell']], s.teams,
      'Team-Duell: zwei Teams (bis zu 8 Spieler) teilen sich die Lebenspunkte. Pro Runde zählt der beste Tipp im Team.');
  }
  return '';
}

function switchRow(name, label, checked) {
  return html`<label class="switch"><input type="checkbox" role="switch" name="${name}" ${checked ? 'checked' : ''}><span class="switch__track"></span><span>${label}</span></label>`;
}

/** Die Felder selbst (ohne <form> und Knöpfe). `id` trennt die Element-IDs, falls zwei Formulare existieren. */
export function settingsFields(mode, s) {
  if (mode === 'bingo') return bingoFields(s);
  return html`
    ${teamFields(mode, s)}
    ${mode !== 'duel' ? html`
      <div class="field">
        <label class="field__label" for="set-rounds">Runden: <span id="set-rounds-v" class="num">${s.rounds}</span></label>
        <input class="range" id="set-rounds" name="rounds" type="range" min="1" max="20" step="1" value="${s.rounds}">
      </div>` : html`<div class="field"><span class="field__label">Runden</span><span class="field__hint">Unbegrenzt – bis ein Spieler keine Lebenspunkte mehr hat.</span></div>`}
    ${mode === 'duel' ? html`
      <div class="field">
        <label class="field__label" for="set-hp">Lebenspunkte: <span id="set-hp-v" class="num">${fmtNum(s.start_hp)}</span></label>
        <input class="range" id="set-hp" name="start_hp" type="range" min="1000" max="20000" step="500" value="${s.start_hp}">
        <span class="field__hint">So viele Lebenspunkte hat jeder am Anfang. Wer bei 0 steht, verliert.</span>
      </div>` : ''}
    <div class="field">
      <label class="field__label" for="set-time">Zeitlimit pro Runde: <span id="set-time-v" class="num">${fmtTimeLimit(s.time_limit_s)}</span></label>
      <input class="range" id="set-time" name="time_limit_s" type="range" min="0" max="600" step="10" value="${s.time_limit_s}">
    </div>
    <fieldset class="stack stack--sm" style="border:0;padding:0;margin:0;--gap:var(--s-3)">
      <legend class="field__label" style="margin-bottom:var(--s-3)">Das ist erlaubt</legend>
      ${switchRow('moving', 'Bewegen', s.moving)}
      ${switchRow('zooming', 'Zoomen', s.zooming)}
      ${switchRow('rotating', 'Drehen', s.rotating)}
    </fieldset>`;
}

// ───────────────────────── Bingo ─────────────────────────

const lines = (text) => String(text ?? '').split(/\r?\n/);

function bingoFields(s) {
  const n = s.grid * s.grid;
  return html`
    <div id="set-bingo" class="stack" style="--gap:var(--s-5)">
      ${segmented('grid', 'Feldgröße', [[3, '3 × 3'], [4, '4 × 4'], [5, '5 × 5']], s.grid,
        'So viele Begriffe müssen gefunden werden. Eine volle Reihe, Spalte oder Diagonale gibt Bonuspunkte.')}
      <div class="field">
        <label class="field__label" for="set-minutes">Suchzeit: <span id="set-minutes-v" class="num">${fmtTimeLimit(s.time_limit_s)}</span></label>
        <input class="range" id="set-minutes" name="minutes" type="range" min="0" max="120" step="5" value="${Math.round(s.time_limit_s / 60)}">
        <span class="field__hint">So lange dürfen alle Street View durchsuchen. Ganz links: kein Zeitlimit (der Host beendet die Suche).</span>
      </div>
      <div class="field">
        <div class="cluster cluster--between">
          <label class="field__label" for="set-terms">Begriffe (einer pro Zeile): <span id="set-terms-n" class="num">${s.terms.length} / ${n}</span></label>
          <button type="button" class="btn btn--secondary btn--sm" id="set-dice">${icon('return', { cls: 'icon--sm' })} Neu würfeln</button>
        </div>
        <textarea class="input textarea" id="set-terms" name="terms" rows="${Math.min(12, Math.max(6, n))}" spellcheck="false" autocomplete="off">${s.terms.join('\n')}</textarea>
        <span class="field__hint">Fehlende Begriffe werden beim Speichern zufällig ergänzt, doppelte entfernt.</span>
      </div>
      ${countryFields(s)}
      ${segmented('max_per_country', 'Bilder pro Land', [...new Set([0, 1, 2, 3, 5, s.max_per_country ?? 0])].sort((a, b) => a - b).map((n) => [n, n === 0 ? 'Unbegrenzt' : String(n)]), s.max_per_country ?? 0,
        'So viele deiner Bilder dürfen aus demselben Land sein (z. B. 3 × Deutschland). Danach musst du erst eins löschen.')}
    </div>`;
}

const MODE_HINT = {
  off: 'Gesucht wird überall auf der Welt.',
  only: 'Bilder zählen nur aus den gewählten Ländern. Achtung: Nicht jeder Begriff kommt in jedem Land vor – wähle Begriffe, die dort zu finden sind.',
  except: 'In den gewählten Ländern darf nicht gesucht werden (die Karte lässt dich dort nicht hinein).',
};

function countryFields(s) {
  const mode = s.country_mode ?? 'off';
  return html`
    <fieldset class="field country-pick" id="set-country" data-mode="${mode}">
      ${segmented('country_mode', 'Länder', [['off', 'Überall'], ['only', 'Nur diese'], ['except', 'Außer diese']], mode, MODE_HINT[mode])}
      <div class="country-pick__body" data-country-body ${mode === 'off' ? html`hidden` : ''}>
        <input type="hidden" name="countries" value="${(s.countries ?? []).join(',')}">
        <div class="country-pick__chips" id="set-country-chips" aria-live="polite"></div>
        <div class="country-pick__presets" role="group" aria-label="Ganze Erdteile hinzufügen">
          ${CONTINENTS.map(([k, n]) => html`<button type="button" class="btn btn--secondary btn--sm" data-continent="${k}">+ ${n}</button>`)}
          <button type="button" class="btn btn--ghost btn--sm" data-country-clear>Leeren</button>
        </div>
        <input class="input" type="search" id="set-country-q" placeholder="Land suchen …" autocomplete="off" aria-label="Land suchen" enterkeyhint="search">
        <div class="country-pick__list" id="set-country-list" role="group" aria-label="Länder">
          ${COUNTRIES.map(([c, n]) => html`<label class="country-opt" data-name="${n.toLowerCase()}"><input type="checkbox" value="${c}"><span>${n}</span></label>`)}
        </div>
      </div>
    </fieldset>`;
}

function bindCountryFields(form) {
  const root = form.querySelector('#set-country');
  const hidden = root.querySelector('input[name="countries"]');
  const chips = root.querySelector('#set-country-chips');
  const body = root.querySelector('[data-country-body]');
  const list = root.querySelector('#set-country-list');
  const q = root.querySelector('#set-country-q');
  const selected = new Set(cleanCountries(hidden.value.split(',')));
  const mode = () => new FormData(form).get('country_mode') || 'off';
  const paint = () => {
    hidden.value = [...selected].join(',');
    for (const cb of list.querySelectorAll('input')) cb.checked = selected.has(cb.value);
    chips.replaceChildren(...[...selected].map((c) => {
      const b = document.createElement('button');
      b.type = 'button'; b.className = 'country-chip'; b.dataset.remove = c;
      b.setAttribute('aria-label', `${countryName(c)} entfernen`);
      b.textContent = countryName(c) + ' ×';
      return b;
    }));
    const m = mode();
    root.dataset.mode = m;
    body.hidden = m === 'off';
    const hint = root.querySelector('[data-hint="country_mode"]');
    if (hint) hint.textContent = m !== 'off' && !selected.size ? 'Wähle mindestens ein Land – ohne Land gilt keine Einschränkung.' : MODE_HINT[m];
  };
  const onChange = (e) => {
    if (e.target.name === 'country_mode') { paint(); return; }
    if (e.target.matches('#set-country-list input')) { e.target.checked ? selected.add(e.target.value) : selected.delete(e.target.value); paint(); }
  };
  const onClick = (e) => {
    const rm = e.target.closest('[data-remove]');
    if (rm) { selected.delete(rm.dataset.remove); paint(); return; }
    const cont = e.target.closest('[data-continent]');
    if (cont) { for (const [c, , k] of COUNTRIES) if (k === cont.dataset.continent) selected.add(c); paint(); return; }
    if (e.target.closest('[data-country-clear]')) { selected.clear(); paint(); }
  };
  const onSearch = () => {
    const t = q.value.trim().toLowerCase();
    for (const l of list.children) l.hidden = !!t && !l.dataset.name.includes(t);
  };
  const onKey = (e) => { if (e.key === 'Enter' && e.target === q) e.preventDefault(); };
  form.addEventListener('change', onChange);
  root.addEventListener('click', onClick);
  q.addEventListener('input', onSearch);
  q.addEventListener('keydown', onKey);
  paint();
  return () => {
    form.removeEventListener('change', onChange);
    root.removeEventListener('click', onClick);
    q.removeEventListener('input', onSearch);
    q.removeEventListener('keydown', onKey);
  };
}

function bindBingoFields(form) {
  const time = form.querySelector('#set-minutes');
  const ta = form.querySelector('#set-terms');
  const count = form.querySelector('#set-terms-n');
  const grid = () => Number(new FormData(form).get('grid')) || 3;
  const sync = () => {
    form.querySelector('#set-minutes-v').textContent = fmtTimeLimit(Number(time.value) * 60);
    setPct(time);
    const n = grid() ** 2;
    const have = lines(ta.value).map((l) => l.trim()).filter(Boolean).length;
    count.textContent = `${have} / ${n}`;
  };
  const resize = () => {
    // Feldgröße geändert: Liste auf die neue Zahl bringen (Überschuss abschneiden, Fehlendes würfeln)
    const n = grid() ** 2;
    const own = lines(ta.value).map((l) => l.trim()).filter(Boolean);
    ta.value = completeTerms(own.slice(0, n), n).join('\n');
    ta.rows = Math.min(12, Math.max(6, n));
    sync();
  };
  const dice = () => { ta.value = randomTerms(grid() ** 2).join('\n'); sync(); };
  time.addEventListener('input', sync);
  ta.addEventListener('input', sync);
  form.querySelector('#set-dice').addEventListener('click', dice);
  const onChange = (e) => { if (e.target.name === 'grid') resize(); };
  form.addEventListener('change', onChange);
  const unbindCountries = bindCountryFields(form);
  sync();
  return () => {
    time.removeEventListener('input', sync);
    ta.removeEventListener('input', sync);
    form.removeEventListener('change', onChange);
    unbindCountries();
  };
}

/** Regler im Formular mit ihren Anzeigen verbinden (Wert und Füllstand). Gibt eine Aufräum-Funktion zurück. */
export function bindSettingsFields(form) {
  if (form.querySelector('#set-bingo')) return bindBingoFields(form);
  const rounds = form.querySelector('#set-rounds');
  const time = form.querySelector('#set-time');
  const hp = form.querySelector('#set-hp');
  const sync = () => {
    if (hp) { form.querySelector('#set-hp-v').textContent = fmtNum(hp.value); setPct(hp); }
    if (rounds) { form.querySelector('#set-rounds-v').textContent = rounds.value; setPct(rounds); }
    form.querySelector('#set-time-v').textContent = fmtTimeLimit(Number(time.value));
    setPct(time);
  };
  for (const el of [rounds, time, hp]) el?.addEventListener('input', sync);
  // Teams: Wertung nur zeigen, wenn Teams an sind; Hinweis zur Wertung wechselt mit
  const onTeams = () => {
    const box = form.querySelector('[data-scoring]');
    if (box) box.hidden = !Number(new FormData(form).get('teams'));
    const hint = form.querySelector('[data-hint="team_scoring"]');
    const sc = new FormData(form).get('team_scoring');
    if (hint && sc) hint.textContent = SCORING_HINT[sc];
  };
  form.addEventListener('change', onTeams);
  sync();
  return () => {
    for (const el of [rounds, time, hp]) el?.removeEventListener('input', sync);
    form.removeEventListener('change', onTeams);
  };
}

/** Werte aus dem Formular lesen (so, wie `create_game` / `update_settings` sie erwarten; Duell ohne `rounds`). */
export function readSettings(form, mode) {
  const fd = new FormData(form);
  if (mode === 'bingo') {
    const grid = [3, 4, 5].includes(Number(fd.get('grid'))) ? Number(fd.get('grid')) : 3;
    return {
      grid, time_limit_s: Math.round(Number(fd.get('minutes')) * 60), terms: completeTerms(lines(fd.get('terms')), grid * grid),
      ...normalizeCountries({ country_mode: fd.get('country_mode'), countries: String(fd.get('countries') ?? '').split(',') }),
      max_per_country: Math.min(25, Math.max(0, Math.round(Number(fd.get('max_per_country')) || 0))),
    };
  }
  const settings = {
    time_limit_s: Number(fd.get('time_limit_s')),
    moving: fd.has('moving'), zooming: fd.has('zooming'), rotating: fd.has('rotating'),
  };
  if (mode !== 'duel') settings.rounds = Number(fd.get('rounds'));
  else settings.start_hp = Number(fd.get('start_hp'));
  if (mode === 'party') {
    settings.teams = Number(fd.get('teams')) || 0;
    settings.team_scoring = fd.get('team_scoring') === 'avg' ? 'avg' : 'best';
  }
  if (mode === 'duel') settings.teams = Number(fd.get('teams')) ? 2 : 0;
  return settings;
}
