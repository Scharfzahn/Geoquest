// Copyright (C) 2026 CraftCode Studios
// SPDX-License-Identifier: AGPL-3.0-or-later
// Geoquest – Lobby (#/lobby/CODE): Raum-Code, Mitspieler in Echtzeit, Einstellungen, Starten.
//
// Wer die Adresse öffnet, ohne im Raum zu sein, tritt automatisch bei (join_game). Der Server ist die Wahrheit:
// bei jedem Echtzeit-Ereignis (und zur Sicherheit alle 6 s) wird der Raum neu geladen und angezeigt.
// Status „playing“ / „finished“ → weiter zu #/spiel/CODE. Starten darf nur der Host (Ortssuche im Browser).

import { html, render, $, fmtNum } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { avatar } from '../ui/avatar.js';
import { toast } from '../ui/toast.js';
import { openDialog, confirmDialog } from '../ui/dialog.js';
import { copyText } from '../ui/clipboard.js';
import { rpc } from '../api.js';
import { getAuth } from '../auth.js';
import { navigate } from '../router.js';
import { hasGoogleKey } from '../config.js';
import { findLocation } from '../location.js';
import { fetchGame, subscribeGame } from '../game-state.js';
import { MODE_NAME, fmtTimeLimit, normalizeSettings, settingsFields, bindSettingsFields, readSettings } from '../settings-form.js';

export const title = 'Lobby';

const MAX_PLAYERS = { solo: 1, party: 20, duel: 2 };
const POLL_MS = 6000;

export function mount(root, { params }) {
  const view = new LobbyView(root, params.code);
  view.start();
  return () => view.destroy();
}

/** Einladungslink: Adresse dieser Seite (ohne Hash/Query) + #/lobby/CODE. */
export const inviteLink = (code) => `${location.origin}${location.pathname}#/lobby/${code}`;

class LobbyView {
  constructor(root, code) {
    this.root = root;
    this.code = code;
    this.st = null;
    this.dead = false;
    this.reloading = false;
    this.again = false;
    this.starting = false;
    this.leaving = false;
    this.built = false;
    this.known = null;       // Menge der Spieler-IDs vom letzten Stand (für „… ist beigetreten“)
    this.hostId = null;
    this.live = false;
  }

  get me() { return getAuth().profile?.id ?? null; }
  get game() { return this.st.game; }
  get isHost() { return this.game.host_id === this.me; }

  // ───────────────────────── Start / Ende ─────────────────────────

  async start() {
    this.showLoader();
    try {
      let st = await fetchGame(this.code);
      if (this.dead) return;
      if (!st) {
        // Noch nicht im Raum (z. B. Einladungslink): beitreten
        try {
          await rpc('join_game', { p_code: this.code });
        } catch (err) {
          if (!this.dead) this.showMessage({ icon: 'alert', title: 'Beitritt nicht möglich', text: err.message });
          return;
        }
        if (this.dead) return;
        st = await fetchGame(this.code);
        if (this.dead) return;
        if (!st) return this.showMessage({ icon: 'map', title: 'Diesen Raum gibt es nicht', text: 'Prüfe den Code und versuche es noch einmal.' });
        toast.success('Du bist dem Raum beigetreten.');
      }
      this.st = st;
      if (st.game.status !== 'lobby') { navigate(`/spiel/${this.code}`); return; }
      // Solo hat keine Lobby: Ort suchen und sofort losspielen (klappt das nicht, gibt es die Lobby mit „Starten“)
      if (st.game.mode === 'solo' && this.isHost && hasGoogleKey()) {
        if (await this.autoStartSolo()) return;
        if (this.dead) return;
      }
      this.enter();
    } catch (err) {
      if (!this.dead) this.showMessage({ icon: 'alert', title: 'Verbindung fehlgeschlagen', text: err.message, retry: true });
    }
  }

