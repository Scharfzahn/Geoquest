// Copyright (C) 2026 CraftCode Studios
// SPDX-License-Identifier: AGPL-3.0-or-later
// Geoquest – kleine Spielerleiste während der Runde: Avatare mit Haken, sobald jemand getippt hat
// (game_players.guessed_round >= games.current_round). Nur in Party/Duell (mehr als ein Spieler).

import { html, $, $$ } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { avatar } from '../ui/avatar.js';
import { replayClass } from '../ui/motion.js';
import { hasTeams, teamInfo, teamStyle } from '../teams.js';

/** Reihenfolge der Leiste: mit Teams nach Team gruppiert. */
const ordered = (st) => (hasTeams(st.game) ? [...st.players].sort((a, b) => (a.team ?? 9) - (b.team ?? 9)) : st.players);

export const hasGuessed = (p, round) => p.guessed_round >= round.round_no;

function item(p, round, meId, teams = false) {
  const done = hasGuessed(p, round);
  const label = `${p.name}${p.user_id === meId ? ' (du)' : ''}${teams && p.team ? ` (${teamInfo(p.team).name})` : ''}: ${done ? 'hat getippt' : 'überlegt noch'}`;
  return html`
    <li class="strip-player ${done ? 'is-done' : ''} ${p.user_id === meId ? 'is-me' : ''} ${teams ? 'has-team' : ''}" data-uid="${p.user_id}" title="${label}" style="${teams && p.team ? teamStyle(p.team) : ''}">
      ${avatar({ name: p.name, url: p.avatar, size: 'sm' })}
      <span class="strip-player__check" aria-hidden="true">${icon('check', { cls: 'icon--sm' })}</span>
      <span class="sr-only">${label}</span>
    </li>`;
}

/** Leiste als HTML (leer, wenn man allein spielt). */
export function stripMarkup(st, round, meId) {
  if (st.players.length < 2) return '';
  return html`
    <div class="players-strip" id="strip" data-sig="${st.players.map((p) => p.user_id).join(',')}">
      <ul class="players-strip__list" aria-label="Wer hat schon getippt?">${ordered(st).map((p) => item(p, round, meId, hasTeams(st.game)))}</ul>
      <span class="players-strip__label" id="strip-label" role="status" aria-live="polite"></span>
      <button class="btn btn--secondary btn--sm players-strip__force" type="button" id="btn-force" hidden>${icon('flag', { cls: 'icon--sm' })} Runde beenden</button>
    </div>`;
}

/**
 * Leiste mit dem neuen Stand abgleichen (ohne Neuaufbau, damit Haken sanft einpoppen).
 * `iGuessed`: ich habe schon getippt (oder die Zeit ist um) – dann heißt es „Warten auf die anderen“.
 * Gibt { done, total } zurück.
 */
export function updateStrip(root, st, round, meId, { iGuessed = false } = {}) {
  const strip = $('#strip', root);
  if (!strip) return null;
  const sig = st.players.map((p) => p.user_id).join(',');
  if (strip.dataset.sig !== sig) {
    // Es sind Spieler dazugekommen/weggefallen: Liste neu aufbauen
    strip.dataset.sig = sig;
    $('.players-strip__list', strip).innerHTML = String(html`${ordered(st).map((p) => item(p, round, meId, hasTeams(st.game)))}`);
  }
  let done = 0;
  for (const p of st.players) {
    const el = $$('.strip-player', strip).find((e) => e.dataset.uid === p.user_id);
    if (!el) continue;
    const d = hasGuessed(p, round);
    if (d) done++;
    if (d && !el.classList.contains('is-done')) {
      el.classList.add('is-done');
      replayClass(el, 'is-pop');
    } else if (!d) {
      el.classList.remove('is-done');
    }
  }
  const total = st.players.length;
  const label = $('#strip-label', strip);
  const wait = total - done;
  label.textContent = iGuessed
    ? (wait > 0 ? `Warten auf ${wait === 1 ? '1 Spieler' : `${wait} Spieler`} …` : 'Alle haben getippt!')
    : `${done} von ${total} haben getippt`;
  strip.classList.toggle('is-waiting', iGuessed && wait > 0);
  return { done, total };
}
