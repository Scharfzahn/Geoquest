// Copyright (C) 2026 CraftCode Studios
// SPDX-License-Identifier: AGPL-3.0-or-later
// Geoquest – Rate-Karte: Klick/Tipp setzt den Pin (mit Pin-Drop-Animation), der Pin lässt sich verschieben.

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

  return {
    map,
    get pin() { return pin; },
    onPin(cb) { listeners.add(cb); return () => listeners.delete(cb); },
    lock() { locked = true; map.setOptions({ draggableCursor: 'grab' }); },
    unlock() { locked = false; map.setOptions({ draggableCursor: 'crosshair' }); },
    clear() { marker?.remove(); marker = null; pin = null; emit(); },
    destroy() { click.remove?.(); marker?.remove(); listeners.clear(); },
  };
}
