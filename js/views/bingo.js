// Copyright (C) 2026 CraftCode Studios
// SPDX-License-Identifier: AGPL-3.0-or-later
// Geoquest – Geo-Bingo (#/bingo/CODE): suchen, abstimmen, Auswertung.
//
// Phasen (der Server ist die Wahrheit, bei jedem Ereignis wird der Spielstand neu geladen):
//   playing → Suche: große Karte mit Street-View-Abdeckung, Klick auf eine Linie öffnet das Panorama, Kamera-Knopf = „Screenshot“
//             (gespeichert wird nur Panorama-ID + Blick + Zoom – kein Bild, nichts wird kopiert)
//   voting  → Abstimmung: Bilder der anderen nacheinander (Panorama auf den Screenshot festgesetzt), Ja/Nein „Ist der Begriff zu sehen?“
//   finished→ Auswertung: Rangliste und Felder aller Spieler
// Kosten: es wird nur EIN Street-View-Panorama-Objekt je Phase benutzt (Suche: das der Karte, Abstimmung: ein eigenes).

import { html, render, $, fmtNum } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { loaderHtml, messageCard } from '../ui/status.js';
import { avatar } from '../ui/avatar.js';
import { toast } from '../ui/toast.js';
import { openDialog, confirmDialog } from '../ui/dialog.js';
import { countUp, prefersReducedMotion } from '../ui/motion.js';
import { play, soundToggleMarkup } from '../ui/sound.js';
import { copyText } from '../ui/clipboard.js';
import { rpc } from '../api.js';
import { getAuth } from '../auth.js';
import { navigate } from '../router.js';
import { hasGoogleKey } from '../config.js';
import { loadMaps } from '../maps.js';
import { findLocation, randomPoint } from '../location.js';
import { makeCountryRule, loadCountryShapes, countryAt, randomPointIn } from '../country-lookup.js';
import { countryName } from '../countries.js';
import { syncClock, msUntil } from '../clock.js';
import { fetchBingo, subscribeGame, shotSet } from '../bingo-state.js';
import { completedLines, bingoPoints, gridOf, termsOf, randomTerms } from '../bingo-data.js';
import { fmtClock } from '../game/hud.js';
import { inviteLink } from './lobby.js';

export const title = 'Geo-Bingo';
export const chrome = 'game';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export function mount(root, { params }) {
  const view = new BingoView(root, params.code);
  view.start();
  return () => view.destroy();
}

// ───────────────────────── Gemeinsames Gerüst ─────────────────────────

class BingoView {
  constructor(root, code) {
    this.root = root;
    this.code = code;
    this.st = null;
    this.key = '';
    this.phase = null;
    this.dead = false;
    this.reloading = false;
    this.again = false;
    this.live = false;
  }

  get me() { return getAuth().profile?.id ?? null; }
  get game() { return this.st.game; }
  get isHost() { return this.game.host_id === this.me; }
  get mine() { return this.st.players.find((p) => p.user_id === this.me) ?? null; }
  get grid() { return gridOf(this.game); }
  get terms() { return termsOf(this.game); }
  get others() { return this.st.players.filter((p) => p.user_id !== this.me); }
  nameOf(userId) { return this.st.players.find((p) => p.user_id === userId)?.name ?? 'Jemand'; }

  async start() {
    render(this.root, loaderHtml('Lade Bingo …'));
    try {
      const [st] = await Promise.all([fetchBingo(this.code), syncClock()]);
      if (this.dead) return;
      if (!st) return this.message({ icon: 'map', title: 'Diesen Raum gibt es nicht', text: 'Prüfe den Code – oder du bist nicht in diesem Spiel.' });
      if (st.game.mode !== 'bingo') { navigate(`/spiel/${this.code}`); return; }
      this.st = st;
      this.unsub = subscribeGame(st.game.id, () => this.reload(), (ok) => { this.live = ok; });
      this.ticks = 0;
      // Echtzeit hält den Stand aktuell; die Abfrage ist nur das Sicherheitsnetz (ohne Echtzeit alle 5 s, sonst alle 15 s)
      this.poll = setInterval(() => { if (!document.hidden && (!this.live || ++this.ticks % 3 === 0)) this.reload(); }, 5000);
      this.apply();
    } catch (err) {
      if (!this.dead) this.message({ icon: 'alert', title: 'Verbindung fehlgeschlagen', text: err.message, retry: true });
    }
  }

  destroy() {
    this.dead = true;
    clearInterval(this.poll);
    this.unsub?.();
    this.phase?.destroy();
    this.phase = null;
  }

  message({ icon: ic = 'info', title: t, text, retry = false, actions = '' }) {
    this.phase?.destroy();
    this.phase = null;
    this.key = '';
    render(this.root, html`<div class="game game--message">${messageCard({ icon: ic, title: t, text, retry, actions })}</div>`);
    $('[data-act="retry"]', this.root)?.addEventListener('click', () => this.start());
  }

  async reload() {
    if (this.dead || !this.st) return;
    if (this.reloading) { this.again = true; return; }
    this.reloading = true;
    try {
      do {
        this.again = false;
        const st = await fetchBingo(this.code);
        if (this.dead) return;
        if (!st) { this.message({ icon: 'map', title: 'Der Raum wurde geschlossen', text: 'Es ist niemand mehr da.' }); return; }
        this.st = st;
        this.apply();
      } while (this.again && !this.dead);
    } catch (err) {
      if (!this.dead) console.warn('Bingo neu laden', err);
    } finally {
      this.reloading = false;
    }
  }

  /** Welche Ansicht gehört zum Stand? Bei Wechsel neu aufbauen, sonst nur aktualisieren. */
  apply() {
    const { game } = this.st;
    const me = this.mine;
    let key;
    if (!me) key = 'missing';
    else if (game.status === 'lobby') key = 'lobby';
    else if (game.status === 'finished') key = 'result';
    else if (me.left_at) key = 'left';
    else if (game.status === 'playing') key = me.done_at ? 'wait-play' : 'play';
    else key = me.votes_done_at ? 'wait-vote' : 'vote';

    if (key === this.key) { this.phase?.update?.(); return; }
    const was = this.key;
    this.key = key;
    this.phase?.destroy();
    this.phase = null;
    if (key === 'missing') return this.message({ icon: 'map', title: 'Du bist nicht in diesem Spiel', text: 'Öffne den Einladungslink, um beizutreten.' });
    if (key === 'lobby') { navigate(`/lobby/${this.code}`); return; }
    if (key === 'left') return this.message({ icon: 'logout', title: 'Du hast das Spiel verlassen', text: 'Du kannst nicht wieder einsteigen.' });
    if (was && !['play', 'wait-play'].includes(was) && key === 'vote') toast.info('Jetzt wird abgestimmt.', { title: 'Suche beendet' });
    const Phase = { play: PlayPhase, 'wait-play': WaitPhase, vote: VotePhase, 'wait-vote': WaitPhase, result: ResultPhase }[key];
    this.phase = new Phase(this, key);
    this.phase.mount();
  }

