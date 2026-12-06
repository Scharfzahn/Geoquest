// Copyright (C) 2026 CraftCode Studios
// SPDX-License-Identifier: AGPL-3.0-or-later
// Geoquest – Kopfzeile: „Anmelden“ bzw. Avatar + Name, dazu die passenden Menüpunkte.

import { html, render } from './dom.js';
import { avatar } from './avatar.js';
import { icon } from './icons.js';
import { getAuth, signOut } from '../auth.js';
import { navigate } from '../router.js';
import { toast } from './toast.js';

function paint(slot) {
  const { status, profile } = getAuth();
  const signedIn = status === 'in';

  if (status === 'loading') render(slot, html``);
  else if (signedIn) {
    render(slot, html`
      <a class="header-user" href="#/profil" title="Mein Profil">
        ${avatar({ name: profile.display_name, url: profile.avatar_url ?? '', size: 'sm' })}
        <span class="header-user__name">${profile.display_name}</span>
      </a>`);
  } else {
    render(slot, html`<a class="btn btn--sm" href="#/anmelden">${icon('user', { cls: 'icon--sm' })} Anmelden</a>`);
  }

  // Menüpunkte je nach Anmeldestatus
  document.querySelectorAll('#menu [data-auth]').forEach((el) => {
    el.hidden = status === 'loading' || (el.dataset.auth === 'in') !== signedIn;
  });
}

export function initHeaderUser(slot, menu) {
  paint(slot);
  document.addEventListener('geoquest:auth', () => paint(slot));
  menu.addEventListener('click', async (e) => {
    if (!e.target.closest('[data-logout]')) return;
    await signOut();
    navigate('/');
    toast.info('Du bist abgemeldet. Bis bald!');
  });
}
