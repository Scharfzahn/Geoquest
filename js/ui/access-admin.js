// Copyright (C) 2026 CraftCode Studios
// SPDX-License-Identifier: AGPL-3.0-or-later
// Geoquest – Zugänge vergeben und Twitch-Konten freigeben (Karten im Profil, nur für Admins; der Server prüft das bei jedem Aufruf).

import { html, render, $ } from './dom.js';
import { icon } from './icons.js';
import { toast } from './toast.js';
import { openDialog, confirmDialog } from './dialog.js';
import { copyText } from './clipboard.js';
import { rpc } from '../api.js';

const dateFmt = new Intl.DateTimeFormat('de-DE', { dateStyle: 'medium' });
const pretty = (code) => code.match(/.{1,4}/g).join('-');

function showCode(name, code) {
  const url = location.origin + location.pathname.replace(/index\.html$/, '');
  const text = `Dein Zugang zu Geoquest: ${url}\nZugangscode: ${pretty(code)}`;
  const dlg = openDialog({
    title: `Zugang für ${name}`,
    body: html`
      <div class="stack">
        <p class="access__code">${pretty(code)}</p>
        <p>Der Code wird <strong>nur jetzt</strong> angezeigt. Wer ihn hat, kann sich als ${name} anmelden.</p>
        <button class="btn btn--success btn--block" type="button" data-copy>${icon('copy')} Code mit Adresse kopieren</button>
      </div>`,
    actions: [{ label: 'Fertig', value: true, variant: 'ghost' }],
    dismissible: false,
  });
  $('[data-copy]', dlg.el).addEventListener('click', async () => {
    if (await copyText(text)) toast.success('Kopiert.');
    else toast.error('Kopieren ging nicht. Bitte schreib den Code ab.');
  });
  return dlg;
}

export function mountAccessAdmin(root) {
  root.classList.add('stack', 'stack--lg');
  const codes = document.createElement('div');
  const twitch = document.createElement('div');
  root.append(codes, twitch);
  mountCodes(codes);
  mountTwitch(twitch);
}

function mountTwitch(root) {
  render(root, html`
    <section class="card stack" aria-labelledby="twitch-title">
      <h2 class="card__title" id="twitch-title">Twitch-Konten freigeben</h2>
      <p class="muted">Trag den Twitch-Namen ein. Danach kann sich die Person mit Twitch anmelden.</p>
      <form class="access__form">
        <div class="field">
          <label class="field__label" for="twitch-name">Twitch-Name</label>
          <input class="input" id="twitch-name" maxlength="80" required autocomplete="off" autocapitalize="none" spellcheck="false">
        </div>
        <button class="btn" type="submit">Freigeben</button>
      </form>
      <ul class="access__list" aria-label="Freigegebene Twitch-Konten"><li class="muted">Lade …</li></ul>
    </section>`);
  const form = $('form', root);
  const input = $('#twitch-name', root);
  const listEl = $('.access__list', root);
  let list = [];

  const load = async () => {
    try {
      list = await rpc('twitch_list');
      render(listEl, list.length ? html`${list.map((t, i) => html`
        <li class="access__row">
          <span class="access__name"><strong>${t.name}</strong>
            <small class="muted">${t.pending ? 'wartet auf die erste Anmeldung' : 'freigegeben'}</small></span>
          <button class="btn btn--sm btn--ghost" type="button" data-i="${i}" aria-label="${t.name} entfernen">Entfernen</button>
        </li>`)}` : html`<li class="muted">Noch keine Twitch-Konten.</li>`);
    } catch (err) {
      render(listEl, html`<li class="muted">${err.message}</li>`);
    }
  };

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    // Auch „@name“ und „https://twitch.tv/name“ annehmen
    const login = input.value.trim().replace(/^(https?:\/\/)?(www\.)?twitch\.tv\//i, '').replace(/^@/, '').replace(/\/.*$/, '');
    const btn = $('button', form);
    btn.disabled = true;
    try {
      await rpc('twitch_allow', { p_login: login });
      input.value = '';
      toast.success(`${login} kann sich jetzt mit Twitch anmelden.`);
    } catch (err) { toast.error(err.message); }
    btn.disabled = false;
    load();
  });
  listEl.addEventListener('click', async (e) => {
    const t = list[e.target.closest('[data-i]')?.dataset.i];
    if (!t || !await confirmDialog({ title: 'Freigabe entfernen?', message: `${t.name} kann dann nicht mehr mit Twitch spielen.`, confirmLabel: 'Entfernen', danger: true })) return;
    try { await rpc('twitch_remove', { p_key: t.key, p_pending: t.pending }); } catch (err) { toast.error(err.message); }
    load();
  });
  load();
}