  /** „Spiel verlassen“ (mit Rückfrage). */
  async leave() {
    const ok = await confirmDialog({
      title: 'Spiel verlassen?',
      message: this.game.status === 'finished' ? 'Zurück zur Startseite?' : 'Deine Bilder bleiben in der Abstimmung, aber du kannst nicht wieder einsteigen.',
      confirmLabel: 'Verlassen', cancelLabel: 'Bleiben', danger: this.game.status !== 'finished',
    });
    if (!ok) return;
    try {
      if (this.game.status !== 'finished') await rpc('leave_game', { p_game_id: this.game.id });
      navigate('/');
    } catch (err) {
      toast.error(err.message, { title: 'Verlassen nicht möglich' });
    }
  }
}

/** Gemeinsame Kopfzeile: Verlassen links, Mitte frei, rechts Ton. */
const hudMarkup = ({ mid = '', end = '' }) => html`
  <header class="bingo__hud">
    <div class="bingo__hud-side"><button class="btn btn--ghost btn--icon btn--round" type="button" data-act="leave" aria-label="Spiel verlassen">${icon('close')}</button></div>
    <div class="bingo__hud-mid">${mid}</div>
    <div class="bingo__hud-side bingo__hud-side--end">${end}${soundToggleMarkup('btn btn--ghost btn--icon btn--round')}</div>
  </header>`;

/** Das Bingo-Feld als Raster (für Karten-Dialog und Auswertung). `state(i)` → 'found' | 'ok' | 'bad' | ''. */
function boardMarkup({ grid, terms, state, line = new Set(), tag = 'button', extra = () => '' }) {
  return html`<div class="bingo-board" style="--grid:${grid}" role="list">
    ${terms.map((t, i) => {
      const s = state(i);
      const cls = `bingo-cell ${s ? `is-${s}` : ''} ${line.has(i) ? 'is-line' : ''}`;
      const inner = html`<span class="bingo-cell__term">${t}</span>${s === 'found' || s === 'ok' ? html`<span class="bingo-cell__mark">${icon('check', { cls: 'icon--sm' })}</span>` : ''}${s === 'bad' ? html`<span class="bingo-cell__mark">${icon('close', { cls: 'icon--sm' })}</span>` : ''}${extra(i)}`;
      return tag === 'button'
        ? html`<button type="button" class="${cls}" data-cell="${i}" role="listitem">${inner}</button>`
        : html`<div class="${cls}" role="listitem">${inner}</div>`;
    })}
  </div>`;
}

// ───────────────────────── Phase 1: Suche ─────────────────────────

class PlayPhase {
  constructor(view) {
    this.v = view;
    this.dead = false;
    this.handles = [];
    this.lastTickSec = null;
    this.rule = makeCountryRule(view.game.settings);
    this.maxPer = Math.max(0, Math.round(Number(view.game.settings?.max_per_country) || 0));
    this.needShapes = this.rule.active || this.maxPer > 0;
    this.lastOk = null;
  }

  /** Text der Plakette oben: Regel, Limit pro Land und (im Street View) das aktuelle Land. */
  ruleText(code) {
    const parts = [];
    if (this.rule.active) parts.push(this.rule.describe(3));
    if (this.maxPer) parts.push(`höchstens ${this.maxPer} je Land`);
    if (code !== undefined) parts.push(`Hier: ${code ? countryName(code) : 'unbekanntes Gebiet'}`);
    return parts.join(' · ');
  }

  /** Meine Bilder im Land `code` (ohne den Begriff `exceptTerm`, der gerade ersetzt würde). */
  shotsInCountry(code, exceptTerm = -1) {
    if (!code) return [];
    return this.v.st.shots.filter((s) => s.user_id === this.v.me && s.term_idx !== exceptTerm && countryAt(s.lat, s.lng) === code);
  }

  $(sel) { return $(sel, this.el); }

  mount() {
    const v = this.v;
    this.el = document.createElement('div');
    this.el.className = 'bingo bingo--play';
    this.el.dataset.street = 'false';
    this.el.dataset.pano = 'false';
    render(this.el, html`
      <div class="bingo__map" id="b-map"></div>
      <div class="bingo__loading" id="b-loading" role="status"><span class="spinner"></span><span id="b-loading-text">Karte wird geladen …</span></div>
      <div class="bingo__flash" aria-hidden="true"></div>
      ${this.needShapes ? html`<div class="bingo__rule" id="b-rule" role="status">${icon('flag', { cls: 'icon--sm' })}<span id="b-rule-text">${this.ruleText()}</span></div>` : ''}
      ${hudMarkup({
        mid: html`<span class="timer" id="timer" role="timer" aria-label="Verbleibende Zeit">${icon('clock')}<span id="timer-text">–:––</span></span>`,
        end: html`<button class="btn btn--secondary btn--sm bingo__cardbtn" type="button" data-act="card">${icon('grid', { cls: 'icon--sm' })}<span id="b-count">0 / ${v.grid ** 2}</span></button>`,
      })}
      <div class="bingo__tools">
        <button class="btn btn--primary" type="button" data-act="resume" data-when="map" id="b-resume">${icon('return')} Zurück zum Bild</button>
        <button class="btn btn--secondary" type="button" data-act="random" data-when="map">${icon('compass')} Zufälliger Ort</button>
        <button class="btn btn--secondary" type="button" data-act="back" data-when="street">${icon('map')} Zur Karte</button>
      </div>
      <p class="bingo__hint" data-when="map" id="b-hint">Klicke auf eine <strong>blaue Linie</strong>, um dort Street View zu öffnen – oder lass dich an einen zufälligen Ort bringen.</p>
      <button class="bingo__shutter" type="button" data-act="shot" data-when="street" aria-label="Screenshot machen">${icon('camera', { cls: 'icon--lg' })}<span>Screenshot</span></button>`);
    v.root.replaceChildren(this.el);
    this.el.addEventListener('click', this.onClick);
    this.onKey = (e) => { if (e.key === 'Escape' && this.sv?.getVisible() && !document.querySelector('dialog[open]')) this.sv.setVisible(false); };
    document.addEventListener('keydown', this.onKey);
    this.timer = setInterval(() => this.tick(), 250);
    this.tick();
    this.updateCount();
    this.initMap();
  }

