// Copyright (C) 2026 CraftCode Studios
// SPDX-License-Identifier: AGPL-3.0-or-later
// Geoquest – „Mit Zugangscode anmelden“ (verify_jwt = false).
//
// Der Browser schickt { code }. Die Funktion sucht den SHA-256 des Codes in `access_codes`, legt beim ersten Mal
// Konto und Profil an und gibt einen Anmelde-Token zurück, den der Browser mit verifyOtp() gegen eine Sitzung tauscht.
// Secrets: keine nötig (ALLOWED_ORIGINS optional, wie bei schulplaner-login).
import { createClient } from 'npm:@supabase/supabase-js@2';

function corsHeaders(req: Request): Record<string, string> {
  const allowed = (Deno.env.get('ALLOWED_ORIGINS') ?? 'https://scharfzahn.github.io')
    .split(',').map((s) => s.trim()).filter(Boolean);
  const origin = req.headers.get('origin') ?? '';
  const ok = allowed.includes(origin) || /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin);
  return {
    'Access-Control-Allow-Origin': ok ? origin : allowed[0],
    'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Vary': 'Origin',
  };
}

function json(req: Request, status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders(req), 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
  });
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: corsHeaders(req) });
  if (req.method !== 'POST') return json(req, 405, { error: 'Nur POST.' });

  try {
    const body = await req.json().catch(() => null);
    const code = String(body?.code ?? '').toUpperCase().replace(/[\s-]/g, '');
    if (!/^[A-Z2-9]{12}$/.test(code)) return json(req, 400, { error: 'Der Code hat 12 Zeichen. Bitte prüfe deine Eingabe.' });

    const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(code));
    const hash = Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');

    const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const found = await admin.from('access_codes').select('id, name, active').eq('code_hash', hash).maybeSingle();
    if (found.error) throw found.error;
    const access = found.data;
    if (!access) return json(req, 401, { error: 'Diesen Zugangscode gibt es nicht (mehr).' });
    if (!access.active) return json(req, 403, { error: 'Dieser Zugang ist gesperrt.' });

    const email = `za-${access.id}@zugang.geoquest.invalid`;
    const profile = await admin.from('profiles').select('id').eq('provider', 'zugang')
      .eq('provider_user_id', access.id).maybeSingle();
    if (profile.error) throw profile.error;
    if (!profile.data) {
      const created = await admin.auth.admin.createUser({
        email, email_confirm: true, app_metadata: { geoquest_provider: 'zugang' }, user_metadata: { name: access.name },
      });
      // Konto schon da (abgebrochener oder gleichzeitiger erster Versuch): generateLink unten liefert es.
      if (created.error && created.error.code !== 'email_exists') throw created.error;
    }

    const link = await admin.auth.admin.generateLink({ type: 'magiclink', email });
    const tokenHash = link.data?.properties?.hashed_token;
    if (link.error || !tokenHash || !link.data.user) throw link.error ?? new Error('Kein Anmelde-Token.');

    if (!profile.data) {
      const ins = await admin.from('profiles').upsert({
        id: link.data.user.id, display_name: access.name, provider: 'zugang', provider_user_id: access.id,
      }, { onConflict: 'id', ignoreDuplicates: true });
      if (ins.error) throw ins.error;
    }
    await admin.from('access_codes').update({ last_used_at: new Date().toISOString() }).eq('id', access.id);
    return json(req, 200, { token_hash: tokenHash });
  } catch (err) {
    console.error('zugang-login', err);
    return json(req, 500, { error: 'Die Anmeldung hat nicht geklappt. Bitte versuche es noch einmal.' });
  }
});
