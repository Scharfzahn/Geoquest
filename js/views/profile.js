// Copyright (C) 2026 CraftCode Studios
// SPDX-License-Identifier: AGPL-3.0-or-later
// Geoquest – Profil: Avatar, Name (nur Anzeige – kommt vom Konto), Statistik, Abmelden.

import { html, render, $ } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { avatar } from '../ui/avatar.js';
import { countUp } from '../ui/motion.js';
import { mountAccessAdmin } from '../ui/access-admin.js';
import { navigate } from '../router.js';
import { getAuth, refreshProfile, signOut } from '../auth.js';

export const title = 'Profil';

const PROVIDERS = {
  twitch: { label: 'Twitch', badge: 'badge--purple', source: 'Twitch-Konto' },
  schulplaner: { label: 'Schulplaner', badge: 'badge--green', source: 'Schulplaner' },
  zugang: { label: 'Zugang', badge: 'badge--green', source: 'Zugang' },
};

const dateFmt = new Intl.DateTimeFormat('de-DE', { day: 'numeric', month: 'long', year: 'numeric' });

function stats(p) {
  const avg = p.games_played ? Math.round(p.total_points / p.games_played) : 0;
  const winRate = p.duels_played ? Math.round((p.duels_won / p.duels_played) * 100) : 0;
  return [
    { id: 'games', label: 'Spiele', value: p.games_played, icon: 'flag' },
    { id: 'total', label: 'Punkte gesamt', value: p.total_points, icon: 'trophy' },
    { id: 'best', label: 'Bestes Spiel', value: p.best_game, icon: 'crown' },
    { id: 'avg', label: 'Schnitt pro Spiel', value: avg, icon: 'pin' },
    { id: 'duels', label: 'Duelle', value: p.duels_played, icon: 'swords' },
    { id: 'wins', label: 'Duelle gewonnen', value: p.duels_won, icon: 'heart', suffix: p.duels_played ? ` (${winRate} %)` : '' },
  ];
}

function statCards(p) {
  return stats(p).map((s) => html`
    <div class="card card--flat stat" data-stat="${s.id}">
      <span class="stat__icon">${icon(s.icon)}</span>
      <span class="hud-stat__label">${s.label}</span>
      <span class="stat__value"><span class="num" data-value="${s.value}">0</span>${s.suffix ?? ''}</span>
    </div>`);
}

export function mount(root) {
  const profile = getAuth().profile;
  const prov = PROVIDERS[profile.provider] ?? { label: profile.provider, badge: '', source: 'Konto' };
  const since = profile.created_at ? dateFmt.format(new Date(profile.created_at)) : '';

  render(root, html`
    <div class="container container--narrow page stack stack--lg">
      <section class="card card--solid profile-head">
        ${avatar({ name: profile.display_name, url: profile.avatar_url ?? '', size: 'xl', ring: 'yellow' })}
        <div class="profile-head__text">
          <span class="badge ${prov.badge}">${prov.label}</span>
          <h1 class="h1 profile-head__name">${profile.display_name}</h1>
          ${since ? html`<p class="muted">Dabei seit ${since}</p>` : ''}
        </div>
      </section>

      <section class="card stack" aria-labelledby="profile-name-title">
        <h2 class="card__title" id="profile-name-title">Anzeigename</h2>
        <div class="field">
          <label class="field__label" for="profile-name">So sehen dich die anderen im Spiel</label>
          <input class="input" id="profile-name" type="text" value="${profile.display_name}" readonly aria-describedby="profile-name-hint">
          <span class="field__hint" id="profile-name-hint">Der Name kommt aus deinem ${prov.source} und kann hier nicht geändert werden.</span>
        </div>
      </section>

      <section class="stack" aria-labelledby="profile-stats-title">
        <h2 class="card__title" id="profile-stats-title">Statistik</h2>
        <div class="stats" id="profile-stats">${statCards(profile)}</div>
        <p class="muted" style="font-size:.9rem">Deine Zahlen wachsen mit jedem beendeten Spiel.</p>
      </section>

      <div id="profile-access" hidden></div>

      <div class="cluster"><button class="btn btn--ghost" type="button" id="profile-logout">${icon('logout')} Abmelden</button></div>
    </div>`);

  const animate = (container) => container.querySelectorAll('[data-value]').forEach((el) => {
    countUp(el, Number(el.dataset.value), { duration: 1000 });
  });
  const statsEl = $('#profile-stats', root);
  animate(statsEl);

  if (profile.is_admin) {
    const accessEl = $('#profile-access', root);
    accessEl.hidden = false;
    mountAccessAdmin(accessEl);
  }

  // Frische Zahlen nachladen (z. B. nach einem Spiel in einem anderen Tab)
  let alive = true;
  refreshProfile().then((p) => {
    if (!alive || !p) return;
    const old = JSON.stringify(stats(profile).map((s) => s.value));
    if (old === JSON.stringify(stats(p).map((s) => s.value))) return;
    render(statsEl, html`${statCards(p)}`);
    animate(statsEl);
  });

  $('#profile-logout', root).addEventListener('click', async (e) => {
    e.currentTarget.classList.add('is-loading');
    await signOut();
    navigate('/');
  });

  return () => { alive = false; };
}
