// Copyright (C) 2026 CraftCode Studios
// SPDX-License-Identifier: AGPL-3.0-or-later
// Geoquest – kleine DOM-Helfer: html`…` escaped Werte automatisch (Schutz vor XSS).

class Safe {
  constructor(s) { this.s = s; }
  toString() { return this.s; }
}

const ENTITIES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };

/** Text für HTML escapen. */
export function esc(value) {
  return String(value).replace(/[&<>"']/g, (c) => ENTITIES[c]);
}

/** Vertrauenswürdiges HTML (nicht escapen). Nur für eigene Strings verwenden! */
export const raw = (s) => new Safe(String(s));

function part(v) {
  if (v == null || v === false || v === true) return '';
  if (v instanceof Safe) return v.s;
  if (Array.isArray(v)) return v.map(part).join('');
  return esc(v);
}

/** Template-Tag: Werte werden escaped, verschachtelte html`…` und Arrays bleiben erhalten. */
export function html(strings, ...values) {
  let out = '';
  strings.forEach((s, i) => {
    out += s;
    if (i < values.length) out += part(values[i]);
  });
  return new Safe(out);
}

/** html`…` in einen Container schreiben. */
export function render(container, safe) {
  container.innerHTML = String(safe);
  return container;
}

/** html`…` in ein einzelnes Element umwandeln. */
export function toEl(safe) {
  const t = document.createElement('template');
  t.innerHTML = String(safe).trim();
  return t.content.firstElementChild;
}

export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

const nf = new Intl.NumberFormat('de-DE');
/** Zahl deutsch formatieren: 12345 → „12.345“. */
export const fmtNum = (n) => nf.format(Math.round(n));
/** Multiplikator deutsch: 1.5 → „×1,5“. */
export const fmtMult = (m) => '×' + new Intl.NumberFormat('de-DE', { maximumFractionDigits: 1 }).format(m);
