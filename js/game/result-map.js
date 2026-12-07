// Copyright (C) 2026 CraftCode Studios
// SPDX-License-Identifier: AGPL-3.0-or-later
// Geoquest – Ergebniskarte: echter Ort, eigener Tipp (und die der anderen), Linie zeichnet sich.

import { htmlMarker } from '../maps.js';
import { toEl, html } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { prefersReducedMotion } from '../ui/motion.js';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function hue(name) {
  let h = 0;
  for (const ch of String(name)) h = (h * 31 + ch.codePointAt(0)) % 360;
  return h;
}

/**
 * @param {HTMLElement} el   Container der Karte
 * @param {object} maps      google.maps
 * @param {{ target:{lat,lng}, mine:{lat,lng}|null, others:Array<{lat,lng,name}>, padBottom:number, padTop?:number }} data
 * @returns {{ map, done: Promise<void>, destroy() }}
 */
export function createResultMap(el, maps, { target, mine, others = [], padBottom = 0, padTop = 96 }) {
  const reduced = prefersReducedMotion();
  const map = new maps.Map(el, {
    center: target,
    zoom: 3,
    minZoom: 1,
    disableDefaultUI: true,
    zoomControl: true,
    // Unten rechts: oben rechts liegt der Knopf „Spiel verlassen“ des HUD
    zoomControlOptions: { position: maps.ControlPosition.RIGHT_BOTTOM },
    clickableIcons: false,
    gestureHandling: 'greedy',
    keyboardShortcuts: false,
    backgroundColor: '#12123a',
  });
  const Marker = htmlMarker();
  const added = [];
  let line = null;
  let dead = false;

  // Alle Punkte in den Ausschnitt holen (unten Platz für die Ergebnis-Karte lassen)
  const bounds = new maps.LatLngBounds();
  bounds.extend(target);
  if (mine) bounds.extend(mine);
  others.forEach((o) => bounds.extend(o));
  // Kamera: erst weit weg (Überblick), die Pins fallen ein, dann Stufe für Stufe näher heran (wie im Vorbild).
  const hasPoints = !!(mine || others.length);
  let idle = Promise.resolve();
  if (hasPoints) {
    map.fitBounds(bounds, { top: padTop, left: 48, right: 48, bottom: padBottom + 32 });
    idle = new Promise((resolve) => maps.event.addListenerOnce(map, 'idle', () => { if (map.getZoom() > 15) map.setZoom(15); resolve(); }));
  } else {
    map.setZoom(5);
  }

  const add = (position, element, zIndex) => {
    const m = new Marker({ map, position, element, zIndex });
    added.push(m);
    return m;
  };

  async function play() {
    const step = reduced ? 0 : 1;

    // Endansicht merken, dann auf eine weiter entfernte Startansicht zurückgehen (bis zu 3 Zoomstufen)
    let finalZoom = null;
    let startZoom = null;
    if (hasPoints && !reduced) {
      await Promise.race([idle, sleep(1500)]);
      if (dead) return;
      const center = map.getCenter();
      finalZoom = map.getZoom();
      startZoom = Math.max(2, finalZoom - 3);
      if (center && finalZoom - startZoom >= 1) {
        map.setZoom(startZoom);
        map.setCenter(center);
      } else {
        startZoom = null;
      }
    }
    await sleep(step * 350);
    if (dead) return;

    // Tipps der anderen (Party): nacheinander einfallen lassen
    for (let i = 0; i < others.length; i++) {
      const o = others[i];
      add(o, toEl(html`<div class="pin pin--other is-drop" style="--hue:${hue(o.name)};animation-delay:${step * i * 90}ms">${icon('pin')}<span class="pin__label">${o.name}</span></div>`), 3);
    }

    // Eigener Tipp
    if (mine) {
      add(mine, toEl(html`<div class="pin pin--me is-drop">${icon('pin')}<span class="pin__label">Du</span></div>`), 6);
      await sleep(step * 550);
      if (dead) return;
    }

    // Kamera zoomt auf den Ausschnitt heran (jede Stufe animiert Google selbst)
    if (startZoom != null) {
      for (let z = startZoom + 1; z <= finalZoom; z++) {
        map.setZoom(z);
        await sleep(z < finalZoom ? 330 : 450);
        if (dead) return;
      }
    }

    if (mine) {
      // Linie vom Tipp zum Ziel zeichnen
      line = new maps.Polyline({
        map,
        path: [mine, mine],
        geodesic: false,
        strokeOpacity: 0,
        strokeWeight: 3,
        strokeColor: '#fed843',
        icons: [{ icon: { path: 'M 0,-1 0,1', strokeOpacity: 1, strokeColor: '#fed843', scale: 3 }, offset: '0', repeat: '14px' }],
        zIndex: 2,
      });
      if (reduced) {
        line.setPath([mine, target]);
      } else {
        const dur = 900;
        const t0 = performance.now();
        await new Promise((resolve) => {
          const frame = (now) => {
            if (dead) return resolve();
            const p = Math.min(1, (now - t0) / dur);
            const e = 1 - Math.pow(1 - p, 3);
            line.setPath([mine, { lat: mine.lat + (target.lat - mine.lat) * e, lng: mine.lng + (target.lng - mine.lng) * e }]);
            if (p < 1) requestAnimationFrame(frame); else resolve();
          };
          requestAnimationFrame(frame);
        });
      }
      if (dead) return;
    }

    // Der echte Ort kommt zuletzt – mit dem größten Auftritt
    add(target, toEl(html`<div class="pin pin--target is-drop">${icon('flag')}</div>`), 7);
    await sleep(step * 450);
  }

  const done = play().catch((err) => { console.warn('Ergebnis-Animation', err); });

  return {
    map,
    done,
    destroy() {
      dead = true;
      line?.setMap(null);
      added.forEach((m) => m.remove());
    },
  };
}