  destroy() {
    this.dead = true;
    clearInterval(this.timer);
    document.removeEventListener('keydown', this.onKey);
    this.dlg?.close();
    this.handles.forEach((h) => h.remove?.());
    try { this.sv?.setVisible(false); } catch { /* egal */ }
    this.el?.remove();
  }

  update() {
    this.updateCount();
    if (this.dlg) this.renderCard();
  }

  // ───── Karte ─────

  async initMap() {
    const loadingText = this.$('#b-loading-text');
    if (!hasGoogleKey()) {
      this.$('#b-loading .spinner')?.remove();
      loadingText.textContent = 'Es ist noch kein Google-Maps-Key eingetragen – ohne ihn gibt es keine Karte.';
      return;
    }
    try {
      const maps = await loadMaps();
      if (this.dead) return;
      this.maps = maps;
      if (this.needShapes) {
        try { await loadCountryShapes(); } catch (err) {
          console.warn('Ländergrenzen', err);
          toast.error('Die Länderprüfung konnte nicht geladen werden – die Regel wird nur von den anderen beim Abstimmen geprüft.', { title: 'Länder', duration: 6000 });
        }
        if (this.dead) return;
      }
      const map = new maps.Map(this.$('#b-map'), {
        center: { lat: 30, lng: 10 }, zoom: 3, minZoom: 2,
        gestureHandling: 'greedy', clickableIcons: false, backgroundColor: '#12123a',
        streetViewControl: true, mapTypeControl: true, fullscreenControl: false,
        mapTypeControlOptions: { position: maps.ControlPosition.LEFT_BOTTOM, style: maps.MapTypeControlStyle.DROPDOWN_MENU },
        streetViewControlOptions: { position: maps.ControlPosition.RIGHT_BOTTOM },
        zoomControlOptions: { position: maps.ControlPosition.RIGHT_BOTTOM },
      });
      this.map = map;
      this.svc = new maps.StreetViewService();
      new maps.StreetViewCoverageLayer().setMap(map);

      const sv = map.getStreetView();
      this.sv = sv;
      sv.setOptions({
        enableCloseButton: false, fullscreenControl: false, motionTracking: false, motionTrackingControl: false,
        addressControl: true, imageDateControl: true, showRoadLabels: true,
      });
      this.handles.push(sv.addListener('visible_changed', () => {
        const vis = !!sv.getVisible();
        this.el.dataset.street = String(vis);
        if (vis) this.$('#b-hint')?.setAttribute('hidden', '');
      }));
      this.handles.push(map.addListener('click', (e) => this.onMapClick(e)));
      if (this.needShapes) this.handles.push(sv.addListener('position_changed', () => this.checkPosition()));
      this.handles.push(map.addListener('tilesloaded', () => this.$('#b-loading')?.remove()));
      setTimeout(() => this.$('#b-loading')?.remove(), 2500);
    } catch (err) {
      if (this.dead) return;
      this.$('#b-loading .spinner')?.remove();
      loadingText.textContent = err?.message || 'Die Karte konnte nicht geladen werden.';
    }
  }

  async onMapClick(e) {
    if (this.looking || !e?.latLng) return;
    const zoom = this.map.getZoom();
    if (zoom < 5) { toast.info('Zoome näher heran und klicke auf eine blaue Linie.', { title: 'Zu weit weg' }); return; }
    // Klick-Toleranz ≈ 30 Bildpunkte, damit man die dünnen Linien trifft
    const mpp = (156543.03392 * Math.cos((e.latLng.lat() * Math.PI) / 180)) / 2 ** zoom;
    const radius = Math.min(20000, Math.max(25, Math.round(mpp * 30)));
    this.looking = true;
    this.el.classList.add('is-looking');
    try {
      const data = await this.svc.getPanorama({
        location: e.latLng, radius, preference: this.maps.StreetViewPreference.NEAREST, source: this.maps.StreetViewSource.OUTDOOR,
      }).then((res) => res?.data ?? null, () => null);
      if (this.dead) return;
      if (!data) { toast.info('Hier ist keine Street-View-Aufnahme. Klicke genau auf eine blaue Linie.', { title: 'Nichts gefunden' }); return; }
      if (!this.allowedAt(data.location.latLng)) return;
      this.openPano(data.location.pano, data.location.latLng);
    } finally {
      this.looking = false;
      this.el?.classList.remove('is-looking');
    }
  }

  /** Länderregel: darf hier gesucht werden? Sonst Hinweis (Toast) und `false`. */
  allowedAt(latLng, quiet = false) {
    if (!this.rule.active || !latLng) return true;
    const lat = typeof latLng.lat === 'function' ? latLng.lat() : latLng.lat;
    const lng = typeof latLng.lng === 'function' ? latLng.lng() : latLng.lng;
    if (this.rule.allows(lat, lng)) return true;
    if (!quiet) {
      const c = countryAt(lat, lng);
      const where = c ? ` (${countryName(c)})` : '';
      toast.error(`${this.rule.describe(6)}. Dieser Ort${where} ist in diesem Spiel nicht erlaubt.`, { title: 'Falsches Land', duration: 4500 });
    }
    return false;
  }

  /** Im Street View weitergelaufen: Grenze zu einem nicht erlaubten Land → zurück zum letzten erlaubten Bild; Plakette aktualisieren. */
  checkPosition() {
    const sv = this.sv;
    const pos = sv?.getPosition();
    if (!pos || !sv.getVisible()) return;
    const text = this.$('#b-rule-text');
    const c = countryAt(pos.lat(), pos.lng());
    if (this.rule.allows(pos.lat(), pos.lng())) {
      this.lastOk = { pano: sv.getPano(), latLng: pos };
      this.$('#b-rule')?.classList.remove('is-bad');
      if (text) text.textContent = this.ruleText(c);
      return;
    }
    if (this.lastOk?.pano && this.lastOk.pano !== sv.getPano()) {
      sv.setPano(this.lastOk.pano);
      play('timeUp');
      const where = c ? ` (${countryName(c)})` : '';
      toast.error(`Hier${where} darfst du nicht suchen – du bleibst im erlaubten Bereich.`, { title: 'Landesgrenze', duration: 3500 });
    } else {
      this.$('#b-rule')?.classList.add('is-bad');
      if (text) text.textContent = this.ruleText(c ?? null);
    }
  }

