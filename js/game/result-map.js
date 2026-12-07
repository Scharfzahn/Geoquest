// Copyright (C) 2026 CraftCode Studios
// SPDX-License-Identifier: AGPL-3.0-or-later
// Geoquest – Ergebniskarte: echter Ort, eigener Tipp (und die der anderen), Linie zeichnet sich.
//
// Kamerafahrt (Ablauf wie im Vorbild): Überblick über die Tipps → Pins fallen ein → Kamera zoomt auf MEINEN Tipp →
// fährt entlang der Linie zum echten Ort, bis Tipp und Ort im Bild sind → Flagge fällt.
//
// Stufenlos mit Vektorkarte (CONFIG.googleMapId; renderingType wird auf VECTOR gezwungen, egal wie die ID in der
// Cloud Console eingestellt ist): Kamera per map.moveCamera in jedem Bild, Bahn nach van Wijk & Nuij („Zoom-Pan“
// in Mercator-Koordinaten, so wirkt Zoomen + Schwenken gleichmäßig), Pins als AdvancedMarkerElement (laufen ohne
// Nachziehen mit der WebGL-Karte mit). Die Endansicht wird selbst berechnet (kein fitBounds → kein Sprung am Anfang).
// Ohne Vektorkarte (keine ID, kein WebGL): Rasterkarte, Fahrt mit panTo + ganzen Zoomstufen.

import { htmlMarker } from '../maps.js';
import { toEl, html } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { prefersReducedMotion } from '../ui/motion.js';
import { CONFIG } from '../config.js';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const MAX_ZOOM = 15;
const TILE = 256;

function hue(name) {
  let h = 0;
  for (const ch of String(name)) h = (h * 31 + ch.codePointAt(0)) % 360;
  return h;
}

// ───────── Mercator-Helfer (Weltkoordinaten 0…1) ─────────

const toWorld = ({ lat, lng }) => {
  const s = Math.min(Math.max(Math.sin((lat * Math.PI) / 180), -0.9999), 0.9999);
  return { x: (lng + 180) / 360, y: 0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI) };
};
const fromWorld = ({ x, y }) => ({
  lat: (Math.atan(Math.sinh(Math.PI * (1 - 2 * y))) * 180) / Math.PI,
  lng: x * 360 - 180,
});

/** Längen so verschieben, dass alle Punkte auf derselben „Seite“ der Datumsgrenze wie das Ziel liegen. */
const unwrap = (p, ref) => ({ lat: p.lat, lng: p.lng + 360 * Math.round((ref.lng - p.lng) / 360) });

/**
 * Ansicht, die alle Punkte mit Rändern zeigt (wie fitBounds, aber gerechnet, damit die Karte gleich am Start
 * in der Überblicks-Ansicht stehen kann). Liefert { c:{x,y} (Weltkoordinaten), z }.
 */
function fitView(points, W, H, pad) {
  const ws = points.map(toWorld);
  const minX = Math.min(...ws.map((p) => p.x)); const maxX = Math.max(...ws.map((p) => p.x));
  const minY = Math.min(...ws.map((p) => p.y)); const maxY = Math.max(...ws.map((p) => p.y));
  const iw = Math.max(40, W - pad.left - pad.right);
  const ih = Math.max(40, H - pad.top - pad.bottom);
  const dx = Math.max(maxX - minX, 1e-9); const dy = Math.max(maxY - minY, 1e-9);
  let z = Math.log2(Math.min(iw / (dx * TILE), ih / (dy * TILE)));
  z = Math.min(MAX_ZOOM, Math.max(1, z));
  const scale = TILE * 2 ** z;
  // Die Mitte der Punkte soll in der Mitte des freien Bereichs liegen → Kartenmitte um den Rand-Unterschied verschieben
  const c = {
    x: (minX + maxX) / 2 + (pad.right - pad.left) / 2 / scale,
    y: (minY + maxY) / 2 + (pad.bottom - pad.top) / 2 / scale,
  };
  return { c, z };
}

/**
 * Van-Wijk-&-Nuij-Interpolation zwischen zwei Ansichten (gleichmäßige Wahrnehmung von Zoomen + Schwenken).
 * Ansicht = { c:{x,y}, z }, W = Breite der Karte in px. Liefert t ↦ Ansicht.
 */
