// Copyright (C) 2026 CraftCode Studios
// SPDX-License-Identifier: AGPL-3.0-or-later
// Geoquest – Spiel-Einstellungen: Formularfelder (Runden, Zeitlimit, Bewegen/Zoomen/Drehen), die Startseite
// (Raum erstellen) und Lobby (Einstellungen ändern) gemeinsam benutzen, dazu Zusammenfassung und Standardwerte.

import { html, fmtNum } from './ui/dom.js';

export const MODE_NAME = { solo: 'Solo', party: 'Party', duel: 'Duell' };

/** Standardwerte je Modus (Duell: Runden unbegrenzt, 0). */
export const DEFAULTS = {
  solo: { rounds: 5, time_limit_s: 0 },
  party: { rounds: 5, time_limit_s: 120 },
  duel: { rounds: 0, time_limit_s: 180, start_hp: 6000 },
};

/** 0 → „Kein Zeitlimit“, 90 → „1:30 Min“, 30 → „30 Sek“ */
export function fmtTimeLimit(sec) {
  if (!sec) return 'Kein Zeitlimit';
  if (sec < 60) return `${sec} Sek`;
  const m = Math.floor(sec / 60), r = sec % 60;
  return r ? `${m}:${String(r).padStart(2, '0')} Min` : `${m} Min`;
}

/** Einstellungen aus einer beliebigen Quelle (localStorage, Datenbank) auf gültige Werte bringen. */
export function normalizeSettings(mode, saved = {}) {
  const base = DEFAULTS[mode];
  return {
    rounds: Number.isFinite(saved.rounds) && mode !== 'duel' ? Math.min(20, Math.max(1, saved.rounds)) : base.rounds,
    time_limit_s: Number.isFinite(saved.time_limit_s) ? Math.min(600, Math.max(0, saved.time_limit_s)) : base.time_limit_s,
    moving: saved.moving !== false,
    zooming: saved.zooming !== false,
    rotating: saved.rotating !== false,
    // Lebenspunkte gibt es nur im Duell (1.000–20.000, in 500er-Schritten im Regler)
    ...(mode === 'duel' ? { start_hp: Number.isFinite(saved.start_hp) ? Math.min(20000, Math.max(1000, Math.round(saved.start_hp / 100) * 100)) : base.start_hp } : {}),
  };
}

const setPct = (range) => range.style.setProperty('--pct', ((range.value - range.min) / (range.max - range.min)) * 100 + '%');

function switchRow(name, label, checked) {
  return html`<label class="switch"><input type="checkbox" role="switch" name="${name}" ${checked ? 'checked' : ''}><span class="switch__track"></span><span>${label}</span></label>`;
}

/** Die Felder selbst (ohne <form> und Knöpfe). `id` trennt die Element-IDs, falls zwei Formulare existieren. */
export function settingsFields(mode, s) {
  return html`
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

/** Regler im Formular mit ihren Anzeigen verbinden (Wert und Füllstand). Gibt eine Aufräum-Funktion zurück. */
export function bindSettingsFields(form) {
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
  sync();
  return () => { for (const el of [rounds, time, hp]) el?.removeEventListener('input', sync); };
}

/** Werte aus dem Formular lesen (so, wie `create_game` / `update_settings` sie erwarten; Duell ohne `rounds`). */
export function readSettings(form, mode) {
  const fd = new FormData(form);
  const settings = {
    time_limit_s: Number(fd.get('time_limit_s')),
    moving: fd.has('moving'), zooming: fd.has('zooming'), rotating: fd.has('rotating'),
  };
  if (mode !== 'duel') settings.rounds = Number(fd.get('rounds'));
  else settings.start_hp = Number(fd.get('start_hp'));
  return settings;
}