  /** Lobby anzeigen und live halten. */
  enter() {
    this.unsub = subscribeGame(this.st.game.id, () => this.reload(), (ok) => { this.live = ok; });
    this.poll = setInterval(() => { if (!document.hidden) this.reload(); }, POLL_MS);
    this.build();
  }

  /** Solo: Lade-Anzeige, Ort suchen, Spiel starten. Gibt true zurück, wenn es losging. */
  async autoStartSolo() {
    render(this.root, html`<div class="loader" role="status"><div class="pin-loader"><span class="pin-loader__pin">${icon('pin')}</span><span class="pin-loader__shadow"></span></div><span>Dein Ort wird gesucht …</span></div>`);
    try {
      const loc = await findLocation();
      if (this.dead) return true;
      await rpc('start_game', { p_game_id: this.st.game.id, p_lat: loc.lat, p_lng: loc.lng, p_pano: loc.pano });
      navigate(`/spiel/${this.code}`);
      return true;
    } catch (err) {
      if (!this.dead) toast.error(err.message, { title: 'Start nicht möglich' });
      return false;
    }
  }

  destroy() {
    this.dead = true;
    clearInterval(this.poll);
    this.unsub?.();
    this.settingsDialog?.close();
    this.root.removeEventListener('click', this.onActionClick);
  }

  async reload() {
    if (this.dead || !this.built) return;
    if (this.reloading) { this.again = true; return; }
    this.reloading = true;
    try {
      do {
        this.again = false;
        const st = await fetchGame(this.code);
        if (this.dead || this.leaving) return;
        if (!st) {
          // Raum geschlossen (alle gegangen) oder man wurde entfernt
          toast.info('Der Raum wurde geschlossen.');
          navigate('/');
          return;
        }
        this.st = st;
        if (st.game.status !== 'lobby') { navigate(`/spiel/${this.code}`); return; }
        this.update();
      } while (this.again && !this.dead);
    } catch (err) {
      if (!this.dead) console.warn('Lobby neu laden', err);
    } finally {
      this.reloading = false;
    }
  }

  // ───────────────────────── Meldungen ─────────────────────────

  showLoader() {
    render(this.root, html`<div class="loader" role="status"><div class="pin-loader"><span class="pin-loader__pin">${icon('pin')}</span><span class="pin-loader__shadow"></span></div><span>Lade Raum …</span></div>`);
  }

  showMessage({ icon: ic = 'info', title: t, text, retry = false }) {
    this.built = false;
    render(this.root, html`
      <div class="container container--narrow page">
        <div class="card stack text-center" style="justify-items:center">
          <span class="card__icon card__icon--yellow">${icon(ic, { cls: 'icon--lg' })}</span>
          <h1 class="h2">${t}</h1>
          <p class="muted">${text}</p>
          <div class="cluster cluster--center">
            ${retry ? html`<button class="btn btn--secondary" type="button" id="lobby-retry">${icon('return')} Erneut versuchen</button>` : ''}
            <a class="btn btn--ghost" href="#/">${icon('flag')} Zur Startseite</a>
          </div>
        </div>
      </div>`);
    $('#lobby-retry', this.root)?.addEventListener('click', () => this.start());
  }

  // ───────────────────────── Aufbau ─────────────────────────