function zoomPan(a, b, W) {
  const rho = Math.SQRT2;
  const wa = W / (TILE * 2 ** a.z); const wb = W / (TILE * 2 ** b.z);
  const dx = b.c.x - a.c.x; const dy = b.c.y - a.c.y;
  const d2 = dx * dx + dy * dy; const d1 = Math.sqrt(d2);
  const view = (c, w) => ({ c, z: Math.log2(W / (TILE * w)) });
  if (d1 < 1e-12) {
    // Nur zoomen
    const S = Math.log(wb / wa) / rho;
    return (t) => view({ x: a.c.x, y: a.c.y }, wa * Math.exp(rho * t * S));
  }
  const b0 = (wb * wb - wa * wa + rho ** 4 * d2) / (2 * wa * rho * rho * d1);
  const b1 = (wb * wb - wa * wa - rho ** 4 * d2) / (2 * wb * rho * rho * d1);
  const r0 = Math.log(Math.sqrt(b0 * b0 + 1) - b0);
  const r1 = Math.log(Math.sqrt(b1 * b1 + 1) - b1);
  const S = (r1 - r0) / rho;
  if (!Number.isFinite(S) || !Number.isFinite(r0)) {
    // Rechen-Ausreißer (extreme Werte): linear statt Van Wijk
    return (t) => ({ c: { x: a.c.x + dx * t, y: a.c.y + dy * t }, z: a.z + (b.z - a.z) * t });
  }
  return (t) => {
    const s = t * S;
    const coshr0 = Math.cosh(r0);
    const u = (wa / (rho * rho * d1)) * (coshr0 * Math.tanh(rho * s + r0) - Math.sinh(r0));
    return view({ x: a.c.x + u * dx, y: a.c.y + u * dy }, (wa * coshr0) / Math.cosh(rho * s + r0));
  };
}

const ease = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
const easeOut = (t) => 1 - Math.pow(1 - t, 3);

/**
 * @param {HTMLElement} el   Container der Karte
 * @param {object} maps      google.maps
 * @param {{ target:{lat,lng}, mine:{lat,lng}|null, others:Array<{lat,lng,name}>, padBottom:number, padTop?:number,
 *           mapId?:string, beforePlay?:() => Promise<void>, onTravel?:() => void }} data
 *   `beforePlay` läuft, wenn die Karte in der Startansicht steht und die Kacheln da sind (z. B. Überblenden
 *   vom Street-View-Bild); erst danach fallen die Pins und die Kamera fährt. `onTravel` meldet den Beginn der Fahrt
 *   zum echten Ort (dort zählen im Vorbild schon die Punkte hoch).
 * @returns {{ map, ready: Promise<void>, done: Promise<void>, destroy() }}
 */
