// Copyright (C) 2026 CraftCode Studios
// SPDX-License-Identifier: AGPL-3.0-or-later
// Geoquest – Supabase-Client. Die Bibliothek liegt lokal in vendor/supabase.js (MIT, kein CDN)
// und wird in index.html als normales Skript geladen (setzt window.supabase).

import { CONFIG } from './config.js';

function createSupabase() {
  const lib = window.supabase;
  if (!lib || typeof lib.createClient !== 'function') {
    console.error('Supabase-Bibliothek fehlt: vendor/supabase.js wurde nicht geladen.');
    return null;
  }
  return lib.createClient(CONFIG.supabaseUrl, CONFIG.supabaseKey, {
    auth: {
      // PKCE: Twitch kommt mit ?code=… zurück statt mit #access_token=…, damit das
      // Hash-Routing (#/…) nicht gestört wird.
      flowType: 'pkce',
      detectSessionInUrl: true,
      persistSession: true,
      autoRefreshToken: true,
      storageKey: 'geoquest-auth',
    },
    realtime: { params: { eventsPerSecond: 10 } },
  });
}

/** Der gemeinsame Client (oder null, falls die Bibliothek nicht geladen werden konnte). */
export const sb = createSupabase();
