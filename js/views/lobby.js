// Copyright (C) 2026 CraftCode Studios
// SPDX-License-Identifier: AGPL-3.0-or-later
// Geoquest – Lobby. Solo: „Starten“ (Ortssuche + start_game). Party/Duell in Echtzeit kommt in Frontend 4.

import { html, render, $, fmtNum } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { toast } from '../ui/toast.js';
import { rpc } from '../api.js';
import { getAuth } from '../auth.js';
import { navigate } from '../router.js';
import { hasGoogleKey } from '../config.js';
import { findLocation } from '../location.js';
import { fetchGame } from '../game-state.js';

export const title = 'Lobby';

const MODE_NAME = { solo: 'Solo', party: 'Party', duel: 'Duell' };

const fmtLimit = (s) => (s > 0 ? `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')} min` : 'kein Zeitlimit');
const yesNo = (b) => (b === false ? 'aus' : 'an');

function codeDisplay(code) {
  return html`<div><span class="code-display" aria-label="Raum-Code ${code}">${Array.from(code).map((c) => html`<span>${c}</span>`)}</span></div>`;
}

function shell(code, inner) {
  return html`
    <div class="container container--narrow page stack stack--lg text-center">
      <span class="eyebrow">Lobby</span>
      <h1 class="h1">Raum <span class="accent">${code}</span></h1>
      ${codeDisplay(code)}
      ${inner}
    </div>`;
}

const backLink = html`<div class="cluster cluster--center"><a class="btn btn--ghost" href="#/">${icon('flag')} Zur Startseite</a></div>`;

export function mount(root, { params }) {
  const { code } = params;
  let dead = false;
  render(root, shell(code, html`<div class="loader" role="status"><span class="spinner"></span><span>Lade Raum …</span></div>`));

  (async () => {
    let st;
    try {
      st = await fetchGame(code);
    } catch (err) {
      if (!dead) render(root, shell(code, html`<p class="lead">${err.message}</p>${backLink}`));
      return;
    }
    if (dead) return;
    if (!st) {
      render(root, shell(code, html`<p class="lead">Diesen Raum gibt es nicht, oder du bist nicht dabei.</p>${backLink}`));
      return;
    }
    const { game } = st;
    if (game.status !== 'lobby') { navigate(`/spiel/${code}`); return; }

    const s = game.settings ?? {};
    const isHost = game.host_id === getAuth().profile?.id;
    const summary = html`
      <div class="card stack stack--sm text-center">
        <span class="eyebrow">${MODE_NAME[game.mode] ?? game.mode}</span>
        <p class="lead">${s.rounds ? `${fmtNum(s.rounds)} ${s.rounds === 1 ? 'Runde' : 'Runden'}` : 'Bis einer 0 HP hat'} · ${fmtLimit(s.time_limit_s)}</p>
        <p class="muted small">Bewegen ${yesNo(s.moving)} · Zoomen ${yesNo(s.zooming)} · Drehen ${yesNo(s.rotating)}</p>
      </div>`;

    if (game.mode !== 'solo') {
      render(root, shell(code, html`${summary}<p class="lead">Die Lobby mit Mitspielern in Echtzeit kommt in einem späteren Schritt (Frontend 4).</p>${backLink}`));
      return;
    }

    const noKey = !hasGoogleKey();
    render(root, shell(code, html`
      ${summary}
      ${noKey ? html`<div class="notice notice--info" role="status"><span class="notice__icon">${icon('info', { cls: 'icon--sm' })}</span><div class="notice__text"><strong class="notice__title">Karten noch nicht eingerichtet</strong>Für Street View fehlt der Google-Maps-Schlüssel (js/config.js). Ohne ihn lässt sich kein Spiel starten.</div></div>` : ''}
      <div class="cluster cluster--center">
        ${isHost ? html`<button class="btn btn--success btn--lg" type="button" id="start" ${noKey ? html`disabled` : ''}>${icon('play')} <span id="start-text">Starten</span></button>` : ''}
        <a class="btn btn--ghost btn--lg" href="#/">${icon('flag')} Zur Startseite</a>
      </div>
      <p class="muted small" id="start-status" role="status" hidden></p>`));

    const btn = $('#start', root);
    btn?.addEventListener('click', async () => {
      const status = $('#start-status', root);
      btn.classList.add('is-loading');
      btn.disabled = true;
      status.hidden = false;
      status.textContent = 'Ein Ort wird für dich gesucht …';
      try {
        const loc = await findLocation();
        if (dead) return;
        await rpc('start_game', { p_game_id: game.id, p_lat: loc.lat, p_lng: loc.lng, p_pano: loc.pano });
        navigate(`/spiel/${code}`);
      } catch (err) {
        if (dead) return;
        btn.classList.remove('is-loading');
        btn.disabled = false;
        status.hidden = true;
        toast.error(err.message, { title: 'Start nicht möglich' });
      }
    });
  })();

  return () => { dead = true; };
}
