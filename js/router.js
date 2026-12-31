// Copyright (C) 2026 CraftCode Studios
// SPDX-License-Identifier: AGPL-3.0-or-later
// Geoquest – Hash-Routing: #/ · #/anmelden · #/profil · #/lernen · #/lobby/CODE · #/spiel/CODE · #/bingo/CODE · #/praesentation/CODE · #/styleguide
//
// Geschützte Routen (auth: true) zeigen Nicht-Angemeldeten die Login-Seite (die Adresse bleibt stehen,
// nach dem Login wird dieselbe Route gezeigt). `guestOnly`-Routen schicken Angemeldete zur Startseite.
// Der Router wartet beim Start auf authReady() und zeigt bei jedem Wechsel der angemeldeten Person neu.
//
// WICHTIG für den Login (Frontend 2): Hashes, die NICHT mit „#/“ beginnen, sind keine Routen,
// z. B. die Rückkehr vom Schulplaner (#sp=…&state=…, #sp_abbruch=1) oder OAuth-Fehler (#error=…).
// Der Router ignoriert sie und lässt die aktuelle Ansicht stehen; der Login-Code liest und entfernt
// sie selbst per history.replaceState.
//
// Eine Ansicht ist ein Modul mit:
//   export const title = 'Startseite';          // Tab-Titel
//   export const chrome = 'default' | 'game';   // optional: 'game' blendet Kopf-/Fußzeile aus
//   export function mount(root, ctx) { … return () => aufräumen(); }   // ctx = { params, path }

import { authReady, getAuth } from './auth.js';
import { html, render } from './ui/dom.js';
import { loaderHtml, messageCard } from './ui/status.js';

const CODE = '([A-Za-z0-9]{6})';
const loadLogin = () => import('./views/login.js');

const ROUTES = [
  { re: /^\/$/, auth: true, load: () => import('./views/home.js') },
  { re: /^\/anmelden$/, guestOnly: true, load: loadLogin },
  { re: /^\/profil$/, auth: true, load: () => import('./views/profile.js') },
  { re: new RegExp(`^/lobby/${CODE}$`), auth: true, params: ['code'], load: () => import('./views/lobby.js') },
  { re: new RegExp(`^/spiel/${CODE}$`), auth: true, params: ['code'], load: () => import('./views/game.js') },
  { re: new RegExp(`^/bingo/${CODE}$`), auth: true, params: ['code'], load: () => import('./views/bingo.js') },
  { re: /^\/praesentation$/, load: () => import('./views/stage.js') },
  { re: new RegExp(`^/praesentation/${CODE}$`), params: ['code'], load: () => import('./views/stage.js') },
  { re: /^\/lernen$/, load: () => import('./views/guide.js') },
  { re: /^\/styleguide$/, load: () => import('./views/styleguide.js') },
];

const root = () => document.getElementById('view');

let current = null; // { cleanup }
let token = 0;
let started = false;

/** Aktueller Pfad aus dem Hash, oder null, wenn der Hash keine Route ist. */
export function currentPath() {
  const h = location.hash;
  if (h === '' || h === '#') return '/';
  if (!h.startsWith('#/')) return null;
  const path = h.slice(1).split('?')[0].replace(/\/+$/, '');
  return path === '' ? '/' : path;
}

export function navigate(path) {
  const target = '#' + path;
  if (location.hash === target) return resolve();
  location.hash = target; // löst hashchange aus
}

function match(path) {
  for (const r of ROUTES) {
    const m = r.re.exec(path);
    if (!m) continue;
    const params = {};
    (r.params ?? []).forEach((name, i) => { params[name] = m[i + 1].toUpperCase(); });
    return { route: r, params };
  }
  return null;
}

async function resolve() {
  const path = currentPath();
  if (path === null && started) return; // keine Route (z. B. #sp=…): aktuelle Ansicht behalten

  // Erst wissen, wer da ist (Twitch-Rückweg, Sitzung, Profil) – dabei Lade-Anzeige.
  const my = ++token;
  const loaderTimer = showLoaderSoon(my);
  await authReady();
  clearTimeout(loaderTimer);
  if (my !== token) return;

  const p = path ?? '/';
  const m = match(p);
  let route = m ? m.route : { load: () => import('./views/notfound.js') };
  const params = m ? m.params : {};
  const signedIn = getAuth().status === 'in';
  if (route.guestOnly && signedIn) { navigate('/'); return; }
  if (route.auth && !signedIn) route = { load: loadLogin };
  return show(p, route, params, my);
}

function showLoaderSoon(my) {
  // Lade-Anzeige nur, wenn es merklich dauert
  return setTimeout(() => {
    if (my === token) render(root(), loaderHtml('Lade …'));
  }, 180);
}

async function show(path, route, params, my) {
  started = true;
  const loaderTimer = showLoaderSoon(my);

  let view;
  try {
    view = await route.load();
  } catch (err) {
    clearTimeout(loaderTimer);
    if (my !== token) return;
    console.error('Ansicht konnte nicht geladen werden', err);
    render(root(), html`<div class="container page">${messageCard({ icon: 'alert', title: 'Das hat nicht geklappt', text: 'Die Seite konnte nicht geladen werden. Bitte prüfe deine Verbindung und lade die Seite neu.' })}</div>`);
    return;
  }
  clearTimeout(loaderTimer);
  if (my !== token) return; // inzwischen woanders hin navigiert

  if (current?.cleanup) { try { current.cleanup(); } catch (e) { console.error(e); } }

  const el = root();
  el.replaceChildren();
  el.className = 'view-enter';
  document.body.dataset.chrome = view.chrome ?? 'default';
  document.title = view.title ? `${view.title} · Geoquest` : 'Geoquest';

  const cleanup = view.mount(el, { params, path });
  current = { cleanup: typeof cleanup === 'function' ? cleanup : null };

  window.scrollTo(0, 0);
  document.getElementById('main')?.focus({ preventScroll: true });
  document.dispatchEvent(new CustomEvent('geoquest:route', { detail: { path } }));
}

export function startRouter() {
  window.addEventListener('hashchange', resolve);
  // Wechselt die angemeldete Person (Login/Logout), die aktuelle Adresse neu auswerten.
  document.addEventListener('geoquest:auth', () => { if (started) resolve(); });
  return resolve();
}

