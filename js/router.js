// Copyright (C) 2026 CraftCode Studios
// SPDX-License-Identifier: AGPL-3.0-or-later
// Geoquest – Hash-Routing: #/ · #/lobby/CODE · #/spiel/CODE · #/styleguide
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


const CODE = '([A-Za-z0-9]{6})';

const ROUTES = [
  { re: /^\/$/, load: () => import('./views/home.js') },
  { re: new RegExp(`^/lobby/${CODE}$`), params: ['code'], load: () => import('./views/lobby.js') },
  { re: new RegExp(`^/spiel/${CODE}$`), params: ['code'], load: () => import('./views/game.js') },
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
  if (path === null) {
    if (started) return; // keine Route (z. B. #sp=…): aktuelle Ansicht behalten
    return show('/', { load: () => import('./views/home.js') }, {});
  }
  const m = match(path);
  if (m) return show(path, m.route, m.params);
  return show(path, { load: () => import('./views/notfound.js') }, {});
}

async function show(path, route, params) {
  const my = ++token;
  started = true;

  // Lade-Anzeige nur, wenn es merklich dauert
  const loaderTimer = setTimeout(() => {
    if (my === token) root().innerHTML = '<div class="loader" role="status"><div class="pin-loader"><span class="pin-loader__pin"><svg class="icon" aria-hidden="true"><use href="img/icons.svg#i-pin"/></svg></span><span class="pin-loader__shadow"></span></div><span>Lade …</span></div>';
  }, 180);

  let view;
  try {
    view = await route.load();
  } catch (err) {
    clearTimeout(loaderTimer);
    if (my !== token) return;
    console.error('Ansicht konnte nicht geladen werden', err);
    root().innerHTML = '<div class="container page"><div class="card"><h1 class="h2">Das hat nicht geklappt</h1><p class="muted" style="margin-top:8px">Die Seite konnte nicht geladen werden. Bitte lade sie neu.</p></div></div>';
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
  return resolve();
}

