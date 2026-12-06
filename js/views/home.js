// Copyright (C) 2026 CraftCode Studios
// SPDX-License-Identifier: AGPL-3.0-or-later
// Geoquest – Startseite für Angemeldete: Begrüßung, Spielmodi (mit Einstellungen), Raum beitreten.

import { html, render, $ } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { avatar } from '../ui/avatar.js';
import { toast } from '../ui/toast.js';
import { openDialog } from '../ui/dialog.js';
import { navigate } from '../router.js';
import { rpc } from '../api.js';
import { getAuth } from '../auth.js';

export const title = 'Startseite';

const MODES = {
  solo: {
    name: 'Solo', icon: 'pin', tone: '',
    text: 'Allein auf Weltreise: deine Runden, deine Punkte, dein Tempo.',
    detail: 'Du spielst allein. Nach dem Spiel siehst du deine Gesamtpunktzahl.',
    defaults: { rounds: 5, time_limit_s: 0 },
  },
  party: {
    name: 'Party', icon: 'group', tone: 'card__icon--yellow',
    text: 'Mit Freunden im selben Raum – wer liegt am nächsten dran?',
    detail: 'Bis zu 20 Mitspieler treten mit einem Raum-Code bei. Wer die meisten Punkte sammelt, gewinnt.',
    defaults: { rounds: 5, time_limit_s: 120 },
  },
  duel: {
    name: 'Duell', icon: 'swords', tone: 'card__icon--green',
    text: 'Eins gegen eins. Wer schlechter rät, verliert Lebenspunkte.',
    detail: 'Zwei Spieler, je 6.000 Lebenspunkte. Wer schlechter rät, verliert Punkte – und in späteren Runden immer mehr. Es geht weiter, bis jemand bei 0 steht.',
    defaults: { rounds: 0, time_limit_s: 180 },
  },
};

const STORE = (mode) => `geoquest:settings:${mode}`;

function loadSettings(mode) {
  const base = MODES[mode].defaults;
  try {
    const saved = JSON.parse(localStorage.getItem(STORE(mode)) ?? '{}');
    return {
      rounds: Number.isFinite(saved.rounds) && mode !== 'duel' ? Math.min(20, Math.max(1, saved.rounds)) : base.rounds,
      time_limit_s: Number.isFinite(saved.time_limit_s) ? Math.min(600, Math.max(0, saved.time_limit_s)) : base.time_limit_s,
      moving: saved.moving !== false,
      zooming: saved.zooming !== false,
      rotating: saved.rotating !== false,
    };
  } catch { return { ...base, moving: true, zooming: true, rotating: true }; }
}

function saveSettings(mode, s) {
  try { localStorage.setItem(STORE(mode), JSON.stringify(s)); } catch { /* privater Modus o. Ä. */ }
}

/** 0 → „Kein Zeitlimit“, 90 → „1:30 Min“, 30 → „30 Sek“ */
export function fmtTimeLimit(sec) {
  if (!sec) return 'Kein Zeitlimit';
  if (sec < 60) return `${sec} Sek`;
  const m = Math.floor(sec / 60), r = sec % 60;
  return r ? `${m}:${String(r).padStart(2, '0')} Min` : `${m} Min`;
}

const setPct = (range) => range.style.setProperty('--pct', ((range.value - range.min) / (range.max - range.min)) * 100 + '%');

function switchRow(name, label, checked, hint) {
  return html`<label class="switch"><input type="checkbox" role="switch" name="${name}" ${checked ? 'checked' : ''}><span class="switch__track"></span><span>${label}${hint ? html` <span class="field__hint">${hint}</span>` : ''}</span></label>`;
}

function settingsForm(mode, s) {
  const m = MODES[mode];
  return html`
    <form class="stack" id="mode-form" novalidate style="--gap:var(--s-5)">
      <p>${m.detail}</p>
      ${mode !== 'duel' ? html`
        <div class="field">
          <label class="field__label" for="set-rounds">Runden: <span id="set-rounds-v" class="num">${s.rounds}</span></label>
          <input class="range" id="set-rounds" name="rounds" type="range" min="1" max="20" step="1" value="${s.rounds}">
        </div>` : html`<div class="field"><span class="field__label">Runden</span><span class="field__hint">Unbegrenzt – bis ein Spieler keine Lebenspunkte mehr hat.</span></div>`}
      <div class="field">
        <label class="field__label" for="set-time">Zeitlimit pro Runde: <span id="set-time-v" class="num">${fmtTimeLimit(s.time_limit_s)}</span></label>
        <input class="range" id="set-time" name="time_limit_s" type="range" min="0" max="600" step="10" value="${s.time_limit_s}">
      </div>
      <fieldset class="stack stack--sm" style="border:0;padding:0;margin:0;--gap:var(--s-3)">
        <legend class="field__label" style="margin-bottom:var(--s-3)">Das ist erlaubt</legend>
        ${switchRow('moving', 'Bewegen', s.moving)}
        ${switchRow('zooming', 'Zoomen', s.zooming)}
        ${switchRow('rotating', 'Drehen', s.rotating)}
      </fieldset>
      <div class="dialog__actions" style="margin-top:0">
        <button type="button" class="btn btn--ghost" data-close>Abbrechen</button>
        <button type="submit" class="btn btn--success" id="mode-submit">${icon('play')} Raum erstellen</button>
      </div>
    </form>`;
}