  build() {
    const { game } = this.st;
    const solo = game.mode === 'solo';
    this.built = true;
    this.known = new Set(this.st.players.map((p) => p.user_id));
    this.hostId = game.host_id;
    this.seenOnce = new Set(this.known);

    render(this.root, html`
      <div class="container page lobby stack stack--lg">
        <header class="lobby__head">
          <span class="eyebrow">Lobby · ${MODE_NAME[game.mode] ?? game.mode}</span>
          <h1 class="h1" id="lobby-title"></h1>
          <div class="lobby__code">
            <span class="code-display" role="img" aria-label="Raum-Code ${this.code}">${Array.from(this.code).map((c) => html`<span>${c}</span>`)}</span>
          </div>
          ${solo ? '' : html`
            <div class="cluster cluster--center">
              <button class="btn btn--secondary" type="button" id="copy-code">${icon('copy')} Code kopieren</button>
              <button class="btn btn--secondary" type="button" id="copy-link">${icon('link')} Einladungslink kopieren</button>
            </div>
            <p class="muted small">Schick Freunden den Code oder den Link. Wer ihn öffnet, ist gleich dabei – bis das Spiel startet.</p>`}
        </header>

        <div class="lobby__grid ${solo ? 'is-solo' : ''}">
          ${solo ? '' : html`
            <section class="card stack" aria-labelledby="players-title">
              <div class="lobby__card-head">
                <h2 class="h3" id="players-title">Spieler</h2>
                <span class="badge" id="players-count"></span>
              </div>
              <ul class="lobby-players" id="players" aria-live="polite"></ul>
            </section>`}
          <section class="card stack" aria-labelledby="settings-title">
            <div class="lobby__card-head">
              <h2 class="h3" id="settings-title">Einstellungen</h2>
              <button class="btn btn--secondary btn--sm" type="button" id="edit-settings" hidden>${icon('play', { cls: 'icon--sm' })} Ändern</button>
            </div>
            <div id="settings"></div>
          </section>
        </div>

        <div class="lobby__actions" id="actions"></div>
      </div>`);

    $('#copy-code', this.root)?.addEventListener('click', () => this.copy(this.code, 'Der Raum-Code wurde kopiert.'));
    $('#copy-link', this.root)?.addEventListener('click', () => this.copy(inviteLink(this.code), 'Der Einladungslink wurde kopiert.'));
    $('#edit-settings', this.root).addEventListener('click', () => this.editSettings());
    this.root.addEventListener('click', this.onActionClick);
    this.update();
  }

  onActionClick = (e) => {
    const b = e.target.closest('[data-act]');
    if (!b || b.disabled) return;
    if (b.dataset.act === 'start') this.startGame(b);
    if (b.dataset.act === 'leave') this.leave();
  };

  async copy(text, okMessage) {
    const ok = await copyText(text);
    if (ok) toast.success(okMessage);
    else toast.error('Das Kopieren hat nicht geklappt. Markiere den Text und kopiere ihn von Hand.', { title: 'Kopieren nicht möglich' });
  }

  // ───────────────────────── Anzeige aktualisieren ─────────────────────────

  update() {
    const { game, players } = this.st;
    const solo = game.mode === 'solo';

    // Hinweise bei Änderungen (nicht beim ersten Aufbau)
    const ids = new Set(players.map((p) => p.user_id));
    for (const p of players) {
      if (!this.known.has(p.user_id) && p.user_id !== this.me) toast.info(`${p.name} ist beigetreten.`);
    }
    for (const id of this.known) {
      if (!ids.has(id) && id !== this.me) toast.info(`${this.nameOf(id) ?? 'Ein Mitspieler'} hat den Raum verlassen.`);
    }
    this.names = new Map([...(this.names ?? []), ...players.map((p) => [p.user_id, p.name])]);
    if (game.host_id !== this.hostId) {
      this.hostId = game.host_id;
      if (game.host_id === this.me) toast.info('Du bist jetzt der Host und kannst das Spiel starten.', { title: 'Host-Wechsel' });
      else toast.info(`${this.nameOf(game.host_id) ?? 'Jemand'} ist jetzt der Host.`, { title: 'Host-Wechsel' });
    }
    this.known = ids;

    $('#lobby-title', this.root).textContent = solo ? 'Bereit für die Weltreise?'
      : players.length < 2 ? 'Warten auf Mitspieler' : 'Alle da?';

    if (!solo) this.renderPlayers();
    this.renderSettings();
    this.renderActions();
    $('#edit-settings', this.root).hidden = !this.isHost || this.starting;
  }

  nameOf(userId) { return this.names?.get(userId) ?? null; }

