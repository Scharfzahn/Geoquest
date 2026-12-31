// Copyright (C) 2026 CraftCode Studios
// SPDX-License-Identifier: AGPL-3.0-or-later
// Geoquest – Lobby (#/lobby/CODE): Raum-Code, Mitspieler in Echtzeit, Einstellungen, Starten.
//
// Wer die Adresse öffnet, ohne im Raum zu sein, tritt automatisch bei (join_game). Der Server ist die Wahrheit:
// bei jedem Echtzeit-Ereignis (und zur Sicherheit alle 6 s) wird der Raum neu geladen und angezeigt.
// Status „playing“ / „finished“ → weiter zu #/spiel/CODE. Starten darf nur der Host (Ortssuche im Browser).
// Teams (settings.teams ≥ 2): Spieler stehen nach Team gruppiert; jeder wechselt selbst („Beitreten“, rpc set_team),
// der Host kann andere über die Auswahl neben dem Namen verschieben. Neue Spieler teilt der Server ins kleinste Team ein.

import { html, render, $, fmtNum } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { loaderHtml, messageCard } from '../ui/status.js';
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
import { TEAMS, teamInfo, teamCount, teamsOf, teamStyle, scoringAvg, SCORING_LABEL } from '../teams.js';
import { MODE_NAME, fmtTimeLimit, normalizeSettings, settingsFields, bindSettingsFields, readSettings } from '../settings-form.js';
import { makeCountryRule } from '../country-lookup.js';

export const title = 'Lobby';

const MAX_PLAYERS = { solo: 1, party: 20, duel: 2, bingo: 12 };
const maxPlayers = (game) => (game.mode === 'duel' && teamCount(game) ? 8 : MAX_PLAYERS[game.mode] ?? 20);

/** Was dem Start noch fehlt (Text) oder null. Spiegelt die Prüfungen von start_game. */
function startBlocker(st) {
  const { game, players } = st;
  const n = teamCount(game);
  if (game.mode === 'duel' && !n) return players.length !== 2 ? 'Warten auf Gegner' : null;
  if (!n) return null;
  const filled = teamsOf(st).filter((t) => t.members.length).length;
  if (game.mode === 'duel') return filled < 2 ? (players.length < 2 ? 'Warten auf Gegner' : 'Beide Teams brauchen Spieler') : null;
  return filled < 2 ? 'Mindestens zwei Teams besetzen' : null;
}
const POLL_MS = 6000;
/** Wohin nach der Lobby: Bingo hat eine eigene Ansicht. */
const playPath = (game, code) => (game.mode === 'bingo' ? `/bingo/${code}` : `/spiel/${code}`);

export function mount(root, { params }) {
  const view = new LobbyView(root, params.code);
  view.start();
  return () => view.destroy();
}