  openPano(pano, latLng) {
    const sv = this.sv;
    this.lastOk = { pano, latLng: latLng ?? null };
    this.el.dataset.pano = 'true';
    sv.setPano(pano);
    sv.setPov({ heading: 0, pitch: 0 });
    sv.setZoom(1);
    sv.setVisible(true);
    if (latLng) this.map.panTo(latLng);
    play('pin');
  }

  async randomPlace(btn) {
    if (!this.map || this.looking) return;
    this.looking = true;
    btn.classList.add('is-loading');
    try {
      const rule = this.rule;
      const loc = rule.active
        ? await findLocation({
          attempts: 60, radius: rule.mode === 'only' ? 25000 : 50000,
          sample: rule.mode === 'only' ? () => randomPointIn(rule.codes) : randomPoint,
          accept: (lat, lng) => rule.allows(lat, lng),
        })
        : await findLocation();
      if (this.dead) return;
      this.openPano(loc.pano, { lat: loc.lat, lng: loc.lng });
    } catch (err) {
      if (!this.dead) toast.error(err.message, { title: 'Kein Ort gefunden' });
    } finally {
      this.looking = false;
      btn.classList?.remove('is-loading');
    }
  }

  // ───── Zeit ─────

  tick() {
    const v = this.v;
    const ms = msUntil(v.game.ends_at);
    const box = this.$('#timer');
    if (!box) return;
    if (ms == null) {
      this.$('#timer-text').textContent = 'Offen';
      box.classList.remove('is-urgent');
      return;
    }
    // Nachspielzeit: der Server nimmt noch ein paar Sekunden lang Bilder an
    this.$('#timer-text').textContent = ms > 0 ? fmtClock(ms) : 'Nachspielzeit';
    box.classList.toggle('is-urgent', ms <= 60000);
    const sec = Math.ceil(ms / 1000);
    if (ms > 0 && ms <= 10000 && sec !== this.lastTickSec) { this.lastTickSec = sec; play('tick', sec); }
    if (ms <= 0) this.endIfDue();
  }

  async endIfDue() {
    if (this.ending || this.dead) return;
    this.ending = true;
    try {
      for (let i = 0; i < 25 && !this.dead; i++) {
        const g = await rpc('bingo_end_play', { p_game_id: this.v.game.id, p_force: false });
        if (g?.status !== 'playing') break;
        await sleep(1000);
      }
      play('timeUp');
    } catch (err) {
      console.warn('Suche beenden', err);
    } finally {
      this.ending = false;
      if (!this.dead) this.v.reload();
    }
  }

  // ───── Bilder („Screenshots“) und Feld ─────

  updateCount() {
    const el = this.$('#b-count');
    if (el) el.textContent = `${shotSet(this.v.st, this.v.me).size} / ${this.v.grid ** 2}`;
  }

  onClick = (e) => {
    const b = e.target.closest('[data-act]');
    if (!b || b.disabled) return;
    const act = b.dataset.act;
    if (act === 'leave') this.v.leave();
    else if (act === 'card') this.openCard('view');
    else if (act === 'shot') this.openCard('assign');
    else if (act === 'back') this.sv?.setVisible(false);
    else if (act === 'resume') this.sv?.setVisible(true);
    else if (act === 'random') this.randomPlace(b);
  };

  openCard(mode) {
    if (this.dlg) return;
    this.cardMode = mode;
    const dlg = openDialog({
      title: mode === 'assign' ? 'Welcher Begriff ist hier zu sehen?' : 'Dein Bingo-Feld',
      body: html`<div id="b-card-box" class="stack"></div>`,
      actions: [],
    });
    this.dlg = dlg;
    this.renderCard();
    dlg.el.addEventListener('click', this.onCardClick);
    dlg.then(() => { if (this.dlg === dlg) this.dlg = null; });
  }

  renderCard() {
    const box = this.dlg && $('#b-card-box', this.dlg.el);
    if (!box) return;
    const v = this.v;
    const grid = v.grid;
    const found = shotSet(v.st, v.me);
    const lines = completedLines(grid, found);
    const lineCells = new Set(lines.flat());
    const assign = this.cardMode === 'assign';
    render(box, html`
      ${assign ? html`<p class="muted">Tippe den Begriff an, den dein Bild zeigt. Hat er schon ein Bild, wird es ersetzt.</p>` : ''}
      ${assign && this.maxPer ? this.limitHint() : ''}
      ${boardMarkup({
        grid, terms: v.terms, state: (i) => (found.has(i) ? 'found' : ''), line: lineCells,
        extra: (i) => {
          if (!this.maxPer) return '';
          const sh = v.st.shots.find((x) => x.user_id === v.me && x.term_idx === i);
          const c = sh ? countryAt(sh.lat, sh.lng) : undefined;
          return c ? html`<span class="bingo-cell__votes">${countryName(c)}</span>` : '';
        },
      })}
      <p class="bingo-sum"><strong>${found.size} / ${grid * grid}</strong> Begriffe · <strong>${lines.length}</strong> ${lines.length === 1 ? 'Linie' : 'Linien'} · <strong>${bingoPoints(grid, found)}</strong> Punkte (vorläufig, die anderen stimmen noch ab)</p>
      <div class="dialog__actions" style="margin-top:0">
        <button type="button" class="btn btn--ghost" data-close>${assign ? 'Abbrechen' : 'Weitersuchen'}</button>
        ${assign ? '' : html`<button type="button" class="btn btn--success" data-act="done">${icon('check')} Ich bin fertig</button>`}
      </div>`);
  }

  /** Zeile im Dialog: wie viele Bilder habe ich schon aus dem Land, in dem ich gerade stehe? */
  limitHint() {
    const pos = this.sv?.getPosition();
    const c = pos ? countryAt(pos.lat(), pos.lng()) : undefined;
    if (!c) return '';
    const n = this.shotsInCountry(c).length;
    return html`<p class="muted small">Land hier: <strong>${countryName(c)}</strong> – du hast ${n} von höchstens ${this.maxPer} Bildern aus diesem Land${n >= this.maxPer ? ' (voll: ersetze ein Bild aus diesem Land oder lösche eins)' : ''}.</p>`;
  }

