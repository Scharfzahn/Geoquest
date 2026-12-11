// Copyright (C) 2026 CraftCode Studios
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// Soundeffekte – komplett im Browser per Web Audio erzeugt (keine Audiodateien, keine Fremdlizenzen).
// Stumm schalten: Knöpfe mit [data-sound-toggle] (Zustand in localStorage 'geoquest:sound' = 'on' | 'off').
// Der AudioContext entsteht erst bei der ersten Nutzer-Geste (Browser-Regel, sonst Konsolenwarnung);
// Töne davor werden still verworfen.

import { html } from './dom.js';
import { icon } from './icons.js';

const KEY = 'geoquest:sound';
// Handylautsprecher geben leise/tiefe Töne kaum wieder: lauterer Master, dahinter ein Kompressor (kein Übersteuern).
const VOLUME = 1;
let ctx = null;
let master = null;
let noiseBuf = null;

/**
 * iOS: Der Stumm-Schalter am Gerät schaltet Web Audio sonst komplett aus. `navigator.audioSession.type = 'playback'`
 * (Safari ab 16.4) stellt die Sitzung auf „Wiedergabe“ – dann kommt auch bei Stumm-Schalter Ton.
 */
function playbackSession() {
  try { if (navigator.audioSession) navigator.audioSession.type = 'playback'; } catch { /* nicht überall da */ }
}

export function isMuted() {
  try { return localStorage.getItem(KEY) === 'off'; } catch { return false; }
}

export function setMuted(muted) {
  try { localStorage.setItem(KEY, muted ? 'off' : 'on'); } catch { /* privat-Modus */ }
  if (master) master.gain.value = muted ? 0 : VOLUME;
  document.querySelectorAll('[data-sound-toggle]').forEach(syncToggle);
}

function create() {
  if (ctx) return ctx;
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return null;
  try {
    ctx = new AC();
  } catch {
    return null;
  }
  master = ctx.createGain();
  master.gain.value = isMuted() ? 0 : VOLUME;
  const comp = ctx.createDynamicsCompressor();
  comp.threshold.value = -14; comp.knee.value = 12; comp.ratio.value = 6; comp.attack.value = 0.002; comp.release.value = 0.15;
  master.connect(comp).connect(ctx.destination);
  return ctx;
}

/** Läuft in jeder Nutzer-Geste: Kontext anlegen/aufwecken und – wichtig für iOS – einmal Stille abspielen. */
function unlock() {
  if (isMuted()) return;
  playbackSession();
  const c = create();
  if (!c) return;
  if (c.state !== 'running') c.resume().catch(() => {});
  // iOS schaltet den Kontext erst frei, wenn in einer Geste wirklich etwas gespielt wurde
  if (!unlock.primed) {
    unlock.primed = true;
    try {
      const src = c.createBufferSource();
      src.buffer = c.createBuffer(1, 1, 22050);
      src.connect(c.destination);
      src.start(0);
    } catch { /* egal */ }
  }
}
// pointerdown allein zählt auf iOS nicht als Geste für Audio – deshalb auch touchstart/touchend/click.
for (const ev of ['pointerdown', 'touchstart', 'touchend', 'click', 'keydown']) {
  document.addEventListener(ev, unlock, { capture: true, passive: true });
}
// Nach Tab-/App-Wechsel oder Anruf ist der Kontext oft „suspended“/„interrupted“ → bei Rückkehr wieder aufwecken.
document.addEventListener('visibilitychange', () => {
  if (!document.hidden && ctx && ctx.state !== 'running' && !isMuted()) ctx.resume().catch(() => {});
});

/** Nur spielen, wenn der Kontext läuft; sonst aufwecken versuchen (klappt nach einer Geste, der Ton geht dann verloren). */
function ready() {
  if (!ctx || isMuted()) return null;
  if (ctx.state !== 'running') { ctx.resume().catch(() => {}); return null; }
  return ctx;
}

/** Ein Ton mit Hüllkurve. `to` = Zielfrequenz (Glissando). */
function tone(c, { freq, to, type = 'sine', at = 0, dur = 0.15, vol = 0.5, attack = 0.005 }) {
  const t = c.currentTime + at;
  const osc = c.createOscillator();
  const g = c.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, t);
  if (to) osc.frequency.exponentialRampToValueAtTime(to, t + dur);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(vol, t + attack);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  osc.connect(g).connect(master);
  osc.start(t);
  osc.stop(t + dur + 0.02);
}

/** Rauschen durch einen Tief-/Hochpass (Aufprall, Wusch, Klick). */
function noise(c, { at = 0, dur = 0.25, vol = 0.5, freq = 800, to, filter = 'lowpass' }) {
  if (!noiseBuf) {
    noiseBuf = c.createBuffer(1, c.sampleRate, c.sampleRate);
    const d = noiseBuf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  }
  const t = c.currentTime + at;
  const src = c.createBufferSource();
  src.buffer = noiseBuf;
  const f = c.createBiquadFilter();
  f.type = filter;
  f.frequency.setValueAtTime(freq, t);
  if (to) f.frequency.exponentialRampToValueAtTime(to, t + dur);
  const g = c.createGain();
  g.gain.setValueAtTime(vol, t);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  src.connect(f).connect(g).connect(master);
  src.start(t);
  src.stop(t + dur + 0.02);
}

