// Copyright (C) 2026 CraftCode Studios
// SPDX-License-Identifier: AGPL-3.0-or-later
// Geoquest – Uhrabgleich mit dem Server. Countdowns laufen nach der Serveruhr (ends_at),
// nicht nach der Uhr des Geräts: offset = Serverzeit − Gerätezeit (in ms).

import { rpc } from './api.js';

let offset = 0;
let synced = false;

/** Serverzeit abfragen (Mittelwert aus Hin- und Rückweg gleicht die Laufzeit aus). */
export async function syncClock() {
  try {
    const t0 = Date.now();
    const iso = await rpc('server_time');
    const t1 = Date.now();
    const server = Date.parse(iso);
    if (Number.isFinite(server)) {
      offset = server - (t0 + t1) / 2;
      synced = true;
    }
  } catch (err) {
    console.warn('Uhrabgleich nicht möglich, nutze Gerätezeit', err);
  }
  return offset;
}

export const isClockSynced = () => synced;

/** Aktuelle Serverzeit in ms (Unix). */
export const serverNow = () => Date.now() + offset;

/** Millisekunden bis zu einem Zeitstempel (ISO-Text) der Serveruhr; null = kein Zeitpunkt. */
export function msUntil(iso) {
  if (!iso) return null;
  const t = Date.parse(iso);
  return Number.isFinite(t) ? t - serverNow() : null;
}
