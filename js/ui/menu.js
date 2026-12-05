// Copyright (C) 2026 CraftCode Studios
// SPDX-License-Identifier: AGPL-3.0-or-later
// Geoquest – Aufklapp-Menü in der Kopfzeile (Esc / Klick daneben / Routenwechsel schließt).

export function initMenu(button, menu) {
  const set = (open) => {
    menu.hidden = !open;
    button.setAttribute('aria-expanded', String(open));
  };
  set(false);

  button.addEventListener('click', (e) => {
    e.stopPropagation();
    set(menu.hidden);
    if (!menu.hidden) menu.querySelector('.menu__item')?.focus();
  });
  document.addEventListener('click', (e) => {
    if (!menu.hidden && !menu.contains(e.target) && e.target !== button) set(false);
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !menu.hidden) { set(false); button.focus(); }
  });
  menu.addEventListener('click', (e) => { if (e.target.closest('a,button')) set(false); });
  window.addEventListener('hashchange', () => set(false));

  return { close: () => set(false) };
}