const SOUNDS = {
  /** Screenshot (Geo-Bingo): kurzes Auslöser-Klicken. */
  shutter(c) {
    noise(c, { dur: 0.05, vol: 0.5, freq: 3500, filter: 'highpass' });
    tone(c, { freq: 1900, to: 700, dur: 0.045, vol: 0.18 });
    noise(c, { at: 0.07, dur: 0.07, vol: 0.4, freq: 2400, filter: 'highpass' });
    tone(c, { freq: 1300, to: 480, at: 0.07, dur: 0.06, vol: 0.14 });
  },
  /** Pin auf die Karte gesetzt: kurzes „Plopp“. */
  pin(c) { tone(c, { freq: 420, to: 900, dur: 0.09, vol: 0.35 }); },
  /** Tipp abgegeben: zwei Töne aufwärts. */
  guess(c) {
    tone(c, { freq: 660, type: 'triangle', dur: 0.12, vol: 0.4 });
    tone(c, { freq: 990, type: 'triangle', at: 0.09, dur: 0.22, vol: 0.4 });
  },
  /** Neue Runde: Wusch + kleiner Akkord. */
  round(c) {
    noise(c, { dur: 0.45, vol: 0.18, freq: 300, to: 2400 });
    [523, 659, 784].forEach((f, i) => tone(c, { freq: f, type: 'triangle', at: 0.18 + i * 0.07, dur: 0.35, vol: 0.22 }));
  },
  /**
   * Countdown-Tick, einmal pro Sekunde, immer gleich (kein Hochziehen, kein Doppelton): ein trockener Klick mit
   * kurzem dumpfem Anschlag und einem leisen, metallischen Nachklang (unharmonische Obertöne um 1,8 / 2,65 / 3,55 / 4,6 kHz,
   * ~0,4 s). Nach einem Vergleich mit einer Aufnahme eines Duell-Countdowns anderer Geo-Spiele nachgebaut (nichts kopiert).
   * `n` = verbleibende Sekunden; in den letzten drei etwas kräftiger.
   */
  tick(c, n = 10) {
    const k = n <= 3 ? 1 : 0.75;
    noise(c, { dur: 0.012, vol: 0.5 * k, freq: 1800, filter: 'highpass' });
    tone(c, { freq: 190, to: 95, dur: 0.05, vol: 0.45 * k, attack: 0.002 });
    // Nachklang kurz und leise (Messung am Vorbild: Ticks ~15 dB leiser als Start-Gong und Schlussglocke, ~0,2 s)
    [[1800, 0.2], [2650, 0.15], [3550, 0.09], [4600, 0.05]].forEach(([f, v], i) => {
      tone(c, { freq: f, dur: 0.28 - i * 0.05, vol: v * k, attack: 0.002 });
    });
  },
  tickHigh(c, n = 3) { SOUNDS.tick(c, n); },
  /**
   * Start des Countdowns (Duell: Gegner hat getippt; sonst 15 s vor Schluss): heller Glockenschlag wie bei einer
   * Tischglocke/Weckeruhr – im Vorbild ist der erste Schlag hell (Energie zwischen ~1,2 und 4,5 kHz), ~15 dB lauter
   * als die Ticks, und fällt in ~0,65 s um 20 dB ab. Selbst synthetisiert: Metall-Klick, dann unharmonische
   * Glocken-Partiale, je zwei leicht verstimmt (Schwebung = „schimmernder“ Metallklang), dazu ein kurzer, tiefer
   * Körper, damit er auf Handylautsprechern nicht dünn klingt. Etwas tiefer als die Schlussglocke (`timeUp`).
   */
  gong(c) {
    noise(c, { dur: 0.03, vol: 0.6, freq: 2500, filter: 'highpass' });
    noise(c, { dur: 0.09, vol: 0.25, freq: 5000, to: 1200 });
    tone(c, { freq: 240, to: 160, dur: 0.18, vol: 0.45, attack: 0.002 });
    // [Frequenz, Lautstärke, Dauer bis zur Stille] – Dauer ~4× die −20-dB-Zeit
    [
      [1245, 0.42, 2.4], [1251, 0.3, 2.2],
      [1980, 0.3, 1.7], [1988, 0.2, 1.5],
      [2690, 0.24, 1.2],
      [3440, 0.16, 0.9], [4300, 0.1, 0.6],
      [622, 0.16, 1.4],
    ].forEach(([f, v, d]) => tone(c, { freq: f, dur: d, vol: v, attack: 0.0015 }));
  },
  /** Gegner hat getippt – Countdown läuft: Alarm. */
  alarm(c) {
    [0, 0.16].forEach((at) => {
      tone(c, { freq: 880, type: 'sawtooth', at, dur: 0.12, vol: 0.16 });
      tone(c, { freq: 660, type: 'sawtooth', at: at + 0.08, dur: 0.1, vol: 0.12 });
    });
  },
  /** Zeit abgelaufen: heller Glockenschlag (Obertöne ~1,65 / 2,5 / 3,3 / 4,2 kHz, klingt ~1,5 s aus) auf einem Klick. */
  timeUp(c) {
    noise(c, { dur: 0.015, vol: 0.5, freq: 1500, filter: 'highpass' });
    [[1650, 0.45, 1.6], [2500, 0.3, 1.2], [3300, 0.22, 0.9], [4200, 0.14, 0.6], [830, 0.25, 1.4]].forEach(([f, v, d]) => {
      tone(c, { freq: f, dur: d, vol: v, attack: 0.002 });
    });
  },
  /** Echter Ort erscheint (Flagge fällt). */
  reveal(c) { noise(c, { dur: 0.18, vol: 0.25, freq: 500, to: 120 }); tone(c, { freq: 180, to: 90, dur: 0.18, vol: 0.4 }); },
  /** Punkte-Balken: Aufwärts-Glissando, Höhe je nach Ergebnis (0–1), am Ende ein Klang. */
  score(c, frac = 0) {
    const top = 300 + 900 * frac;
    tone(c, { freq: 220, to: top, type: 'triangle', dur: 0.7, vol: 0.18, attack: 0.05 });
    if (frac >= 0.98) [1047, 1319, 1568, 2093].forEach((f, i) => tone(c, { freq: f, type: 'triangle', at: 0.7 + i * 0.08, dur: 0.4, vol: 0.22 }));
    else if (frac >= 0.5) tone(c, { freq: top * 1.5, type: 'triangle', at: 0.7, dur: 0.4, vol: 0.25 });
    else tone(c, { freq: top, type: 'sine', at: 0.7, dur: 0.3, vol: 0.2 });
  },
  /** Duell-Treffer: Aufprall (stärker, wenn es mich trifft). */
  hit(c, me = false) {
    noise(c, { dur: me ? 0.4 : 0.28, vol: me ? 0.6 : 0.4, freq: 1200, to: 80 });
    tone(c, { freq: me ? 150 : 220, to: 45, dur: me ? 0.45 : 0.3, vol: me ? 0.6 : 0.4 });
  },
  /** Sieg: Fanfare. */
  win(c) {
    [[523, 0], [659, 0.12], [784, 0.24], [1047, 0.38]].forEach(([f, at]) => tone(c, { freq: f, type: 'triangle', at, dur: at > 0.3 ? 0.7 : 0.18, vol: 0.3 }));
    tone(c, { freq: 1568, type: 'sine', at: 0.38, dur: 0.7, vol: 0.12 });
  },
  /** Niederlage: abwärts. */
  lose(c) { [[392, 0], [330, 0.2], [262, 0.4]].forEach(([f, at]) => tone(c, { freq: f, type: 'triangle', at, dur: at > 0.3 ? 0.7 : 0.25, vol: 0.28 })); },
  /** Endabrechnung (Party/Solo). */
  finish(c) { [523, 659, 784, 1047, 1319].forEach((f, i) => tone(c, { freq: f, type: 'triangle', at: i * 0.07, dur: 0.5, vol: 0.2 })); },
};

