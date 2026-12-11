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
import { DEFAULTS, normalizeSettings, settingsFields, bindSettingsFields, readSettings } from '../settings-form.js';

export const title = 'Startseite';

const MODES = {
  solo: {
    name: 'Solo', icon: 'pin', tone: '',
    text: 'Allein auf Weltreise: deine Runden, deine Punkte, dein Tempo.',
    detail: 'Du spielst allein. Nach dem Spiel siehst du deine Gesamtpunktzahl.',
  },
  party: {
    name: 'Party', icon: 'group', tone: 'card__icon--yellow',
    text: 'Mit Freunden im selben Raum – jeder für sich oder in Teams.',
    detail: 'Bis zu 20 Mitspieler treten mit einem Raum-Code bei. Wer die meisten Punkte sammelt, gewinnt – allein oder als Team.',
  },
  duel: {
    name: 'Duell', icon: 'swords', tone: 'card__icon--green',
    text: 'Eins gegen eins oder Team gegen Team. Wer schlechter rät, verliert Lebenspunkte.',
    detail: 'Zwei Seiten mit gleich vielen Lebenspunkten (einstellbar). Wer schlechter rät, verliert Punkte – und in späteren Runden immer mehr. Es geht weiter, bis eine Seite bei 0 steht.',
  },
  bingo: {
    name: 'Geo-Bingo', icon: 'grid', tone: 'card__icon--pink',
    text: 'Alle durchsuchen Street View nach denselben Begriffen – Screenshot, abstimmen, Bingo!',
    detail: 'Ihr legt vorher Begriffe fest (z. B. „Rollstuhl“). Dann sucht ihr frei auf der ganzen Welt nach passenden Bildern und macht einen Screenshot. Am Ende stimmen alle ab, ob jedes Bild zählt. Bis zu 12 Mitspieler.',
  },
};

const STORE = (mode) => `geoquest:settings:${mode}`;

function loadSettings(mode) {
  try {
    return normalizeSettings(mode, JSON.parse(localStorage.getItem(STORE(mode)) ?? '{}'));
  } catch { return normalizeSettings(mode, DEFAULTS[mode]); }
}

function saveSettings(mode, s) {
  if (mode === 'bingo') s = { grid: s.grid, time_limit_s: s.time_limit_s }; // neue Begriffe bei jedem Spiel
  try { localStorage.setItem(STORE(mode), JSON.stringify(s)); } catch { /* privater Modus o. Ä. */ }
}

function settingsForm(mode, s) {
  const m = MODES[mode];
  return html`
    <form class="stack" id="mode-form" novalidate style="--gap:var(--s-5)">
      <p>${m.detail}</p>
      ${settingsFields(mode, s)}
      <div class="dialog__actions" style="margin-top:0">
        <button type="button" class="btn btn--ghost" data-close>Abbrechen</button>
        <button type="submit" class="btn btn--success" id="mode-submit">${icon('play')} ${mode === 'solo' ? 'Los geht’s' : 'Raum erstellen'}</button>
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
  bindSettingsFields(form);

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const settings = readSettings(form, mode);
    const btn = $('#mode-submit', dlg.el);
    btn.classList.add('is-loading');
    try {
      const game = await rpc('create_game', { p_mode: mode, p_settings: settings });
      saveSettings(mode, { ...settings, rounds: settings.rounds ?? s.rounds });
      dlg.close(true);
      navigate(`/lobby/${game.code}`);
    } catch (err) {
      btn.classList.remove('is-loading');
      toast.error(err.message, { title: mode === 'solo' ? 'Spiel konnte nicht erstellt werden' : 'Raum konnte nicht erstellt werden' });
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
          <input class="input code-input" id="join-code" type="text" inputmode="text" placeholder="ABC123" maxlength="6"
                 autocomplete="off" autocapitalize="characters" autocorrect="off" spellcheck="false" enterkeyhint="go" aria-describedby="join-err">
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

      <section class="grid grid--4" aria-label="Spielmodi">
        ${Object.entries(MODES).map(([id, m]) => html`
          <button class="card card--interactive mode-card" type="button" data-mode="${id}">
            <span class="card__icon ${m.tone}">${icon(m.icon, { cls: 'icon--lg' })}</span>
            <h2 class="card__title">${m.name}</h2>
            <p class="card__text" style="margin-top:6px">${m.text}</p>
            <span class="mode-card__go">Einstellen &amp; starten ${icon('play', { cls: 'icon--sm' })}</span>
          </button>`)}
      </section>

      ${joinSection()}

      <a class="card card--interactive guide-teaser" href="#/lernen">
        <span class="card__icon card__icon--green">${icon('compass', { cls: 'icon--lg' })}</span>
        <div>
          <h2 class="card__title">Lernen</h2>
          <p class="card__text">Sonne, Fahrseite, Schrift, Leitpfosten: Woran du Länder erkennst.</p>
        </div>
        ${icon('play', { cls: 'icon--sm guide-teaser__go' })}
      </a>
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
  // Handy: Geht die Bildschirmtastatur auf, das Feld samt „Beitreten“-Knopf sichtbar halten
  const keepVisible = () => {
    if (!matchMedia('(pointer: coarse)').matches) return;
    const form = $('#join-form', root);
    const run = () => form?.scrollIntoView({ block: 'end', behavior: 'smooth' });
    if (window.visualViewport) window.visualViewport.addEventListener('resize', run, { once: true });
    setTimeout(run, 350);
  };
  code.addEventListener('focus', keepVisible);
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