  renderPlayers() {
    const { game, players } = this.st;
    const max = MAX_PLAYERS[game.mode] ?? 20;
    const list = $('#players', this.root);
    $('#players-count', this.root).textContent = `${players.length} / ${max}`;

    const empty = game.mode === 'duel' && players.length < 2
      ? html`<li class="lobby-players__empty"><span class="lobby-players__slot">?</span><span>Warten auf deinen Gegner …</span></li>` : '';
    list.innerHTML = String(html`${players.map((p) => {
      const isNew = !this.seenOnce.has(p.user_id);
      return html`
        <li class="lobby-player ${p.user_id === this.me ? 'is-me' : ''} ${isNew ? 'is-new' : ''}" data-uid="${p.user_id}">
          ${avatar({ name: p.name, url: p.avatar, size: 'md', status: p.user_id === game.host_id ? 'host' : '' })}
          <span class="lobby-player__name">${p.name}</span>
          ${p.user_id === this.me ? html`<span class="badge badge--purple">Du</span>` : ''}
          ${p.user_id === game.host_id ? html`<span class="badge badge--yellow">${icon('crown', { cls: 'icon--sm' })} Host</span>` : ''}
        </li>`;
    })}${empty}`);
    players.forEach((p) => this.seenOnce.add(p.user_id));
  }

  renderSettings() {
    const s = this.game.settings ?? {};
    const rounds = s.rounds ? `${fmtNum(s.rounds)} ${s.rounds === 1 ? 'Runde' : 'Runden'}` : 'Bis einer 0 HP hat';
    const flag = (label, on) => html`<li class="lobby-flag ${on === false ? 'is-off' : 'is-on'}">${icon(on === false ? 'close' : 'check', { cls: 'icon--sm' })}<span>${label}</span><span class="sr-only">${on === false ? ' nicht erlaubt' : ' erlaubt'}</span></li>`;
    render($('#settings', this.root), html`
      <dl class="lobby-facts">
        <div><dt>Runden</dt><dd>${rounds}</dd></div>
        ${this.game.mode === 'duel' ? html`<div><dt>Lebenspunkte</dt><dd>${fmtNum(s.start_hp ?? 6000)}</dd></div>` : ''}
        <div><dt>Zeitlimit</dt><dd>${fmtTimeLimit(s.time_limit_s)}</dd></div>
      </dl>
      <ul class="lobby-flags" aria-label="Das ist erlaubt">${flag('Bewegen', s.moving)}${flag('Zoomen', s.zooming)}${flag('Drehen', s.rotating)}</ul>`);
  }

  renderActions() {
    const { game, players } = this.st;
    const box = $('#actions', this.root);
    const noKey = !hasGoogleKey();
    const duel = game.mode === 'duel';
    const needOpponent = duel && players.length !== 2;
    const host = this.isHost;
    const hostName = this.nameOf(game.host_id) ?? 'dem Host';
    const busy = this.starting || this.leaving;

    // Nur neu zeichnen, wenn sich etwas Sichtbares ändert (der „Wird gesucht“-Zustand bleibt stehen)
    const sig = [host, needOpponent, noKey, busy, hostName, game.mode].join('|');
    if (box.dataset.sig === sig) return;
    box.dataset.sig = sig;

    render(box, html`
      ${host && noKey ? html`<div class="notice notice--info" role="status"><span class="notice__icon">${icon('info', { cls: 'icon--sm' })}</span><div class="notice__text"><strong class="notice__title">Karten noch nicht eingerichtet</strong>Für Street View fehlt der Google-Maps-Schlüssel (js/config.js). Ohne ihn lässt sich kein Spiel starten.</div></div>` : ''}
      <div class="cluster cluster--center">
        ${host ? html`
          <button class="btn btn--success btn--lg ${this.starting ? 'is-loading' : ''}" type="button" data-act="start" id="start" ${noKey || needOpponent || busy ? html`disabled` : ''}>
            ${icon('play')} <span id="start-text">${needOpponent ? 'Warten auf Gegner' : 'Starten'}</span>
          </button>` : html`
          <p class="lobby__waiting" role="status"><span class="spinner spinner--sm"></span> Warten auf ${hostName} …</p>`}
        <button class="btn btn--ghost ${host ? '' : 'btn--lg'}" type="button" data-act="leave" ${busy ? html`disabled` : ''}>${icon('logout')} Raum verlassen</button>
      </div>
      <p class="muted small text-center" id="start-status" role="status" ${this.starting ? '' : html`hidden`}>${this.starting ? 'Ein Ort wird für alle gesucht …' : ''}</p>
      ${host && !needOpponent && game.mode === 'party' ? html`<p class="muted small text-center">Nach dem Start können keine Spieler mehr beitreten.</p>` : ''}
      ${host && duel && needOpponent ? html`<p class="muted small text-center">Ein Duell braucht genau zwei Spieler. Schick den Code an deinen Gegner.</p>` : ''}`);
  }

