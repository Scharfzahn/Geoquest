// Copyright (C) 2026 CraftCode Studios
// SPDX-License-Identifier: AGPL-3.0-or-later
// Geoquest – Icon-Sprite (img/icons.svg). icon('pin') liefert das fertige <svg>.

import { html } from './dom.js';

export const ICON_NAMES = [
  'pin', 'flag', 'compass', 'clock', 'trophy', 'heart', 'crown', 'check',
  'zoom-in', 'zoom-out', 'map', 'user', 'logout', 'copy', 'play', 'swords', 'group',
  'menu', 'close', 'external', 'info', 'alert', 'twitch',
  'compass-dial', 'return', 'expand', 'shrink', 'link', 'sound', 'sound-off', 'camera', 'grid',
];

/** Icon als HTML. `cls` z. B. 'icon--lg'; `label` macht es für Screenreader sichtbar. */
export function icon(name, { cls = '', label = '' } = {}) {
  return label
    ? html`<svg class="icon ${cls}" role="img" aria-label="${label}"><use href="img/icons.svg#i-${name}"/></svg>`
    : html`<svg class="icon ${cls}" aria-hidden="true" focusable="false"><use href="img/icons.svg#i-${name}"/></svg>`;
}
