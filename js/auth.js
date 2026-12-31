// Copyright (C) 2026 CraftCode Studios
// SPDX-License-Identifier: AGPL-3.0-or-later
// Geoquest – Anmeldung: Twitch (Supabase OAuth), Schulplaner (Ausweis + Edge Function) und Zugangscode (Edge Function).
//
// Zustand: getAuth() → { status: 'loading' | 'out' | 'in', user, profile, notice }
//   notice = { kind: 'denied' | 'error' | 'info', message, retry? } – Hinweis für die Login-Seite.
// Ändert sich, WER angemeldet ist, feuert das Dokument `geoquest:auth` (Token-Erneuerungen nicht).
// Der Router wartet auf authReady(), bevor er die erste Ansicht zeigt.

import { CONFIG } from './config.js';
import { sb } from './supabase.js';
import { rpc, friendlyMessage } from './api.js';
import { toast } from './ui/toast.js';

const NONCE_KEY = 'geoquest:sp-state';   // sessionStorage: Zufallswert für den Schulplaner-Rückweg
const NEXT_KEY = 'geoquest:next';        // sessionStorage: Route, zu der es nach dem Login zurückgeht

const DENIED_MESSAGE = 'Dein Twitch-Konto ist noch nicht freigeschaltet. Bitte den Betreiber von Geoquest, dich freizuschalten, und melde dich danach noch einmal an.';

const state = { status: 'loading', user: null, profile: null, notice: null };
let readyPromise = null;
let profileJob = null; // { id, promise } – verhindert doppeltes ensure_profile

export const getAuth = () => state;
export const isSignedIn = () => state.status === 'in';
export function authReady() { return readyPromise ?? initAuth(); }
export function clearNotice() { state.notice = null; }

function emit() {
  document.dispatchEvent(new CustomEvent('geoquest:auth', { detail: { status: state.status, profile: state.profile } }));
}

/** Zustand setzen; meldet nur, wenn sich Status oder Person geändert haben. */
function setState(next) {
  const before = `${state.status}:${state.profile?.id ?? ''}`;
  Object.assign(state, next);
  if (`${state.status}:${state.profile?.id ?? ''}` !== before) emit();
}

// ───────────────────────── Rückkehr-Adressen lesen ─────────────────────────

const cleanUrl = () => history.replaceState(null, '', location.pathname + location.search);

/**
 * Liest und entfernt Rückkehr-Parameter, bevor der Router sie sieht:
 *  - #sp=<ausweis>&state=<nonce> / #sp_abbruch=1&state=<nonce>  (Schulplaner)
 *  - ?error=… / #error=…                                        (Twitch/OAuth, z. B. Zugriff verweigert)
 */
function readReturn() {
  const out = { sp: null, spAbort: false, state: '', oauthError: '' };
  const h = location.hash;
  if (h.length > 1 && !h.startsWith('#/')) {
    const p = new URLSearchParams(h.slice(1));
    if (p.has('sp') || p.has('sp_abbruch')) {
      out.sp = p.get('sp');
      out.spAbort = p.has('sp_abbruch');
      out.state = p.get('state') ?? '';
    }
    if (p.has('error')) out.oauthError = p.get('error_description') || p.get('error') || '';
    cleanUrl(); // Hash sofort aus der Adresszeile (Ausweis darf nicht im Verlauf bleiben)
  }
  const q = new URLSearchParams(location.search);
  if (q.has('error') || q.has('error_description')) {
    out.oauthError = out.oauthError || q.get('error_description') || q.get('error') || '';
    q.delete('error'); q.delete('error_code'); q.delete('error_description');
    const rest = q.toString();
    history.replaceState(null, '', location.pathname + (rest ? `?${rest}` : '') + location.hash);
  }
  return out;
}

// ───────────────────────── Profil laden ─────────────────────────

function isDenied(error) {
  return error?.code === '42501' || /freigeschaltet/i.test(error?.message ?? '');
}

async function loadProfile(session) {
  const id = session.user.id;
  if (profileJob?.id === id) return profileJob.promise;
  const promise = (async () => {
    try {
      const profile = await rpc('ensure_profile');
      setState({ status: 'in', user: session.user, profile, notice: null });
      return true;
    } catch (err) {
      if (isDenied(err)) {
        // Twitch-Konto nicht auf der Liste: Sitzung beenden, freundlich erklären.
        setState({ status: 'out', user: null, profile: null, notice: { kind: 'denied', message: /Zugang/.test(err.message) ? err.message : DENIED_MESSAGE } });
        await sb.auth.signOut().catch(() => {});
      } else {
        const message = friendlyMessage(err);
        setState({ status: 'out', user: null, profile: null, notice: { kind: 'error', message, retry: true } });
        toast.error(message, { title: 'Anmeldung nicht abgeschlossen' });
      }
      return false;
    } finally {
      profileJob = null;
    }
  })();
  profileJob = { id, promise };
  return promise;
}

