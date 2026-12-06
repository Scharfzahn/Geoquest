// Copyright (C) 2026 CraftCode Studios
// SPDX-License-Identifier: AGPL-3.0-or-later
// Geoquest – Aufrufe der Datenbank-Funktionen (RPC) mit verständlichen deutschen Fehlern.

import { sb } from './supabase.js';

/** Fehler mit lesbarer Meldung; `code` ist der Postgres-/HTTP-Code, falls vorhanden. */
export class ApiError extends Error {
  constructor(message, code = '') {
    super(message);
    this.name = 'ApiError';
    this.code = code;
  }
}

/** Meldung für Menschen. Die Datenbank wirft ihre Regeln bereits auf Deutsch (z. B. „Der Raum ist voll.“). */
export function friendlyMessage(error) {
  const msg = String(error?.message ?? '');
  if (!sb) return 'Die Verbindung zu Geoquest ist nicht möglich (Bibliothek fehlt).';
  if (/failed to fetch|networkerror|load failed|network request failed/i.test(msg)) {
    return 'Keine Verbindung zum Server. Bitte prüfe dein Internet und versuche es noch einmal.';
  }
  // Die Regeln der Datenbank (raise exception …) sind schon deutsch: P0001 = Standardcode, dazu 28000/42501.
  // Alles andere (technische Texte) nicht anzeigen.
  if (['P0001', '28000', '42501'].includes(error?.code)) return msg;
  return 'Das hat nicht geklappt. Bitte versuche es noch einmal.';
}

/** Datenbank-Funktion aufrufen. Wirft ApiError mit deutscher Meldung. */
export async function rpc(name, args = {}) {
  if (!sb) throw new ApiError(friendlyMessage(null));
  let res;
  try {
    res = await sb.rpc(name, args);
  } catch (err) {
    throw new ApiError(friendlyMessage(err));
  }
  if (res.error) {
    console.warn(`rpc ${name}:`, res.error);
    throw new ApiError(friendlyMessage(res.error), res.error.code ?? '');
  }
  return res.data;
}
