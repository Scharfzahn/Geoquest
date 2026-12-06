// Copyright (C) 2026 CraftCode Studios
// SPDX-License-Identifier: AGPL-3.0-or-later
// Geoquest – Avatar: Bild oder Initialen auf farbigem Verlauf (Farbe aus dem Namen).

import { html, raw, esc } from './dom.js';
import { icon } from './icons.js';

export function hue(name) {
  let h = 0;
  for (const ch of String(name)) h = (h * 31 + ch.codePointAt(0)) % 360;
  return h;
}

function initials(name) {
  const parts = String(name).trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return '?';
  const first = Array.from(parts[0])[0];
  const second = parts.length > 1 ? Array.from(parts[parts.length - 1])[0] : '';
  return first + second;
}

/**
 * size: 'sm' | 'md' | 'lg' | 'xl' · ring: '' | 'yellow' | 'green' | 'red'
 * status: '' | 'online' | 'offline' | 'host' (kleines Abzeichen unten rechts)
 */
export function avatar({ name = '', url = '', size = 'md', ring = '', status = '' } = {}) {
  const cls = ['avatar', size !== 'md' && `avatar--${size}`, ring && `avatar--${ring === 'yellow' ? 'ring' : ring}`]
    .filter(Boolean).join(' ');
  const badge = status === 'host'
    ? html`<span class="avatar__badge avatar__badge--host" title="Gastgeber">${icon('crown', { cls: 'icon--sm' })}</span>`
    : status
      ? html`<span class="avatar__badge ${status === 'offline' ? 'avatar__badge--off' : ''}" title="${status === 'offline' ? 'Offline' : 'Online'}"></span>`
      : '';
  return html`<span class="${cls}" style="--hue:${hue(name)}" role="img" aria-label="${name || 'Spieler'}">${
    url ? raw(`<img src="${esc(url)}" alt="" loading="lazy" referrerpolicy="no-referrer">`) : initials(name)
  }${badge}</span>`;
}