export function createResultMap(el, maps, { target, mine, others = [], padBottom = 0, padTop = 96, mapId = CONFIG.googleMapId || '', beforePlay = null, onTravel = null }) {
  const reduced = prefersReducedMotion();
  const W = el.clientWidth || window.innerWidth;
  const H = el.clientHeight || window.innerHeight;

  // Punkte auf eine Seite der Datumsgrenze holen (nur für die Kamera/Linie; Pins stehen an der echten Stelle)
  const mineU = mine ? unwrap(mine, target) : null;
  const othersU = others.map((o) => unwrap(o, target));
  const hasPoints = !!(mine || others.length);
  const pad = { top: padTop, left: 48, right: 48, bottom: padBottom + 32 };
  const finalV = hasPoints ? fitView([target, ...(mineU ? [mineU] : []), ...othersU], W, H, pad) : { c: toWorld(target), z: 5 };
  // Überblick am Anfang: zwei Stufen weiter weg (bei sehr nahen Punkten weniger)
  const startV = { c: finalV.c, z: Math.max(1.5, finalV.z - 2) };
  const first = reduced ? finalV : startV;

  const vector = !!mapId && !!maps.RenderingType;
  const map = new maps.Map(el, {
    center: fromWorld(first.c),
    zoom: vector ? first.z : Math.round(first.z),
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
    // Vektor erzwingen (unabhängig von der Einstellung der Karten-ID) – nur damit geht Bruchzoom
    ...(vector ? { renderingType: maps.RenderingType.VECTOR, isFractionalZoomEnabled: true } : {}),
  });

  const added = [];
  let line = null;
  let dead = false;
  let userMoved = false;
  // Greift die Person selbst in die Karte, hört die Kamerafahrt auf (sonst kämpft die Animation gegen den Finger)
  const stopOnTouch = () => { userMoved = true; };
  for (const ev of ['pointerdown', 'wheel', 'touchstart']) el.addEventListener(ev, stopOnTouch, { passive: true, capture: true });

  /** Kacheln der Startansicht sind da (höchstens 2 s warten). */
  const ready = Promise.race([
    new Promise((resolve) => maps.event.addListenerOnce(map, 'tilesloaded', resolve)),
    sleep(2000),
  ]);

  /** Läuft die Karte wirklich als Vektorkarte (WebGL da, ID gültig)? */
  const isSmooth = () => vector && typeof map.moveCamera === 'function'
    && (typeof map.getRenderingType !== 'function' || map.getRenderingType() === maps.RenderingType.VECTOR);

  /** Marker-Klasse: AdvancedMarkerElement auf der Vektorkarte (synchron mit WebGL), sonst eigenes OverlayView. */
  let makeMarker = null;
  async function markerFactory() {
    if (isSmooth()) {
      try {
        const lib = maps.marker?.AdvancedMarkerElement ? maps.marker : await maps.importLibrary('marker');
        if (lib?.AdvancedMarkerElement) {
          return (position, element, zIndex) => {
            const wrap = document.createElement('div');
            wrap.className = 'map-marker map-marker--adv';
            wrap.appendChild(element);
            const m = new lib.AdvancedMarkerElement({ map, position, content: wrap, zIndex });
            return { remove: () => { m.map = null; } };
          };
        }
      } catch (err) { console.warn('AdvancedMarkerElement', err); }
    }
    const Marker = htmlMarker();
    return (position, element, zIndex) => new Marker({ map, position, element, zIndex });
  }
  const add = (position, element, zIndex) => {
    const m = makeMarker(position, element, zIndex);
    added.push(m);
    return m;
  };

  const setView = (v) => map.moveCamera({ center: fromWorld(v.c), zoom: v.z });

  /**
   * Eine Kamerafahrt `a → b` in `ms`. `onFrame(e)` läuft in jedem Bild mit (für die Linie).
   * Stufenlos: Van-Wijk-Bahn, Ease-In-Out. Rasterkarte: panTo + ganze Zoomstufe, Linie trotzdem flüssig.
   */
  async function fly(a, b, ms, onFrame = null) {
    if (dead) return;
    const smooth = isSmooth();
    if (!smooth && !userMoved) {
      map.panTo(fromWorld(b.c));
      map.setZoom(Math.round(b.z));
    }
    const path = smooth ? zoomPan(a, b, W) : null;
    const t0 = performance.now();
    await new Promise((resolve) => {
      const frame = (now) => {
        if (dead) return resolve();
        const p = Math.min(1, (now - t0) / ms);
        if (path && !userMoved) setView(path(ease(p)));
        onFrame?.(p);
        if (p < 1) requestAnimationFrame(frame); else resolve();
      };
      requestAnimationFrame(frame);
    });
  }

  function makeLine() {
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
  }
  const lineTo = (e) => line?.setPath([mineU, { lat: mineU.lat + (target.lat - mineU.lat) * e, lng: mineU.lng + (target.lng - mineU.lng) * e }]);

  async function play() {
    makeMarker = await markerFactory();
    if (dead) return;
    await ready;
    if (dead) return;
    if (beforePlay) await beforePlay();
    if (dead) return;
    const step = reduced ? 0 : 1;
    if (step) await sleep(150);

    // Tipps der anderen (Party / Gegner): nacheinander einfallen lassen
    others.forEach((o, i) => {
      add(o, toEl(html`<div class="pin pin--other is-drop" style="--hue:${hue(o.name)};animation-delay:${step * i * 90}ms">${icon('pin')}<span class="pin__label">${o.name}</span></div>`), 3);
    });
    // Eigener Tipp
    if (mine) {
      add(mine, toEl(html`<div class="pin pin--me is-drop" style="animation-delay:${step * Math.min(others.length, 6) * 90}ms">${icon('pin')}<span class="pin__label">Du</span></div>`), 6);
    }
    if (mine || others.length) await sleep(step * (550 + Math.min(others.length, 6) * 90));
    if (dead) return;

    if (mine) makeLine();
    if (reduced) {
      lineTo(1);
    } else if (mine && finalV.z - startV.z >= 0.5) {
      // 1) Kamera zoomt auf meinen Tipp; Mittelpunkt mit demselben Versatz wie in der Endansicht (Platz für HP-Kopf/Ergebnis)
      const zNear = Math.min(MAX_ZOOM + 1, finalV.z + 0.6);
      const k = 2 ** (finalV.z - zNear);
      const mw = toWorld(mineU);
      const mid = {
        x: (Math.min(...[target, mineU, ...othersU].map((p) => toWorld(p).x)) + Math.max(...[target, mineU, ...othersU].map((p) => toWorld(p).x))) / 2,
        y: (Math.min(...[target, mineU, ...othersU].map((p) => toWorld(p).y)) + Math.max(...[target, mineU, ...othersU].map((p) => toWorld(p).y))) / 2,
      };
      const nearV = { c: { x: mw.x + (finalV.c.x - mid.x) * k, y: mw.y + (finalV.c.y - mid.y) * k }, z: zNear };
      await fly(startV, nearV, 1150);
      if (dead) return;
      onTravel?.();
      // 2) Entlang der Linie zum echten Ort: Linie wächst im selben Takt, am Ende sind Tipp und Ort im Bild
      await fly(nearV, finalV, 1500, (p) => lineTo(easeOut(Math.min(1, p * 1.08))));
    } else {
      // Kein eigener Tipp (oder Punkte liegen so nah, dass es nichts zu fahren gibt): Kamera zur Endansicht, Linie wächst
      onTravel?.();
      await fly(startV, finalV, mine ? 1000 : 1200, mine ? (p) => lineTo(easeOut(p)) : null);
    }
    if (dead) return;
    lineTo(1);

    // Der echte Ort kommt zuletzt – mit dem größten Auftritt
    add(target, toEl(html`<div class="pin pin--target is-drop">${icon('flag')}</div>`), 7);
    await sleep(step * 450);
  }

  const done = play().catch((err) => { console.warn('Ergebnis-Animation', err); });

  return {
    map,
    ready,
    done,
    destroy() {
      dead = true;
      for (const ev of ['pointerdown', 'wheel', 'touchstart']) el.removeEventListener(ev, stopOnTouch, { capture: true });
      line?.setMap(null);
      added.forEach((m) => m.remove());
    },
  };
}
