// Copyright (C) 2026 CraftCode Studios
// SPDX-License-Identifier: AGPL-3.0-or-later
// Geoquest – Login-Seite: drei Wege (Twitch, Schulplaner, Zugangscode). Wird auch auf geschützten Seiten gezeigt.

import { html, render } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { toast } from '../ui/toast.js';
import { getAuth, clearNotice, retryProfile, signInWithTwitch, signInWithSchulplaner, signInWithCode } from '../auth.js';

export const title = 'Anmelden';

const NOTICE_ICON = { denied: 'alert', error: 'alert', info: 'info' };

function noticeHtml(n) {
  if (!n) return '';
  return html`
    <div class="notice notice--${n.kind === 'info' ? 'info' : 'error'}" role="${n.kind === 'info' ? 'status' : 'alert'}">
      <span class="notice__icon">${icon(NOTICE_ICON[n.kind] ?? 'info')}</span>
      <div class="notice__text">
        ${n.kind === 'denied' ? html`<strong class="notice__title">Noch nicht freigeschaltet</strong>` : ''}
        ${n.message}
        ${n.retry ? html`<div style="margin-top:10px"><button class="btn btn--sm btn--secondary" type="button" data-retry>Erneut versuchen</button></div>` : ''}
      </div>
    </div>`;
}

export function mount(root) {
  const { notice } = getAuth();
  clearNotice(); // einmal gezeigt, beim nächsten Besuch nicht wieder

  render(root, html`
    <div class="container container--narrow page">
      <section class="card card--solid login stack stack--lg" aria-labelledby="login-title">
        <div class="login__head">
          <img class="login__mark" src="img/logo-mark.svg" alt="" width="84" height="84">
          <span class="eyebrow">Geoquest</span>
          <h1 class="h1" id="login-title">Melde dich an und <span class="accent">leg los</span></h1>
          <p class="lead">Lass dich irgendwo auf der Welt absetzen und finde heraus, wo du bist – allein oder gegen deine Freunde.</p>
        </div>

        <div id="login-notice">${noticeHtml(notice)}</div>

        <div class="stack">
          <button class="btn btn--lg btn--block btn--twitch" type="button" data-login="twitch">${icon('twitch', { cls: 'icon--lg' })} Mit Twitch anmelden</button>
          <button class="btn btn--lg btn--block btn--white" type="button" data-login="schulplaner"><img class="btn__logo" src="img/schulplaner.svg" alt="" width="30" height="30"> Mit Schulplaner anmelden</button>
        </div>

        <form class="login__code" id="login-code">
          <div class="field">
            <label class="field__label" for="access-code">Oder mit Zugangscode</label>
            <input class="input" id="access-code" placeholder="XXXX-XXXX-XXXX" maxlength="20" required autocomplete="off" autocapitalize="characters" spellcheck="false" enterkeyhint="go">
          </div>
          <button class="btn btn--block btn--secondary" type="submit">Mit Code anmelden</button>
        </form>

        <p class="login__hint">Twitch-Konten müssen vorher freigeschaltet sein. Beim Schulplaner-Weg wirst du kurz zum Schulplaner geleitet und kommst danach automatisch zurück.</p>
        <p class="login__hint">Nur zuschauen? <a href="#/praesentation">Spiel auf diesem Gerät zeigen</a> (ohne Anmeldung)</p>
      </section>
    </div>`);

  const resetLoading = () => root.querySelectorAll('[data-login]').forEach((b) => { b.classList.remove('is-loading'); b.disabled = false; });

  const onClick = async (e) => {
    const retry = e.target.closest('[data-retry]');
    if (retry) {
      retry.classList.add('is-loading');
      await retryProfile();
      retry.classList.remove('is-loading');
      return;
    }
    const btn = e.target.closest('[data-login]');
    if (!btn) return;
    root.querySelectorAll('[data-login]').forEach((b) => { b.disabled = true; });
    btn.classList.add('is-loading');
    try {
      if (btn.dataset.login === 'twitch') await signInWithTwitch();
      else signInWithSchulplaner();
    } catch (err) {
      toast.error(err.message, { title: 'Anmeldung nicht möglich' });
      resetLoading();
    }
  };
  root.querySelector('#login-code').addEventListener('submit', async (e) => {
    e.preventDefault();
    const btn = e.currentTarget.querySelector('button');
    btn.disabled = true;
    btn.classList.add('is-loading');
    try {
      await signInWithCode(root.querySelector('#access-code').value);
    } catch (err) {
      toast.error(err.message, { title: 'Anmeldung nicht möglich' });
    }
    btn.disabled = false;
    btn.classList.remove('is-loading');
  });
  root.addEventListener('click', onClick);
  // Zurück-Knopf des Browsers (Seite aus dem Zwischenspeicher): Knöpfe wieder freigeben
  window.addEventListener('pageshow', resetLoading);

  return () => {
    root.removeEventListener('click', onClick);
    window.removeEventListener('pageshow', resetLoading);
  };
}