async function handleSession(session) {
  if (!session?.user) {
    if (state.status !== 'out' || state.profile) setState({ status: 'out', user: null, profile: null });
    return;
  }
  if (state.status === 'in' && state.user?.id === session.user.id) {
    state.user = session.user; // z. B. Token erneuert
    return;
  }
  await loadProfile(session);
}

/** Ein Versuch, das Profil erneut zu laden (nach einem Netzwerkfehler). */
export async function retryProfile() {
  const { data } = (await sb?.auth.getSession()) ?? {};
  if (data?.session) {
    state.notice = null;
    return handleSession(data.session);
  }
  return false;
}

/** Frischere Zahlen (Statistik) aus der Datenbank holen. */
export async function refreshProfile() {
  if (!sb || state.status !== 'in') return state.profile;
  const { data, error } = await sb.from('profiles').select('*').eq('id', state.user.id).maybeSingle();
  if (!error && data) state.profile = data;
  return state.profile;
}

// ───────────────────────── Start ─────────────────────────

export function initAuth() {
  if (readyPromise) return readyPromise;
  const ret = readReturn(); // synchron, bevor der Router den Hash sieht
  readyPromise = (async () => {
    if (!sb) {
      setState({ status: 'out', notice: { kind: 'error', message: 'Die Anmeldung ist nicht verfügbar: Die Supabase-Bibliothek konnte nicht geladen werden.' } });
      return;
    }
    sb.auth.onAuthStateChange((event, session) => {
      // Nicht direkt in diesem Callback auf Supabase warten (Sperre) – deshalb verzögert.
      if (event === 'SIGNED_OUT') setTimeout(() => handleSession(null), 0);
      else if (event === 'SIGNED_IN' || event === 'INITIAL_SESSION') setTimeout(() => handleSession(session), 0);
    });

    // getSession() wartet, bis ein Twitch-Rückweg (?code=…) gegen eine Sitzung getauscht ist.
    const { data } = await sb.auth.getSession();
    await handleSession(data.session);

    if (ret.sp || ret.spAbort) await finishSchulplaner(ret);
    else if (ret.oauthError && state.status !== 'in') {
      const message = /access_denied/i.test(ret.oauthError)
        ? 'Die Anmeldung mit Twitch wurde abgebrochen.'
        : 'Die Anmeldung mit Twitch hat nicht geklappt. Bitte versuche es noch einmal.';
      console.warn('OAuth-Fehler:', ret.oauthError);
      if (!state.notice) setState({ notice: { kind: 'info', message } });
    }

    if (state.status === 'in') restoreNext();
    else if (state.status === 'loading') setState({ status: 'out' });
  })();
  return readyPromise;
}

// ───────────────────────── Weg 1: Twitch ─────────────────────────

/** Adresse der Seite ohne Hash und Parameter – dorthin kommt man nach der Anmeldung zurück. */
// „…/Geoquest/index.html“ und „…/Geoquest/“ sind dieselbe Seite – immer die Ordner-Adresse nehmen, damit sie zu den
// in Supabase (Redirect-URLs) und im Schulplaner (zurueck) eingetragenen Adressen passt.
const pageUrl = () => location.origin + location.pathname.replace(/index\.html$/, '');

function rememberNext() {
  const h = location.hash;
  if (h.startsWith('#/') && !h.startsWith('#/anmelden')) sessionStorage.setItem(NEXT_KEY, h);
  else sessionStorage.removeItem(NEXT_KEY);
}

/** Nach dem Login zur ursprünglich gewünschten Route (z. B. Einladung #/lobby/ABC123). */
function restoreNext() {
  const next = sessionStorage.getItem(NEXT_KEY);
  sessionStorage.removeItem(NEXT_KEY);
  if (next && (location.hash === '' || location.hash === '#' || location.hash === '#/anmelden')) {
    history.replaceState(null, '', pageUrl() + location.search + next);
  }
}