  onCardClick = async (e) => {
    const done = e.target.closest('[data-act="done"]');
    if (done) { this.finish(done); return; }
    const cell = e.target.closest('.bingo-cell[data-cell]');
    if (!cell || cell.disabled || this.saving) return;
    const i = Number(cell.dataset.cell);
    if (this.cardMode === 'assign') await this.saveShot(i, cell);
    else if (shotSet(this.v.st, this.v.me).has(i)) await this.removeShot(i);
  };

  async saveShot(i, cell) {
    const sv = this.sv;
    const pos = sv?.getPosition();
    const pano = sv?.getPano();
    if (!sv || !pos || !pano) { toast.error('Es ist gerade kein Street-View-Bild offen.'); return; }
    if (!this.allowedAt(pos)) return;
    if (this.maxPer) {
      const c = countryAt(pos.lat(), pos.lng());
      const mine = this.shotsInCountry(c, i);
      if (c && mine.length >= this.maxPer) {
        const names = mine.map((x) => `„${this.v.terms[x.term_idx]}“`).join(', ');
        toast.error(`Du hast schon ${mine.length} Bilder aus ${countryName(c)} (${names}). Lösche zuerst eins im Bingo-Feld (Bild antippen) oder suche in einem anderen Land.`, { title: `Höchstens ${this.maxPer} je Land`, duration: 7000 });
        cell.classList.remove('is-loading');
        return;
      }
    }
    const pov = sv.getPov();
    this.saving = true;
    cell.classList.add('is-loading');
    try {
      const row = await rpc('bingo_shot', {
        p_game_id: this.v.game.id, p_term: i, p_pano: pano, p_lat: pos.lat(), p_lng: pos.lng(),
        p_heading: pov.heading, p_pitch: pov.pitch, p_zoom: sv.getZoom() ?? 1,
      });
      const shots = this.v.st.shots.filter((s) => !(s.user_id === this.v.me && s.term_idx === i));
      if (row) shots.push(row);
      this.v.st = { ...this.v.st, shots };
      play('shutter');
      this.flash();
      this.updateCount();
      toast.success(`„${this.v.terms[i]}“ gespeichert.`, { duration: 2500 });
      this.dlg?.close();
    } catch (err) {
      cell.classList.remove('is-loading');
      toast.error(err.message, { title: 'Screenshot nicht gespeichert' });
    } finally {
      this.saving = false;
    }
  }

  async removeShot(i) {
    const ok = await confirmDialog({ title: 'Bild entfernen?', message: `Das Bild für „${this.v.terms[i]}“ wird gelöscht. Du kannst danach ein neues machen.`, confirmLabel: 'Entfernen', danger: true });
    if (!ok || this.dead) return;
    try {
      await rpc('bingo_remove_shot', { p_game_id: this.v.game.id, p_term: i });
      this.v.st = { ...this.v.st, shots: this.v.st.shots.filter((s) => !(s.user_id === this.v.me && s.term_idx === i)) };
      this.updateCount();
      this.renderCard();
    } catch (err) {
      toast.error(err.message, { title: 'Entfernen nicht möglich' });
    }
  }

  flash() {
    const f = this.$('.bingo__flash');
    if (!f || prefersReducedMotion()) return;
    f.classList.remove('is-on');
    void f.offsetWidth;
    f.classList.add('is-on');
  }

  async finish(btn) {
    const v = this.v;
    const found = shotSet(v.st, v.me).size;
    const n = v.grid ** 2;
    const ok = await confirmDialog({
      title: 'Fertig?',
      message: `${found < n ? `Du hast erst ${found} von ${n} Begriffen. ` : ''}Danach kannst du keine Bilder mehr ändern. Sobald alle fertig sind (oder die Zeit abläuft), wird abgestimmt.`,
      confirmLabel: 'Ja, fertig', cancelLabel: 'Weitersuchen',
    });
    if (!ok || this.dead) return;
    btn.classList.add('is-loading');
    try {
      await rpc('bingo_done', { p_game_id: v.game.id });
      this.dlg?.close();
      v.reload();
    } catch (err) {
      btn.classList.remove('is-loading');
      toast.error(err.message, { title: 'Das hat nicht geklappt' });
    }
  }
}

// ───────────────────────── Warten (fertig, andere noch nicht) ─────────────────────────

class WaitPhase {
  constructor(view, key) {
    this.v = view;
    this.key = key;
    this.voting = key === 'wait-vote';
  }

  mount() {
    this.el = document.createElement('div');
    this.el.className = 'bingo bingo--wait';
    this.v.root.replaceChildren(this.el);
    this.el.addEventListener('click', this.onClick);
    this.timer = setInterval(() => this.tickTimer(), 500);
    this.update();
  }

  destroy() {
    clearInterval(this.timer);
    this.el?.remove();
  }

  update() {
    const v = this.v;
    const flag = this.voting ? 'votes_done_at' : 'done_at';
    const active = v.st.players.filter((p) => !p.left_at);
    const waiting = active.filter((p) => !p[flag]);
    const found = shotSet(v.st, v.me).size;
    render(this.el, html`
      ${hudMarkup({})}
      <section class="card stack bingo-wait" aria-live="polite">
        <span class="card__icon card__icon--yellow">${icon(this.voting ? 'check' : 'camera', { cls: 'icon--lg' })}</span>
        <h1 class="h2">${this.voting ? 'Deine Stimmen sind drin' : 'Du bist fertig'}</h1>
        <p class="muted">${this.voting
          ? 'Sobald alle abgestimmt haben, gibt es die Auswertung.'
          : `Du hast ${found} von ${v.grid ** 2} Begriffen gefunden. Sobald alle fertig sind${v.game.ends_at ? ' oder die Zeit abläuft' : ''}, wird abgestimmt.`}</p>
        ${!this.voting && v.game.ends_at ? html`<p class="timer" id="timer">${icon('clock')}<span id="timer-text">–:––</span></p>` : ''}
        <ul class="bingo-wait__list">
          ${active.map((p) => html`<li class="${p[flag] ? 'is-done' : ''}">${avatar({ name: p.name, url: p.avatar, size: 'sm' })}<span>${p.name}</span>
            <span class="badge ${p[flag] ? 'badge--green' : ''}">${p[flag] ? 'fertig' : 'noch dabei …'}</span></li>`)}
        </ul>
        ${v.isHost && waiting.length ? html`<button class="btn btn--secondary" type="button" data-act="force">${this.voting ? 'Auswertung jetzt starten' : 'Suche jetzt beenden'}</button>
          <p class="muted small">Als Host kannst du nicht länger warten. Wer noch nicht fertig ist, wird mitgenommen.</p>` : ''}
        ${this.voting ? '' : html`<p class="muted small">Noch weitersuchen? Das geht nicht mehr – deine Bilder sind abgegeben.</p>`}
      </section>`);
    this.tickTimer();
  }

