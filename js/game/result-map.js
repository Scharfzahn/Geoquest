// Copyright (C) 2026 CraftCode Studios
// SPDX-License-Identifier: AGPL-3.0-or-later
// Geoquest – Ergebniskarte: echter Ort, eigener Tipp (und die der anderen), Linie zeichnet sich.
//
// Kamerafahrt (Ablauf wie im Vorbild): Überblick über die Tipps → Pins fallen ein → Kamera zoomt auf MEINEN Tipp →
// fährt entlang der Linie zum echten Ort, bis Tipp und Ort im Bild sind → Flagge fällt.
// Mit einer Vektor-Karten-ID (CONFIG.googleMapId) läuft die Fahrt stufenlos (map.moveCamera pro Bild);
// ohne sie (Rasterkarte, nur ganze Zoomstufen) in Stufen mit panTo/setZoom.

import { htmlMarker } from '../maps.js';
import { toEl, html } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { prefersReducedMotion } from '../ui/motion.js';
import { CONFIG } from '../config.js';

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
export function createResultMap(el, maps, { target, mine, others = [], padBottom = 0, padTop = 96, mapId = CONFIG.googleMapId || '' }) {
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
    ...(mapId ? { mapId } : {}),
  });
  // Stufenlose Kamerafahrt nur mit Vektorkarte (mapId) und moveCamera
  const smooth = !!mapId && typeof map.moveCamera === 'function';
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

  const ease = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);

  /** Kamera zu {center, zoom} fahren (stufenlos mit Vektorkarte, sonst über panTo/ganze Zoomstufen). */
  async function fly(to, ms, from) {
    if (dead) return;
    if (!smooth) {
      if (to.center) map.panTo(to.center);
      map.setZoom(Math.round(to.zoom));
      await sleep(ms);
      return;
    }
    const t0 = performance.now();
    await new Promise((resolve) => {
      const frame = (now) => {
        if (dead) return resolve();
        const p = Math.min(1, (now - t0) / ms);
        const e = ease(p);
        map.moveCamera({
          center: { lat: from.center.lat + (to.center.lat - from.center.lat) * e, lng: from.center.lng + (to.center.lng - from.center.lng) * e },
          zoom: from.zoom + (to.zoom - from.zoom) * e,
        });
        if (p < 1) requestAnimationFrame(frame); else resolve();
      };
      requestAnimationFrame(frame);
    });
  }

  const camNow = () => {
    const c = map.getCenter();
    return { center: { lat: typeof c.lat === 'function' ? c.lat() : c.lat, lng: typeof c.lng === 'function' ? c.lng() : c.lng }, zoom: map.getZoom() };
  };

  /** Linie vom Tipp zum Ziel wachsen lassen (parallel zur Kamera). */
  async function drawLine(ms) {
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
    if (reduced) { line.setPath([mine, target]); return; }
    const t0 = performance.now();
    await new Promise((resolve) => {
      const frame = (now) => {
        if (dead) return resolve();
        const p = Math.min(1, (now - t0) / ms);
        const e = 1 - Math.pow(1 - p, 3);
        line.setPath([mine, { lat: mine.lat + (target.lat - mine.lat) * e, lng: mine.lng + (target.lng - mine.lng) * e }]);
        if (p < 1) requestAnimationFrame(frame); else resolve();
      };
      requestAnimationFrame(frame);
    });
  }

  async function play() {
    const step = reduced ? 0 : 1;

    // Endansicht (alle Punkte im Bild) merken, dann zu einer weiter entfernten Startansicht (2 Stufen) zurückgehen
    let finalView = null;
    let startView = null;
    if (hasPoints && !reduced) {
      await Promise.race([idle, sleep(1500)]);
      if (dead) return;
      finalView = camNow();
      const z0 = Math.max(2, finalView.zoom - 2);
      if (finalView.zoom - z0 >= 1) {
        startView = { center: finalView.center, zoom: z0 };
        map.setZoom(z0);
        map.setCenter(finalView.center);
      }
    }
    await sleep(step * 350);
    if (dead) return;

    // Tipps der anderen (Party / Gegner): nacheinander einfallen lassen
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

    if (mine && startView) {
      // 1) Kamera zoomt auf meinen Tipp. Der Mittelpunkt wird um denselben Versatz verschoben wie in der Endansicht
      //    (Platz für HP-Kopf und Ergebnis-Karte), skaliert auf die Zoomstufe.
      const mid = {
        lat: (Math.min(target.lat, mine.lat, ...others.map((o) => o.lat)) + Math.max(target.lat, mine.lat, ...others.map((o) => o.lat))) / 2,
        lng: (Math.min(target.lng, mine.lng, ...others.map((o) => o.lng)) + Math.max(target.lng, mine.lng, ...others.map((o) => o.lng))) / 2,
      };
      const z1 = Math.max(startView.zoom + 1, finalView.zoom - 0.3);
      const k = Math.pow(2, finalView.zoom - z1);
      const near = {
        center: { lat: mine.lat + (finalView.center.lat - mid.lat) * k, lng: mine.lng + (finalView.center.lng - mid.lng) * k },
        zoom: z1,
      };
      await fly(near, 1100, camNow());
      if (dead) return;
      // 2) Kamerafahrt zum echten Ort, während die Linie wächst – am Ende sind Tipp und Ort im Bild
      await Promise.all([fly(finalView, 1200, camNow()), drawLine(1100)]);
      if (dead) return;
    } else {
      // Ohne Startansicht (sehr nahe Punkte, kein Tipp oder reduzierte Bewegung): nur Linie
      if (startView && !mine) await fly(finalView, 900, camNow());
      if (mine) await drawLine(900);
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
