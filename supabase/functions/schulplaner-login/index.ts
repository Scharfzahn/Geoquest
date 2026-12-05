// Copyright (C) 2026 CraftCode Studios
// SPDX-License-Identifier: AGPL-3.0-or-later
// Geoquest – „Mit Schulplaner anmelden“.
//
// Der Browser schickt den Ausweis, den der Schulplaner ausgestellt hat
// (base64url(JSON) + "." + base64url(HMAC-SHA256(Schlüssel, base64url(JSON)))).
// Diese Funktion prüft Unterschrift, Ablauf, Empfänger und die Einmal-Kennung,
// legt (falls nötig) Konto und Profil an und gibt einen Anmelde-Token zurück,
// den der Browser mit supabase.auth.verifyOtp() gegen eine Sitzung tauscht.
//
// Secrets (Supabase → Edge Functions → Secrets):
//   SCHULPLANER_KEY   Schlüssel aus dem Schulplaner (Verwaltung → Einstellungen → Geoquest)
//   ALLOWED_ORIGINS   optional, kommagetrennt, z. B. https://scharfzahn.github.io
import { createClient } from 'npm:@supabase/supabase-js@2';

const encoder = new TextEncoder();

const b64urlToBytes = (s: string): Uint8Array => {
  const b64 = s.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(s.length / 4) * 4, '=');
  const bin = atob(b64);
  return Uint8Array.from(bin, (c) => c.charCodeAt(0));
};
const hexToBytes = (hex: string): Uint8Array => {
  if (!/^[0-9a-f]+$/i.test(hex) || hex.length % 2) throw new Error('Schlüssel ist kein Hex.');
  return Uint8Array.from(hex.match(/../g)!.map((h) => parseInt(h, 16)));
};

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
    const keyHex = Deno.env.get('SCHULPLANER_KEY');
    if (!keyHex) return json(req, 503, { error: 'Die Schulplaner-Anmeldung ist noch nicht eingerichtet.' });

    const body = await req.json().catch(() => ({}));
    const ausweis = typeof body.ausweis === 'string' ? body.ausweis : '';
    const nonce = typeof body.nonce === 'string' ? body.nonce : '';
    const [payloadB64, sigB64, ...rest] = ausweis.split('.');
    if (!payloadB64 || !sigB64 || rest.length || ausweis.length > 2000 || !/^[A-Za-z0-9_-]{16,80}$/.test(nonce)) {
      return json(req, 400, { error: 'Der Ausweis ist ungültig.' });
    }

    // 1. Unterschrift prüfen (zeitkonstant über crypto.subtle.verify)
    const key = await crypto.subtle.importKey(
      'raw', hexToBytes(keyHex), { name: 'HMAC', hash: 'SHA-256' }, false, ['verify'],
    );
    const sigOk = await crypto.subtle.verify('HMAC', key, b64urlToBytes(sigB64), encoder.encode(payloadB64));
    if (!sigOk) return json(req, 401, { error: 'Der Ausweis ist nicht echt.' });

    // 2. Inhalt prüfen
    const p = JSON.parse(new TextDecoder().decode(b64urlToBytes(payloadB64)));
    const now = Math.floor(Date.now() / 1000);
    if (p.v !== 1 || p.aud !== 'geoquest') return json(req, 401, { error: 'Der Ausweis ist nicht für Geoquest.' });
    if (typeof p.exp !== 'number' || p.exp < now || typeof p.iat !== 'number' || p.iat > now + 60) {
      return json(req, 401, { error: 'Der Ausweis ist abgelaufen. Bitte noch einmal anmelden.' });
    }
    if (p.nonce !== nonce) return json(req, 401, { error: 'Der Ausweis gehört zu einer anderen Anfrage.' });
    const sub = String(p.sub ?? '');
    if (!/^[A-Za-z0-9_-]{1,64}$/.test(sub)) return json(req, 400, { error: 'Ungültige Kennung.' });
    const name = String(p.name ?? '').trim().slice(0, 40) || 'Schulplaner-Nutzer';

    const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
      auth: { persistSession: false, autoRefreshToken: false },
    });

    // 3. Nur einmal benutzbar
    const used = await admin.from('used_nonces').insert({ nonce });
    if (used.error) return json(req, 401, { error: 'Dieser Ausweis wurde schon benutzt.' });
    await admin.from('used_nonces').delete().lt('created_at', new Date(Date.now() - 24 * 3600 * 1000).toISOString());

    // 4. Konto und Profil
    const email = `sp-${sub.toLowerCase()}@schulplaner.geoquest.invalid`;
    const existing = await admin.from('profiles').select('id').eq('provider', 'schulplaner')
      .eq('provider_user_id', sub).maybeSingle();
    if (existing.data) {
      await admin.from('profiles').update({ display_name: name }).eq('id', existing.data.id);
    } else {
      const created = await admin.auth.admin.createUser({
        email,
        email_confirm: true,
        app_metadata: { geoquest_provider: 'schulplaner', schulplaner_id: sub },
        user_metadata: { name },
      });
      if (created.error || !created.data.user) {
        console.error('createUser', created.error?.message);
        return json(req, 500, { error: 'Konto konnte nicht angelegt werden.' });
      }
      const ins = await admin.from('profiles').insert({
        id: created.data.user.id, display_name: name, provider: 'schulplaner', provider_user_id: sub,
      });
      if (ins.error) {
        console.error('profile', ins.error.message);
        return json(req, 500, { error: 'Profil konnte nicht angelegt werden.' });
      }
    }

    // 5. Anmelde-Token (der Browser tauscht ihn mit verifyOtp gegen eine Sitzung)
    const link = await admin.auth.admin.generateLink({ type: 'magiclink', email });
    const tokenHash = link.data?.properties?.hashed_token;
    if (link.error || !tokenHash) {
      console.error('generateLink', link.error?.message);
      return json(req, 500, { error: 'Anmeldung konnte nicht vorbereitet werden.' });
    }
    return json(req, 200, { token_hash: tokenHash, name });
  } catch (err) {
    console.error(err);
    return json(req, 400, { error: 'Der Ausweis konnte nicht gelesen werden.' });
  }
});