export async function signInWithTwitch() {
  if (!sb) throw new Error(friendlyMessage(null));
  rememberNext();
  clearNotice();
  const { error } = await sb.auth.signInWithOAuth({
    provider: 'twitch',
    options: { redirectTo: pageUrl() },
  });
  if (error) throw new Error(friendlyMessage(error));
  // Der Browser wird jetzt zu Twitch weitergeleitet.
}

// ───────────────────────── Weg 2: Schulplaner ─────────────────────────

function newNonce() {
  const bytes = crypto.getRandomValues(new Uint8Array(24));
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); // 32 Zeichen
}

export function signInWithSchulplaner() {
  const nonce = newNonce();
  sessionStorage.setItem(NONCE_KEY, nonce);
  rememberNext();
  clearNotice();
  const url = new URL(`${CONFIG.schulplanerUrl.replace(/\/+$/, '')}/verbinden/geoquest`);
  url.searchParams.set('zurueck', pageUrl());
  url.searchParams.set('state', nonce);
  url.searchParams.set('server', CONFIG.schulplanerServerName);
  location.assign(url.toString());
}

async function finishSchulplaner({ sp, spAbort, state: returned }) {
  const expected = sessionStorage.getItem(NONCE_KEY);
  sessionStorage.removeItem(NONCE_KEY);

  if (!expected || returned !== expected || !/^[A-Za-z0-9_-]{16,80}$/.test(expected)) {
    setState({ notice: { kind: 'error', message: 'Die Anmeldung beim Schulplaner konnte nicht bestätigt werden (Sicherheitsprüfung). Bitte versuche es noch einmal.' } });
    return;
  }
  if (spAbort || !sp) {
    setState({ notice: { kind: 'info', message: 'Die Anmeldung beim Schulplaner wurde abgebrochen.' } });
    return;
  }

  try {
    const res = await fetch(`${CONFIG.supabaseUrl}/functions/v1/schulplaner-login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', apikey: CONFIG.supabaseKey },
      body: JSON.stringify({ ausweis: sp, nonce: expected }),
    });
    const body = await res.json().catch(() => ({}));
    if (!res.ok || !body.token_hash) {
      throw new Error(typeof body.error === 'string' && body.error ? body.error : 'Der Schulplaner-Ausweis wurde nicht akzeptiert.');
    }
    const { data, error } = await sb.auth.verifyOtp({ token_hash: body.token_hash, type: 'magiclink' });
    if (error || !data?.session) throw new Error('Die Sitzung konnte nicht gestartet werden. Bitte melde dich noch einmal an.');
    await handleSession(data.session);
    if (state.status === 'in') toast.success(`Willkommen, ${state.profile.display_name}!`);
  } catch (err) {
    const message = /failed to fetch|networkerror|load failed/i.test(err.message)
      ? 'Keine Verbindung zum Server. Bitte prüfe dein Internet und versuche es noch einmal.'
      : err.message;
    console.warn('Schulplaner-Anmeldung:', err);
    setState({ notice: { kind: 'error', message } });
    toast.error(message, { title: 'Anmeldung fehlgeschlagen' });
  }
}

// ───────────────────────── Weg 3: Zugangscode ─────────────────────────

/** Code gegen eine Sitzung tauschen. Wirft einen Fehler mit deutscher Meldung. */
export async function signInWithCode(code) {
  if (!sb) throw new Error(friendlyMessage(null));
  let res;
  try {
    res = await fetch(`${CONFIG.supabaseUrl}/functions/v1/zugang-login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', apikey: CONFIG.supabaseKey },
      body: JSON.stringify({ code }),
    });
  } catch (err) {
    throw new Error(friendlyMessage(err));
  }
  const body = await res.json().catch(() => ({}));
  if (!res.ok || !body.token_hash) {
    throw new Error(typeof body.error === 'string' ? body.error : 'Die Anmeldung mit Code ist gerade nicht verfügbar.');
  }
  const { data, error } = await sb.auth.verifyOtp({ token_hash: body.token_hash, type: 'magiclink' });
  if (error || !data?.session) throw new Error('Die Sitzung konnte nicht gestartet werden. Bitte versuche es noch einmal.');
  await handleSession(data.session);
  if (state.status === 'in') toast.success(`Willkommen, ${state.profile.display_name}!`);
}

// ───────────────────────── Abmelden ─────────────────────────

export async function signOut() {
  try { await sb?.auth.signOut(); } catch (err) { console.warn('signOut', err); }
  sessionStorage.removeItem(NEXT_KEY);
  setState({ status: 'out', user: null, profile: null, notice: null });
}