/** Einladungslink: Adresse dieser Seite (ohne Hash/Query) + #/lobby/CODE. */
export const inviteLink = (code) => `${location.origin}${location.pathname.replace(/index\.html$/, '')}#/lobby/${code}`;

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
      if (st.game.status !== 'lobby') { navigate(playPath(st.game, this.code)); return; }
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
    render(this.root, loaderHtml('Dein Ort wird gesucht …'));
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
    this.root.removeEventListener('change', this.onTeamChange);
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
        if (st.game.status !== 'lobby') { navigate(playPath(st.game, this.code)); return; }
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
    render(this.root, loaderHtml('Lade Raum …'));
  }

  showMessage({ icon: ic = 'info', title: t, text, retry = false }) {
    this.built = false;
    render(this.root, html`<div class="container container--narrow page">${messageCard({ icon: ic, title: t, text, retry })}</div>`);
    $('[data-act="retry"]', this.root)?.addEventListener('click', () => this.start());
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
              <a class="btn btn--ghost" href="#/praesentation/${this.code}" target="_blank" rel="noopener">${icon('external')} Präsentation</a>
            </div>
            <p class="muted small">Schick Freunden den Code oder den Link. Wer ihn öffnet, ist gleich dabei – bis das Spiel startet.</p>
            <p class="muted small">Auf einem Fernseher oder anderen Gerät zeigen: dort Geoquest öffnen, im Menü „Präsentation“ wählen und den Code eingeben. Eine Anmeldung ist dort nicht nötig.</p>`}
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
    this.root.addEventListener('change', this.onTeamChange);
    this.update();
  }

  onActionClick = (e) => {
    const b = e.target.closest('[data-act]');
    if (!b || b.disabled) return;
    if (b.dataset.act === 'start') this.startGame(b);
    if (b.dataset.act === 'leave') this.leave();
    if (b.dataset.act === 'join-team') this.setTeam(null, Number(b.dataset.team), b);
  };

  onTeamChange = (e) => {
    const sel = e.target.closest('select[data-move]');
    if (sel) this.setTeam(sel.dataset.move, Number(sel.value), sel);
  };

  /** Team wechseln (userId null = ich selbst) bzw. als Host jemanden verschieben. */
  async setTeam(userId, team, el) {
    if (this.teamBusy) return;
    this.teamBusy = true;
    el.classList?.add('is-loading');
    el.disabled = true;
    try {
      await rpc('set_team', { p_game_id: this.game.id, p_user_id: userId, p_team: team });
      await this.reload();
    } catch (err) {
      toast.error(err.message, { title: 'Team-Wechsel nicht möglich' });
      if (this.st) { $('#players', this.root).dataset.sig = ''; this.renderPlayers(); }
    } finally {
      this.teamBusy = false;
      if (el.isConnected) { el.classList?.remove('is-loading'); el.disabled = false; }
    }
  }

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

  playerItem(p) {
    const { game } = this.st;
    const isNew = !this.seenOnce.has(p.user_id);
    const n = teamCount(game);
    const canMove = n && this.isHost && p.user_id !== this.me && !this.starting;
    return html`
      <li class="lobby-player ${p.user_id === this.me ? 'is-me' : ''} ${isNew ? 'is-new' : ''}" data-uid="${p.user_id}">
        ${avatar({ name: p.name, url: p.avatar, size: 'md', status: p.user_id === game.host_id ? 'host' : '' })}
        <span class="lobby-player__name">${p.name}</span>
        ${p.user_id === this.me ? html`<span class="badge badge--purple">Du</span>` : ''}
        ${p.user_id === game.host_id ? html`<span class="badge badge--yellow">${icon('crown', { cls: 'icon--sm' })} Host</span>` : ''}
        ${canMove ? html`
          <select class="select select--sm lobby-player__move" data-move="${p.user_id}" aria-label="${p.name} in ein anderes Team verschieben">
            ${TEAMS.slice(0, n).map((t) => html`<option value="${t.no}" ${t.no === p.team ? 'selected' : ''}>${t.short}</option>`)}
          </select>` : ''}
      </li>`;
  }

  renderPlayers() {
    const { game, players } = this.st;
    const max = maxPlayers(game);
    const list = $('#players', this.root);
    const n = teamCount(game);
    $('#players-count', this.root).textContent = `${players.length} / ${max}`;

    // Nur neu zeichnen, wenn sich etwas ändert (sonst springt eine offene Auswahl zu)
    const sig = [n, game.host_id, this.me, this.starting, ...players.map((p) => `${p.user_id}:${p.team}`)].join('|');
    if (list.dataset.sig === sig) return;
    list.dataset.sig = sig;
    list.classList.toggle('has-teams', !!n);

    if (n) {
      const mine = players.find((p) => p.user_id === this.me)?.team;
      list.innerHTML = String(html`${teamsOf(this.st).map((t) => html`
        <li class="lobby-team ${t.no === mine ? 'is-mine' : ''}" style="${teamStyle(t.no)}">
          <div class="lobby-team__head">
            <span class="lobby-team__dot" aria-hidden="true"></span>
            <h3 class="lobby-team__name">${t.name}</h3>
            <span class="lobby-team__count num">${t.members.length}</span>
            ${t.no !== mine && !this.starting ? html`<button class="btn btn--secondary btn--sm" type="button" data-act="join-team" data-team="${t.no}">Beitreten</button>` : ''}
          </div>
          <ul class="lobby-team__list" aria-label="${t.name}">
            ${t.members.length ? t.members.map((p) => this.playerItem(p)) : html`<li class="lobby-team__empty">Noch niemand</li>`}
          </ul>
        </li>`)}`);
    } else {
      const empty = game.mode === 'duel' && players.length < 2
        ? html`<li class="lobby-players__empty"><span class="lobby-players__slot">?</span><span>Warten auf deinen Gegner …</span></li>` : '';
      list.innerHTML = String(html`${players.map((p) => this.playerItem(p))}${empty}`);
    }
    players.forEach((p) => this.seenOnce.add(p.user_id));
  }

  renderSettings() {
    const s = this.game.settings ?? {};
    if (this.game.mode === 'bingo') return this.renderBingoSettings(s);
    const rounds = s.rounds ? `${fmtNum(s.rounds)} ${s.rounds === 1 ? 'Runde' : 'Runden'}` : 'Bis einer 0 HP hat';
    const flag = (label, on) => html`<li class="lobby-flag ${on === false ? 'is-off' : 'is-on'}">${icon(on === false ? 'close' : 'check', { cls: 'icon--sm' })}<span>${label}</span><span class="sr-only">${on === false ? ' nicht erlaubt' : ' erlaubt'}</span></li>`;
    render($('#settings', this.root), html`
      <dl class="lobby-facts">
        <div><dt>Runden</dt><dd>${rounds}</dd></div>
        ${this.game.mode !== 'solo' ? html`<div><dt>${this.game.mode === 'duel' ? 'Spielart' : 'Teams'}</dt><dd>${teamCount(this.game)
          ? (this.game.mode === 'duel' ? 'Team-Duell' : `${teamCount(this.game)} Teams`) : (this.game.mode === 'duel' ? '1 gegen 1' : 'Jeder für sich')}</dd></div>` : ''}
        ${this.game.mode === 'party' && teamCount(this.game) ? html`<div><dt>Teamwertung</dt><dd>${SCORING_LABEL[scoringAvg(this.game) ? 'avg' : 'best']}</dd></div>` : ''}
        ${this.game.mode === 'duel' ? html`<div><dt>Lebenspunkte</dt><dd>${fmtNum(s.start_hp ?? 6000)}</dd></div>` : ''}
        <div><dt>Zeitlimit</dt><dd>${fmtTimeLimit(s.time_limit_s)}</dd></div>
      </dl>
      <ul class="lobby-flags" aria-label="Das ist erlaubt">${flag('Bewegen', s.moving)}${flag('Zoomen', s.zooming)}${flag('Drehen', s.rotating)}</ul>`);
  }

  renderBingoSettings(s) {
    const grid = s.grid ?? 3;
    const terms = Array.isArray(s.terms) ? s.terms : [];
    render($('#settings', this.root), html`
      <dl class="lobby-facts">
        <div><dt>Feld</dt><dd>${grid} × ${grid}</dd></div>
        <div><dt>Suchzeit</dt><dd>${fmtTimeLimit(s.time_limit_s)}</dd></div>
        <div><dt>Wertung</dt><dd>1 Punkt je Begriff, +2 je Linie</dd></div>
        <div><dt>Länder</dt><dd>${makeCountryRule(s).describe(8)}</dd></div>
        ${s.max_per_country ? html`<div><dt>Bilder pro Land</dt><dd>höchstens ${s.max_per_country}</dd></div>` : ''}
      </dl>
      <div class="bingo-preview" style="--grid:${grid}" role="list" aria-label="Die Begriffe">
        ${terms.map((t) => html`<span class="bingo-preview__cell" role="listitem">${t}</span>`)}
      </div>`);
  }

  renderActions() {
    const { game, players } = this.st;
    const box = $('#actions', this.root);
    const noKey = !hasGoogleKey();
    const duel = game.mode === 'duel';
    const blocker = startBlocker(this.st);
    const needOpponent = !!blocker;
    const teams = teamCount(game);
    const host = this.isHost;
    const hostName = this.nameOf(game.host_id) ?? 'dem Host';
    const busy = this.starting || this.leaving;

    // Nur neu zeichnen, wenn sich etwas Sichtbares ändert (der „Wird gesucht“-Zustand bleibt stehen)
    const sig = [host, blocker, noKey, busy, hostName, game.mode, teams, players.length > 1].join('|');
    if (box.dataset.sig === sig) return;
    box.dataset.sig = sig;

    render(box, html`
      ${host && noKey ? html`<div class="notice notice--info" role="status"><span class="notice__icon">${icon('info', { cls: 'icon--sm' })}</span><div class="notice__text"><strong class="notice__title">Karten noch nicht eingerichtet</strong>Für Street View fehlt der Google-Maps-Schlüssel (js/config.js). Ohne ihn lässt sich kein Spiel starten.</div></div>` : ''}
      <div class="cluster cluster--center">
        ${host ? html`
          <button class="btn btn--success btn--lg ${this.starting ? 'is-loading' : ''}" type="button" data-act="start" id="start" ${noKey || needOpponent || busy ? html`disabled` : ''}>
            ${icon('play')} <span id="start-text">${blocker ?? 'Starten'}</span>
          </button>` : html`
          <p class="lobby__waiting" role="status"><span class="spinner spinner--sm"></span> Warten auf ${hostName} …</p>`}
        <button class="btn btn--ghost ${host ? '' : 'btn--lg'}" type="button" data-act="leave" ${busy ? html`disabled` : ''}>${icon('logout')} Raum verlassen</button>
      </div>
      <p class="muted small text-center" id="start-status" role="status" ${this.starting ? '' : html`hidden`}>${this.starting ? 'Ein Ort wird für alle gesucht …' : ''}</p>
      ${host && !needOpponent && (game.mode === 'party' || game.mode === 'bingo') ? html`<p class="muted small text-center">Nach dem Start können keine Spieler mehr beitreten.${game.mode === 'bingo' && players.length < 2 ? ' Allein gibt es keine Abstimmung – alle Bilder zählen.' : ''}</p>` : ''}
      ${host && duel && needOpponent && !teams ? html`<p class="muted small text-center">Ein Duell braucht genau zwei Spieler. Schick den Code an deinen Gegner.</p>` : ''}
      ${host && needOpponent && teams ? html`<p class="muted small text-center">${duel ? 'Im Team-Duell braucht jedes der beiden Teams mindestens einen Spieler.' : 'Für ein Spiel mit Teams müssen mindestens zwei Teams besetzt sein.'} Verschiebe Spieler über die Auswahl neben dem Namen.</p>` : ''}`);
  }

  // ───────────────────────── Aktionen ─────────────────────────

  async startGame(btn) {
    if (this.starting || !this.isHost) return;
    this.starting = true;
    this.renderActions();
    $('#edit-settings', this.root).hidden = true;
    let ok = false;
    try {
      if (this.game.mode === 'bingo') {
        await rpc('bingo_start', { p_game_id: this.game.id });
      } else {
        const loc = await findLocation();
        if (this.dead) return;
        await rpc('start_game', { p_game_id: this.game.id, p_lat: loc.lat, p_lng: loc.lng, p_pano: loc.pano });
      }
      ok = true;
      navigate(playPath(this.game, this.code));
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