  tickTimer() {
    const t = $('#timer-text', this.el);
    if (!t) return;
    const ms = msUntil(this.v.game.ends_at);
    t.textContent = ms == null ? 'Offen' : fmtClock(ms);
    if (ms != null && ms <= 0 && !this.ending && !this.voting) {
      this.ending = true;
      rpc('bingo_end_play', { p_game_id: this.v.game.id, p_force: false })
        .catch(() => {}).finally(() => { setTimeout(() => { this.ending = false; this.v.reload(); }, 1200); });
    }
  }

  onClick = async (e) => {
    const b = e.target.closest('[data-act]');
    if (!b) return;
    if (b.dataset.act === 'leave') return this.v.leave();
    if (b.dataset.act === 'force') {
      const ok = await confirmDialog({
        title: this.voting ? 'Auswertung jetzt starten?' : 'Suche jetzt beenden?',
        message: this.voting ? 'Bilder, über die noch nicht abgestimmt wurde, zählen dann ohne weitere Stimmen.' : 'Alle, die noch suchen, werden sofort zur Abstimmung geschickt.',
        confirmLabel: 'Jetzt beenden', danger: true,
      });
      if (!ok) return;
      b.classList.add('is-loading');
      try {
        await rpc(this.voting ? 'bingo_end_voting' : 'bingo_end_play', this.voting ? { p_game_id: this.v.game.id } : { p_game_id: this.v.game.id, p_force: true });
        this.v.reload();
      } catch (err) {
        b.classList.remove('is-loading');
        toast.error(err.message, { title: 'Das hat nicht geklappt' });
      }
    }
  };
}

// ───────────────────────── Phase 2: Abstimmung ─────────────────────────

class VotePhase {
  constructor(view) {
    this.v = view;
    this.dead = false;
    this.i = 0;
    this.handles = [];
  }

  $(sel) { return $(sel, this.el); }

  mount() {
    const v = this.v;
    const order = new Map(v.st.players.map((p, i) => [p.user_id, i]));
    this.queue = v.st.shots
      .filter((s) => s.user_id !== v.me)
      .sort((a, b) => a.term_idx - b.term_idx || order.get(a.user_id) - order.get(b.user_id));
    this.votes = new Map(v.st.votes.map((x) => [x.shot_id, x.ok]));
    const first = this.queue.findIndex((s) => !this.votes.has(s.id));
    this.i = first < 0 ? 0 : first;

    this.el = document.createElement('div');
    this.el.className = 'bingo bingo--vote';
    this.el.dataset.missing = 'false';
    render(this.el, html`
      <div class="bingo__map" id="v-pano"></div>
      <div class="pano-lock" id="v-lock"></div>
      <div class="bingo__loading" id="b-loading" role="status"><span class="spinner"></span><span id="b-loading-text">Street View wird geladen …</span></div>
      <p class="bingo__missing" role="status">Dieses Bild ist bei Google nicht mehr abrufbar. Entscheide nach dem, was du siehst – oder stimme mit „Nein“.</p>
      ${hudMarkup({ mid: html`<span class="badge badge--purple" id="v-progress"></span>` })}
      <section class="vote-panel" aria-live="polite">
        <div class="vote-panel__who" id="v-who"></div>
        <h1 class="vote-panel__q" id="v-q"></h1>
        <div class="vote-panel__row">
          <button class="btn btn--ghost btn--icon btn--round" type="button" data-act="prev" aria-label="Voriges Bild">${icon('play', { cls: 'flip-x' })}</button>
          <button class="btn btn--danger btn--lg vote-btn" type="button" data-act="no">${icon('close')} Nein</button>
          <button class="btn btn--success btn--lg vote-btn" type="button" data-act="yes">${icon('check')} Ja</button>
          <button class="btn btn--ghost btn--icon btn--round vote-next" type="button" data-act="next" aria-label="Nächstes Bild">${icon('play')}</button>
        </div>
        <div class="vote-panel__row vote-panel__row--end">
          <label class="switch"><input type="checkbox" role="switch" id="v-look"><span class="switch__track"></span><span>Umschauen</span></label>
          <button class="btn btn--primary" type="button" data-act="finish">${icon('check')} Abstimmung abschließen</button>
        </div>
      </section>`);
    v.root.replaceChildren(this.el);
    this.el.addEventListener('click', this.onClick);
    this.$('#v-look').addEventListener('change', (e) => { this.$('#v-lock').hidden = e.target.checked; });
    this.onKey = (e) => {
      if (document.querySelector('dialog[open]') || e.target.matches?.('input,textarea,select')) return;
      if (e.key === 'ArrowLeft') this.go(-1);
      else if (e.key === 'ArrowRight') this.go(1);
      else if (e.key.toLowerCase() === 'j' || e.key.toLowerCase() === 'y') this.vote(true);
      else if (e.key.toLowerCase() === 'n') this.vote(false);
    };
    document.addEventListener('keydown', this.onKey);
    this.rule = makeCountryRule(v.game.settings);
    this.needShapes = this.rule.active || Number(v.game.settings?.max_per_country) > 0;
    this.refresh();
    this.initPano();
    if (this.needShapes) loadCountryShapes().then(() => { if (!this.dead) this.refresh(); }, () => {});
  }

  destroy() {
    this.dead = true;
    document.removeEventListener('keydown', this.onKey);
    this.handles.forEach((h) => h.remove?.());
    try { this.pano?.setVisible(false); } catch { /* egal */ }
    this.el?.remove();
  }

  update() { /* Stimmen liegen lokal; der Server schaltet die Phase selbst um */ }

  get cur() { return this.queue[this.i] ?? null; }