async function openModeDialog(mode) {
  const m = MODES[mode];
  const s = loadSettings(mode);
  const dlg = openDialog({
    title: html`<span class="dialog__mode">${icon(m.icon, { cls: 'icon--lg' })} ${m.name}</span>`,
    body: settingsForm(mode, s),
    actions: [],
  });
  const form = $('#mode-form', dlg.el);
  const rounds = $('#set-rounds', dlg.el);
  const time = $('#set-time', dlg.el);
  const sync = () => {
    if (rounds) { $('#set-rounds-v', dlg.el).textContent = rounds.value; setPct(rounds); }
    $('#set-time-v', dlg.el).textContent = fmtTimeLimit(Number(time.value));
    setPct(time);
  };
  rounds?.addEventListener('input', sync);
  time.addEventListener('input', sync);
  sync();

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const fd = new FormData(form);
    const settings = {
      time_limit_s: Number(fd.get('time_limit_s')),
      moving: fd.has('moving'), zooming: fd.has('zooming'), rotating: fd.has('rotating'),
    };
    if (mode !== 'duel') settings.rounds = Number(fd.get('rounds'));
    const btn = $('#mode-submit', dlg.el);
    btn.classList.add('is-loading');
    try {
      const game = await rpc('create_game', { p_mode: mode, p_settings: settings });
      saveSettings(mode, { ...settings, rounds: settings.rounds ?? s.rounds });
      dlg.close(true);
      navigate(`/lobby/${game.code}`);
    } catch (err) {
      btn.classList.remove('is-loading');
      toast.error(err.message, { title: 'Raum konnte nicht erstellt werden' });
    }
  });
}

function joinSection() {
  return html`
    <section class="card card--accent join" aria-labelledby="join-title">
      <div class="join__text">
        <span class="card__icon card__icon--yellow">${icon('group', { cls: 'icon--lg' })}</span>
        <div>
          <h2 class="card__title" id="join-title">Raum beitreten</h2>
          <p class="card__text" style="color:rgba(255,255,255,.8)">Du hast einen Code von einem Freund bekommen? Gib ihn hier ein.</p>
        </div>
      </div>
      <form class="join__form" id="join-form" novalidate>
        <div class="field" id="join-field">
          <label class="field__label" for="join-code">Raum-Code</label>
          <input class="input code-input" id="join-code" type="text" inputmode="text" placeholder="ABC123"
                 autocomplete="off" autocapitalize="characters" spellcheck="false" aria-describedby="join-err">
          <span class="field__error" id="join-err" role="alert" hidden></span>
        </div>
        <button class="btn btn--success btn--lg" type="submit" id="join-submit" disabled>${icon('check')} Beitreten</button>
      </form>
    </section>`;
}

export function mount(root) {
  const { profile } = getAuth();
  const name = profile?.display_name ?? 'Spieler';

  render(root, html`
    <div class="container page stack stack--lg">
      <section class="welcome">
        ${avatar({ name, url: profile?.avatar_url ?? '', size: 'xl', ring: 'yellow' })}
        <div class="welcome__text">
          <span class="eyebrow">Schön, dass du da bist</span>
          <h1 class="h1">Hallo, <span class="accent welcome__name">${name}</span>!</h1>
          <p class="lead">Wohin soll die Reise gehen? Such dir einen Modus aus.</p>
        </div>
      </section>

      <section class="grid grid--3" aria-label="Spielmodi">
        ${Object.entries(MODES).map(([id, m]) => html`
          <button class="card card--interactive mode-card" type="button" data-mode="${id}">
            <span class="card__icon ${m.tone}">${icon(m.icon, { cls: 'icon--lg' })}</span>
            <h2 class="card__title">${m.name}</h2>
            <p class="card__text" style="margin-top:6px">${m.text}</p>
            <span class="mode-card__go">Einstellen &amp; starten ${icon('play', { cls: 'icon--sm' })}</span>
          </button>`)}
      </section>

      ${joinSection()}
    </div>`);

  // Spiel erstellen
  const onClick = (e) => {
    const card = e.target.closest('[data-mode]');
    if (card) openModeDialog(card.dataset.mode);
  };
  root.addEventListener('click', onClick);

  // Beitreten
  const code = $('#join-code', root);
  const submit = $('#join-submit', root);
  const field = $('#join-field', root);
  const err = $('#join-err', root);
  const setError = (msg) => {
    field.classList.toggle('is-invalid', !!msg);
    code.setAttribute('aria-invalid', msg ? 'true' : 'false');
    err.hidden = !msg;
    err.innerHTML = '';
    if (msg) err.append(document.createTextNode(msg));
  };
  code.addEventListener('input', () => {
    code.value = code.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6);
    submit.disabled = code.value.length !== 6;
    setError('');
  });
  $('#join-form', root).addEventListener('submit', async (e) => {
    e.preventDefault();
    if (code.value.length !== 6) { setError('Der Code hat sechs Zeichen (Buchstaben und Zahlen).'); return; }
    submit.classList.add('is-loading');
    try {
      const game = await rpc('join_game', { p_code: code.value });
      navigate(`/lobby/${game.code}`);
    } catch (ex) {
      submit.classList.remove('is-loading');
      setError(ex.message);
      toast.error(ex.message, { title: 'Beitritt nicht möglich' });
    }
  });

  return () => root.removeEventListener('click', onClick);
}
