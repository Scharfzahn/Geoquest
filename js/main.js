// Copyright (C) 2026 CraftCode Studios
// SPDX-License-Identifier: AGPL-3.0-or-later
// Geoquest – Einstiegspunkt: Kopfzeile, Menü, Fußzeile, Router.

import { CONFIG } from './config.js';
import { sb } from './supabase.js';
import { startRouter, currentPath } from './router.js';
import { initMenu } from './ui/menu.js';

// Quellcode-Link (AGPL §13) überall aus einer Quelle setzen
document.querySelectorAll('[data-repo-link]').forEach((a) => { a.href = CONFIG.repoUrl; });
document.querySelectorAll('[data-copyright]').forEach((n) => { n.textContent = CONFIG.copyright; });
document.querySelectorAll('[data-license]').forEach((n) => { n.textContent = CONFIG.licenseName; });

initMenu(document.getElementById('menu-button'), document.getElementById('menu'));

// aktuellen Menüpunkt markieren
document.addEventListener('geoquest:route', (e) => {
  document.querySelectorAll('#menu a[data-route]').forEach((a) => {
    if (a.dataset.route === e.detail.path) a.setAttribute('aria-current', 'page');
    else a.removeAttribute('aria-current');
  });
});

startRouter();

// Für Fehlersuche in der Konsole (kein Geheimnis: Publishable Key)
window.geoquest = { config: CONFIG, sb, currentPath };