  async initPano() {
    const text = this.$('#b-loading-text');
    if (!hasGoogleKey()) { this.$('#b-loading .spinner')?.remove(); text.textContent = 'Ohne Google-Maps-Key gibt es kein Street View – du kannst trotzdem abstimmen.'; return; }
    try {
      const maps = await loadMaps();
      if (this.dead) return;
      this.pano = new maps.StreetViewPanorama(this.$('#v-pano'), {
        addressControl: false, showRoadLabels: false, imageDateControl: false, panControl: false, zoomControl: false,
        fullscreenControl: false, enableCloseButton: false, motionTracking: false, motionTrackingControl: false,
        linksControl: false, clickToGo: false, scrollwheel: true, disableDoubleClickZoom: true,
        pano: this.cur?.pano_id, pov: { heading: this.cur?.heading ?? 0, pitch: this.cur?.pitch ?? 0 }, zoom: this.cur?.zoom ?? 1,
      });
      this.handles.push(this.pano.addListener('status_changed', () => this.onStatus()));
      this.handles.push(this.pano.addListener('pano_changed', () => this.applyPov()));
      this.$('#b-loading')?.remove();
      this.showShot();
    } catch (err) {
      if (this.dead) return;
      this.$('#b-loading .spinner')?.remove();
      text.textContent = err?.message || 'Street View konnte nicht geladen werden.';
    }
  }

  /** Das Bild des Mitspielers im Panorama zeigen (gleiche Stelle, gleicher Blick, gleicher Zoom). */
  showShot() {
    const s = this.cur;
    if (!this.pano || !s) return;
    this.fell = false;
    this.el.dataset.missing = 'false';
    this.pano.setPano(s.pano_id);
    this.applyPov();
  }

  applyPov() {
    const s = this.cur;
    if (!this.pano || !s) return;
    this.pano.setPov({ heading: s.heading, pitch: s.pitch });
    this.pano.setZoom(s.zoom);
  }

  onStatus() {
    const s = this.cur;
    const status = this.pano?.getStatus?.();
    if (!s || !status || status === 'OK') return;
    if (!this.fell) { this.fell = true; this.pano.setPosition({ lat: s.lat, lng: s.lng }); return; }
    this.el.dataset.missing = 'true';
  }

  refresh() {
    const v = this.v;
    const s = this.cur;
    const total = this.queue.length;
    const voted = this.queue.filter((x) => this.votes.has(x.id)).length;
    $('#v-progress', this.el).textContent = total ? `Bild ${this.i + 1} / ${total} · ${voted} bewertet` : 'Keine Bilder';
    if (!s) {
      $('#v-who', this.el).textContent = '';
      $('#v-q', this.el).textContent = 'Es gibt nichts abzustimmen.';
      return;
    }
    const p = v.st.players.find((x) => x.user_id === s.user_id);
    const cc = this.needShapes ? countryAt(s.lat, s.lng) : undefined;
    const bad = this.rule.active && cc !== undefined && !this.rule.allows(s.lat, s.lng);
    render($('#v-who', this.el), html`${avatar({ name: p?.name ?? '', url: p?.avatar ?? '', size: 'sm' })}<span>Bild von <strong>${p?.name ?? 'Jemand'}</strong></span>${
      cc !== undefined ? html`<span class="vote-country ${bad ? 'is-bad' : ''}">· ${cc ? countryName(cc) : 'unbekanntes Gebiet'}${bad ? ' – laut Regel nicht erlaubt!' : ''}</span>` : ''}`);
    render($('#v-q', this.el), html`Ist hier <em class="vote-term">${v.terms[s.term_idx] ?? '?'}</em> zu sehen?`);
    const mine = this.votes.get(s.id);
    this.$('[data-act="yes"]').classList.toggle('is-picked', mine === true);
    this.$('[data-act="no"]').classList.toggle('is-picked', mine === false);
    this.$('[data-act="yes"]').setAttribute('aria-pressed', String(mine === true));
    this.$('[data-act="no"]').setAttribute('aria-pressed', String(mine === false));
    this.$('[data-act="prev"]').disabled = this.i <= 0;
    this.$('[data-act="next"]').disabled = this.i >= total - 1;
  }

  go(d) {
    const n = this.i + d;
    if (n < 0 || n >= this.queue.length) return;
    this.i = n;
    this.$('#v-look').checked = false;
    this.$('#v-lock').hidden = false;
    this.refresh();
    this.showShot();
  }

  async vote(ok) {
    const s = this.cur;
    if (!s || this.busy) return;
    const was = this.votes.get(s.id);
    const next = was === ok ? null : ok; // dieselbe Taste noch einmal = Stimme zurücknehmen
    this.busy = true;
    if (next === null) this.votes.delete(s.id); else this.votes.set(s.id, next);
    this.refresh();
    try {
      await rpc('bingo_vote', { p_shot_id: s.id, p_ok: next });
      if (next !== null) { play('pin'); setTimeout(() => { if (!this.dead && this.cur === s) this.go(1); }, 220); }
    } catch (err) {
      if (was === undefined) this.votes.delete(s.id); else this.votes.set(s.id, was);
      this.refresh();
      toast.error(err.message, { title: 'Stimme nicht gespeichert' });
    } finally {
      this.busy = false;
    }
  }

  onClick = async (e) => {
    const b = e.target.closest('[data-act]');
    if (!b || b.disabled) return;
    const act = b.dataset.act;
    if (act === 'leave') this.v.leave();
    else if (act === 'prev') this.go(-1);
    else if (act === 'next') this.go(1);
    else if (act === 'yes') this.vote(true);
    else if (act === 'no') this.vote(false);
    else if (act === 'finish') this.finish(b);
  };

  async finish(btn) {
    const open = this.queue.filter((s) => !this.votes.has(s.id)).length;
    const ok = await confirmDialog({
      title: 'Abstimmung abschließen?',
      message: open ? `${open} ${open === 1 ? 'Bild ist' : 'Bilder sind'} noch nicht bewertet (ohne Stimme zählt ein Bild nicht gegen den Spieler). Danach kannst du nichts mehr ändern.` : 'Danach kannst du nichts mehr ändern.',
      confirmLabel: 'Abschließen', cancelLabel: 'Weiter abstimmen',
    });
    if (!ok || this.dead) return;
    btn.classList.add('is-loading');
    try {
      await rpc('bingo_votes_done', { p_game_id: this.v.game.id });
      this.v.reload();
    } catch (err) {
      btn.classList.remove('is-loading');
      toast.error(err.message, { title: 'Das hat nicht geklappt' });
    }
  }
}

// ───────────────────────── Phase 3: Auswertung ─────────────────────────

class ResultPhase {
  constructor(view) {
    this.v = view;
    this.pick = view.me;
  }