/** Soundeffekt abspielen: `play('pin')`, `play('score', 0.8)`, `play('hit', true)`. */
export function play(name, ...args) {
  const c = ready();
  if (!c || !SOUNDS[name]) return;
  try { SOUNDS[name](c, ...args); } catch { /* Ton ist nie wichtig genug für einen Fehler */ }
}

// ───────────────────────── Knopf „Ton an/aus“ ─────────────────────────

function syncToggle(btn) {
  const muted = isMuted();
  btn.setAttribute('aria-pressed', String(muted));
  btn.setAttribute('aria-label', muted ? 'Ton einschalten' : 'Ton ausschalten');
  btn.title = muted ? 'Ton einschalten' : 'Ton ausschalten';
  btn.querySelector('use')?.setAttribute('href', `img/icons.svg#i-${muted ? 'sound-off' : 'sound'}`);
}

/** Markup für einen Ton-Knopf (Klassen frei wählbar). */
export function soundToggleMarkup(cls = 'btn btn--ghost btn--icon btn--round') {
  const muted = isMuted();
  const label = muted ? 'Ton einschalten' : 'Ton ausschalten';
  return html`<button class="${cls}" type="button" data-sound-toggle aria-pressed="${String(muted)}" aria-label="${label}" title="${label}">${icon(muted ? 'sound-off' : 'sound')}</button>`;
}

document.addEventListener('click', (e) => {
  const btn = e.target.closest?.('[data-sound-toggle]');
  if (!btn) return;
  setMuted(!isMuted());
  if (!isMuted()) {
    unlock();
    // Kontext läuft evtl. erst nach resume(): danach als Hörprobe ein Ton
    if (ctx) ctx.resume().then(() => play('pin')).catch(() => {});
  }
});