function mountCodes(root) {
  render(root, html`
    <section class="card stack" aria-labelledby="access-title">
      <h2 class="card__title" id="access-title">Zugänge vergeben</h2>
      <p class="muted">Jeder Zugang bekommt einen eigenen Code. Damit kann man sich ohne Twitch und Schulplaner anmelden.</p>
      <form class="access__form">
        <div class="field">
          <label class="field__label" for="access-name">Name im Spiel</label>
          <input class="input" id="access-name" maxlength="40" required autocomplete="off">
        </div>
        <button class="btn" type="submit">Zugang anlegen</button>
      </form>
      <ul class="access__list" aria-label="Vergebene Zugänge"><li class="muted">Lade …</li></ul>
    </section>`);

  const form = $('form', root);
  const input = $('#access-name', root);
  const listEl = $('.access__list', root);
  let list = [];

  const load = async () => {
    try {
      list = await rpc('access_list');
      render(listEl, list.length ? html`${list.map((a) => html`
        <li class="access__row">
          <span class="access__name"><strong>${a.name}</strong>
            <small class="muted">${a.active ? '' : 'Gesperrt · '}${a.last_used_at ? `zuletzt angemeldet: ${dateFmt.format(new Date(a.last_used_at))}` : 'noch nie angemeldet'}</small></span>
          <button class="btn btn--sm btn--secondary" type="button" data-act="renew" data-id="${a.id}" aria-label="Neuer Code für ${a.name}">Neuer Code</button>
          <button class="btn btn--sm btn--ghost" type="button" data-act="toggle" data-id="${a.id}" aria-label="${a.name} ${a.active ? 'sperren' : 'entsperren'}">${a.active ? 'Sperren' : 'Entsperren'}</button>
        </li>`)}` : html`<li class="muted">Noch keine Zugänge.</li>`);
    } catch (err) {
      render(listEl, html`<li class="muted">${err.message}</li>`);
    }
  };

  /** Knopf sperren, Aktion ausführen, Fehler zeigen, Liste neu laden. */
  const run = async (btn, job) => {
    btn.disabled = true;
    btn.classList.add('is-loading');
    try { await job(); } catch (err) { toast.error(err.message); }
    btn.disabled = false;
    btn.classList.remove('is-loading');
    await load();
  };

  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const name = input.value.trim();
    if (!name) return;
    run($('button', form), async () => {
      const code = await rpc('access_create', { p_name: name });
      input.value = '';
      showCode(name, code);
    });
  });

  listEl.addEventListener('click', async (e) => {
    const btn = e.target.closest('[data-act]');
    const a = btn && list.find((x) => x.id === btn.dataset.id);
    if (!a) return;
    if (btn.dataset.act === 'renew') {
      if (!await confirmDialog({ title: 'Neuer Code?', message: `Der alte Code von ${a.name} funktioniert dann nicht mehr. Schon angemeldete Geräte bleiben angemeldet.`, confirmLabel: 'Neuer Code' })) return;
      run(btn, async () => { showCode(a.name, await rpc('access_renew', { p_id: a.id })); });
    } else {
      run(btn, () => rpc('access_set_active', { p_id: a.id, p_active: !a.active }));
    }
  });

  load();
}