  mount() {
    const v = this.v;
    this.el = document.createElement('div');
    this.el.className = 'bingo bingo--result';
    v.root.replaceChildren(this.el);
    this.el.addEventListener('click', this.onClick);
    this.render();
    play(this.winners().some((p) => p.user_id === v.me) ? 'win' : 'finish');
    if (!prefersReducedMotion()) {
      $$pts(this.el).forEach((el) => countUp(el, Number(el.dataset.pts), { duration: 1100 }));
    }
  }

  destroy() { this.el?.remove(); }
  update() { /* Ergebnis steht fest */ }

  ranking() {
    return [...this.v.st.players].sort((a, b) => b.total_score - a.total_score || b.bingo_found - a.bingo_found || Date.parse(a.joined_at) - Date.parse(b.joined_at));
  }

  /** Platz je Spieler: gleiche Punkte = gleicher Platz (1, 1, 3, …). */
  places(rank) {
    return rank.map((p) => 1 + rank.filter((q) => q.total_score > p.total_score).length);
  }

  /** Alle auf Platz 1 (bei Gleichstand mehrere). */
  winners() {
    const rank = this.ranking();
    const top = rank[0]?.total_score;
    return rank.filter((p) => p.total_score === top);
  }

  render() {
    const v = this.v;
    const grid = v.grid;
    const n = grid * grid;
    const rank = this.ranking();
    const places = this.places(rank);
    const winners = this.winners();
    const winner = rank[0];
    const pickP = v.st.players.find((p) => p.user_id === this.pick) ?? winner;
    const shots = v.st.shots.filter((s) => s.user_id === pickP.user_id);
    const ok = new Set(shots.filter((s) => s.accepted).map((s) => s.term_idx));
    const lineCells = new Set(completedLines(grid, ok).flat());
    const shotOf = (i) => shots.find((s) => s.term_idx === i);
    const iWon = winners.some((p) => p.user_id === v.me);
    const names = winners.map((p) => p.name);
    const nameList = names.length > 1 ? `${names.slice(0, -1).join(', ')} und ${names[names.length - 1]}` : (names[0] ?? '–');
    const headline = winners.length > 1
      ? (iWon ? html`Gleichstand: du teilst Platz 1 mit <span class="accent">${winners.filter((p) => p.user_id !== v.me).map((p) => p.name).join(', ')}</span>` : html`Gleichstand: <span class="accent">${nameList}</span> sind vorn`)
      : (iWon ? 'Du hast gewonnen!' : html`<span class="accent">${winner?.name ?? '–'}</span> gewinnt`);
    render(this.el, html`
      <div class="bingo-result container stack stack--lg">
        <header class="bingo-result__head">
          <span class="eyebrow">Geo-Bingo · Auswertung</span>
          <h1 class="h1">${headline}</h1>
          <p class="muted">Ein Begriff zählt mit 1 Punkt, jede volle Reihe, Spalte oder Diagonale bringt 2 Bonuspunkte.</p>
        </header>

        <ol class="bingo-rank" aria-label="Rangliste">
          ${rank.map((p, i) => html`
            <li class="bingo-rank__row ${p.user_id === pickP.user_id ? 'is-picked' : ''} ${p.user_id === v.me ? 'is-me' : ''}" style="--d:${i * 90}ms">
              <button type="button" class="bingo-rank__btn" data-pick="${p.user_id}" aria-pressed="${p.user_id === pickP.user_id}">
                <span class="bingo-rank__no">${places[i] === 1 ? icon('crown', { cls: 'icon--sm' }) : places[i]}</span>
                ${avatar({ name: p.name, url: p.avatar, size: 'md', ring: places[i] === 1 ? 'yellow' : '' })}
                <span class="bingo-rank__name">${p.name}${p.user_id === v.me ? html` <span class="badge badge--purple">Du</span>` : ''}</span>
                <span class="bingo-rank__facts">${p.bingo_found} / ${n} · ${p.bingo_lines} ${p.bingo_lines === 1 ? 'Linie' : 'Linien'}</span>
                <span class="bingo-rank__pts"><span class="num" data-pts="${p.total_score}">${fmtNum(p.total_score)}</span> <small>Pkt.</small></span>
              </button>
            </li>`)}
        </ol>

        <section class="card stack" aria-labelledby="board-title">
          <h2 class="h3" id="board-title">Feld von ${pickP.user_id === v.me ? 'dir' : pickP.name}</h2>
          ${boardMarkup({
            grid, terms: v.terms, tag: 'div', line: lineCells,
            state: (i) => { const s = shotOf(i); return !s ? '' : s.accepted ? 'ok' : 'bad'; },
            extra: (i) => { const s = shotOf(i); return s ? html`<span class="bingo-cell__votes">${s.yes_votes ?? 0} Ja · ${s.no_votes ?? 0} Nein</span>` : ''; },
          })}
          <p class="muted small"><span class="legend legend--ok"></span> anerkannt · <span class="legend legend--bad"></span> abgelehnt · leer: kein Bild</p>
        </section>

        <div class="cluster cluster--center">
          <button class="btn btn--success btn--lg" type="button" data-act="rematch">${icon('swords')} Revanche</button>
          <a class="btn btn--ghost btn--lg" href="#/">${icon('flag')} Zur Startseite</a>
        </div>
      </div>`);
  }

  onClick = async (e) => {
    const pick = e.target.closest('[data-pick]');
    if (pick) { this.pick = pick.dataset.pick; this.render(); return; }
    const b = e.target.closest('[data-act="rematch"]');
    if (!b || b.disabled) return;
    const v = this.v;
    b.classList.add('is-loading');
    try {
      // Gleiche Einstellungen, neue zufällige Begriffe
      const game = await rpc('create_game', {
        p_mode: 'bingo',
        p_settings: {
          grid: v.grid, time_limit_s: v.game.settings?.time_limit_s ?? 0, terms: randomTerms(v.grid ** 2, []),
          country_mode: v.game.settings?.country_mode ?? 'off', countries: v.game.settings?.countries ?? [],
          max_per_country: v.game.settings?.max_per_country ?? 0,
        },
      });
      const copied = await copyText(inviteLink(game.code));
      toast.success(copied ? 'Neuer Raum erstellt – der Einladungslink ist kopiert. Schick ihn an die anderen.' : 'Neuer Raum erstellt.');
      navigate(`/lobby/${game.code}`);
    } catch (err) {
      b.classList.remove('is-loading');
      toast.error(err.message, { title: 'Revanche nicht möglich' });
    }
  };
}

const $$pts = (root) => Array.from(root.querySelectorAll('[data-pts]'));