  // ───────────────────────── Aktionen ─────────────────────────

  async startGame(btn) {
    if (this.starting || !this.isHost) return;
    this.starting = true;
    this.renderActions();
    $('#edit-settings', this.root).hidden = true;
    let ok = false;
    try {
      const loc = await findLocation();
      if (this.dead) return;
      await rpc('start_game', { p_game_id: this.game.id, p_lat: loc.lat, p_lng: loc.lng, p_pano: loc.pano });
      ok = true;
      navigate(`/spiel/${this.code}`);
    } catch (err) {
      if (this.dead) return;
      toast.error(err.message, { title: 'Start nicht möglich' });
    } finally {
      if (!ok && !this.dead) {
        this.starting = false;
        this.renderActions();
        this.reload();
      }
    }
  }

  async leave() {
    if (this.leaving) return;
    const last = this.st.players.length === 1 && this.st.game.mode !== 'solo';
    if (this.isHost && this.st.players.length > 1) {
      const ok = await confirmDialog({
        title: 'Raum verlassen?',
        message: 'Du bist der Host. Wenn du gehst, wird jemand anderes Host.',
        confirmLabel: 'Verlassen', cancelLabel: 'Bleiben',
      });
      if (!ok) return;
    }
    this.leaving = true;
    this.renderActions();
    try {
      await rpc('leave_game', { p_game_id: this.game.id });
      if (last) toast.info('Der leere Raum wurde geschlossen.');
      navigate('/');
    } catch (err) {
      this.leaving = false;
      if (!this.dead) { this.renderActions(); toast.error(err.message, { title: 'Verlassen nicht möglich' }); }
    }
  }

  /** Host: Einstellungen im selben Dialog wie beim Erstellen ändern. */
  async editSettings() {
    if (!this.isHost || this.starting) return;
    const mode = this.game.mode;
    const s = normalizeSettings(mode, this.game.settings ?? {});
    const dlg = openDialog({
      title: 'Einstellungen ändern',
      body: html`
        <form class="stack" id="settings-form" novalidate style="--gap:var(--s-5)">
          ${settingsFields(mode, s)}
          <div class="dialog__actions" style="margin-top:0">
            <button type="button" class="btn btn--ghost" data-close>Abbrechen</button>
            <button type="submit" class="btn btn--success" id="settings-submit">${icon('check')} Speichern</button>
          </div>
        </form>`,
      actions: [],
    });
    this.settingsDialog = dlg;
    const form = $('#settings-form', dlg.el);
    bindSettingsFields(form);
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const btn = $('#settings-submit', dlg.el);
      btn.classList.add('is-loading');
      try {
        const game = await rpc('update_settings', { p_game_id: this.game.id, p_settings: readSettings(form, mode) });
        if (this.st && game) this.st = { ...this.st, game };
        dlg.close(true);
        toast.success('Einstellungen gespeichert.');
        if (!this.dead) { this.update(); this.reload(); }
      } catch (err) {
        btn.classList.remove('is-loading');
        toast.error(err.message, { title: 'Speichern nicht möglich' });
      }
    });
    await dlg;
    this.settingsDialog = null;
  }
}
