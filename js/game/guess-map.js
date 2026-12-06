// Copyright (C) 2026 CraftCode Studios
// SPDX-License-Identifier: AGPL-3.0-or-later
// Geoquest – Rate-Karte: Klick/Tipp setzt den Pin (mit Pin-Drop-Animation), der Pin lässt sich verschieben.
// Tastatur: Karte fokussieren (Tab), Pfeiltasten verschieben (mit Umschalt weiter), +/− zoomen,
// Enter oder Leertaste setzt den Pin in die Mitte (Fadenkreuz).

import { htmlMarker } from '../maps.js';
import { toEl, html } from '../ui/dom.js';
import { icon } from '../ui/icons.js';

/**
 * @param {HTMLElement} el   Container der Karte
 * @param {object} maps      google.maps
 * @returns {{ pin, onPin(cb), lock(), unlock(), clear(), destroy() }}
 */
export function createGuessMap(el, maps) {
  const map = new maps.Map(el, {
    center: { lat: 25, lng: 10 },
    zoom: 1,
    minZoom: 1,
    // Aufgeräumte Karte: nur Zoom-Knöpfe, kein Street-View-Männchen, keine Kartentyp-Umschaltung
    disableDefaultUI: true,
    zoomControl: true,
    zoomControlOptions: { position: maps.ControlPosition.RIGHT_TOP },
    clickableIcons: false,
    gestureHandling: 'greedy',
    draggableCursor: 'crosshair',
    keyboardShortcuts: false,
    backgroundColor: '#12123a',
    restriction: { latLngBounds: { north: 85, south: -85, west: -180, east: 180 }, strictBounds: false },
  });

  const Marker = htmlMarker();
  let marker = null;
  let pin = null;
  let locked = false;
  const listeners = new Set();

  const emit = () => listeners.forEach((cb) => cb(pin));

  function place(latLng) {
    pin = { lat: latLng.lat(), lng: latLng.lng() };
    if (marker) {
      marker.setPosition(pin);
      marker.element.classList.remove('is-drop');
      void marker.element.offsetWidth; // Animation neu starten (kleiner Hüpfer beim Verschieben)
      marker.element.classList.add('is-drop');
    } else {
      const element = toEl(html`<div class="pin pin--me is-drop">${icon('pin')}</div>`);
      marker = new Marker({ map, position: pin, element, zIndex: 5 });
    }
    emit();
  }

  const click = map.addListener('click', (e) => {
    if (!locked && e.latLng) place(e.latLng);
  });

  // ── Tastatur ──
  el.tabIndex = 0;
  el.setAttribute('role', 'application');
  el.setAttribute('aria-roledescription', 'Karte');
  el.setAttribute('aria-label', 'Rate-Karte: Pfeiltasten verschieben, Plus und Minus zoomen, Enter setzt den Pin in die Mitte.');
  // Bringt die Karte selbst ein fokussierbares Element mit, genügt das (sonst gäbe es zwei Tab-Stopps).
  maps.event.addListenerOnce(map, 'idle', () => {
    const inner = [...el.querySelectorAll('[tabindex="0"]')].find((n) => n !== el && !n.matches('button, a, input'));
    if (inner) el.tabIndex = -1;
  });
  const PAN = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
  const onKey = (e) => {
    if (e.target.closest('button, a, input') || e.altKey || e.ctrlKey || e.metaKey) return;
    let handled = true;
    if (PAN[e.key]) {
      const step = e.shiftKey ? 240 : 90;
      map.panBy(PAN[e.key][0] * step, PAN[e.key][1] * step);
    } else if (e.key === '+' || e.key === '=') map.setZoom(map.getZoom() + 1);
    else if (e.key === '-' || e.key === '_') map.setZoom(Math.max(1, map.getZoom() - 1));
    else if (e.key === 'Enter' || e.key === ' ') { if (!locked) place(map.getCenter()); }
    else handled = false;
    if (handled) { e.preventDefault(); e.stopPropagation(); el.classList.add('is-keyboard'); }
  };
  const onPointer = () => el.classList.remove('is-keyboard');
  el.addEventListener('keydown', onKey);
  el.addEventListener('pointerdown', onPointer);
  el.addEventListener('focusout', onPointer);

  return {
    map,
    get pin() { return pin; },
    onPin(cb) { listeners.add(cb); return () => listeners.delete(cb); },
    lock() { locked = true; map.setOptions({ draggableCursor: 'grab' }); },
    unlock() { locked = false; map.setOptions({ draggableCursor: 'crosshair' }); },
    clear() { marker?.remove(); marker = null; pin = null; emit(); },
    destroy() {
      click.remove?.(); marker?.remove(); listeners.clear();
      el.removeEventListener('keydown', onKey); el.removeEventListener('pointerdown', onPointer); el.removeEventListener('focusout', onPointer);
    },
  };
}
