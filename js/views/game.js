// Copyright (C) 2026 CraftCode Studios
// SPDX-License-Identifier: AGPL-3.0-or-later
// Geoquest – Spielansicht (#/spiel/CODE): Street View, Rate-Karte, Timer, Ergebnis nach jeder Runde, Endabrechnung.
//
// Ablauf (der Server ist die Wahrheit, der Browser lädt den Spielstand bei Änderungen neu):
//   Runde läuft (Tipp fehlt) → Tipp abgegeben („Warten“ in Party/Duell) → Runde aufgelöst (Ergebnis) → nächste Runde …
//   → Spiel beendet (Endabrechnung). Gespielt wird mit games / game_players / rounds / guesses (nur lesen)
//   und den RPCs submit_guess, finish_round, advance_round.

import { html, render, $, $$, fmtNum, raw } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { avatar } from '../ui/avatar.js';
import { toast } from '../ui/toast.js';
import { confirmDialog } from '../ui/dialog.js';
import { animateScore, countUp } from '../ui/motion.js';
import { rpc } from '../api.js';
import { getAuth } from '../auth.js';
import { navigate } from '../router.js';
import { hasGoogleKey } from '../config.js';
import { loadMaps, mapsAuthFailed, fmtDistance } from '../maps.js';
import { findLocation } from '../location.js';
import { syncClock, msUntil, serverNow } from '../clock.js';
import { fetchGame, subscribeGame, currentRound, guessOf, totalRounds, pointsByRound, MAX_POINTS_PER_ROUND } from '../game-state.js';
import { createPanorama } from '../game/panorama.js';
import { createGuessMap } from '../game/guess-map.js';
import { createResultMap } from '../game/result-map.js';
import { hudMarkup, fmtClock } from '../game/hud.js';
import { finalMarkup, animateFinal } from '../game/final.js';
import { stripMarkup, updateStrip } from '../game/players-strip.js';

export const title = 'Spiel';
export const chrome = 'game';

/**
 * Läuft die Zeit ab, während ein Pin gesetzt, aber nicht bestätigt ist: automatisch abgeben?
 * Laut Spielregel („Tippt man nicht rechtzeitig, 0 Punkte“) nein – auf true stellen, wenn der gesetzte Pin zählen soll
 * (der Server nimmt Tipps noch 3 Sekunden nach Ablauf an).
 */
const AUTO_SUBMIT_PIN_ON_TIMEOUT = false;

const DUEL_NEXT_DELAY_MS = 4000; // advance_round im Duell: frühestens 4 s nach der Auflösung

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export function mount(root, { params }) {
  const game = new GameView(root, params.code);
  game.start();
  return () => game.destroy();
}

class GameView {
  constructor(root, code) {
    this.root = root;
    this.code = code;
    this.st = null;
    this.key = '';            // welche Ansicht gerade steht (Runde / Ergebnis / Ende)
    this.token = 0;           // verwirft veraltete asynchrone Aufbauten
    this.dead = false;
    this.showFinal = false;
    this.live = false;        // Echtzeit-Verbindung steht
    this.reloading = false;
    this.again = false;
    this.parts = [];          // Aufräum-Funktionen der aktuellen Ansicht
    this.timeUpFor = '';
    this.nextLoc = null;
    this.mapsAlert = () => toast.error('Google lehnt den Maps-Schlüssel ab. Bitte Schlüssel, erlaubte Adressen und Abrechnung in der Google Cloud Console prüfen.', { title: 'Karten nicht verfügbar', duration: 0 });
  }

  get me() { return getAuth().profile?.id ?? null; }

  // ───────────────────────── Start / Ende ─────────────────────────

  async start() {
    this.showLoader();
    document.addEventListener('geoquest:maps-auth-failure', this.mapsAlert);
    if (mapsAuthFailed()) this.mapsAlert();
    try {
      const [st] = await Promise.all([fetchGame(this.code), syncClock()]);
      if (this.dead) return;
      if (!st) return this.showMissing();
      this.st = st;
      this.showFinal = st.game.status === 'finished'; // beendetes Spiel direkt als Endabrechnung zeigen
      this.unsub = subscribeGame(st.game.id, () => this.reload(), (ok) => { this.live = ok; });
      this.poll = setInterval(() => { if (!this.live && !document.hidden) this.reload(); }, 5000);
      this.render();
    } catch (err) {
      if (this.dead) return;
      this.showMessage({ icon: 'alert', title: 'Verbindung fehlgeschlagen', text: err.message, retry: true });
    }
  }

  destroy() {
    this.dead = true;
    this.token++;
    document.removeEventListener('geoquest:maps-auth-failure', this.mapsAlert);
    clearInterval(this.poll);
    this.unsub?.();
    this.teardown();
  }

  teardown() {
    clearInterval(this.tick);
    clearTimeout(this.waitTimer);
    this.tick = 0;
    this.parts.forEach((fn) => { try { fn(); } catch (e) { console.warn(e); } });
    this.parts = [];
    this.pano = this.guessMap = this.resultMap = null;
  }

  // ───────────────────────── Laden ─────────────────────────

  async reload() {
    if (this.dead) return;
    if (this.reloading) { this.again = true; return; }
    this.reloading = true;
    try {
      do {
        this.again = false;
        const st = await fetchGame(this.code);
        if (this.dead) return;
        if (!st) return this.showMissing();
        this.st = st;
        this.render();
      } while (this.again && !this.dead);
    } catch (err) {
      if (!this.dead) console.warn('reload', err);
    } finally {
      this.reloading = false;
    }
  }

  // ───────────────────────── Phasen ─────────────────────────

  render() {
    const { game } = this.st;
    if (game.status === 'lobby') { navigate(`/lobby/${this.code}`); return; }
    this.noticeHostChange();
    const round = currentRound(this.st);
    if (!round) return this.showMessage({ icon: 'alert', title: 'Runde nicht gefunden', text: 'Das Spiel hat noch keine Runde.', retry: true });

    let key;
    if (game.status === 'finished' && this.showFinal) key = 'final';
    else if (round.finished_at) key = `result:${round.id}`;
    else key = `round:${round.id}`;

    if (key === this.key) return this.update();
    this.teardown();
    this.key = key;
    const token = ++this.token;
    if (key === 'final') this.buildFinal();
    else if (key.startsWith('result')) this.buildResult(token);
    else this.buildRound(token);
  }

  /** Wechselt der Host mitten im Spiel (der alte hat es verlassen), kurz Bescheid geben. */
  noticeHostChange() {
    const { game, players } = this.st;
    if (this.hostId && this.hostId !== game.host_id && game.mode !== 'solo') {
      if (game.host_id === this.me) toast.info('Du bist jetzt der Host und startest die nächsten Runden.', { title: 'Host-Wechsel' });
      else toast.info(`${players.find((p) => p.user_id === game.host_id)?.name ?? 'Jemand'} ist jetzt der Host.`, { title: 'Host-Wechsel' });
    }
    this.hostId = game.host_id;
  }

  get hostName() { return this.st.players.find((p) => p.user_id === this.st.game.host_id)?.name ?? 'Der Host'; }

  update() {
    if (this.key.startsWith('round')) this.updateRound();
    else if (this.key.startsWith('result')) this.updateResult();
  }

  // ───────────────────────── Meldungen ─────────────────────────

  showLoader() {
    render(this.root, html`<div class="game game--message"><div class="loader" role="status"><div class="pin-loader"><span class="pin-loader__pin">${icon('pin')}</span><span class="pin-loader__shadow"></span></div><span>Lade Spiel …</span></div></div>`);
  }

  showMessage({ icon: ic = 'info', title: t, text, retry = false, home = true, join = false }) {
    this.teardown();
    this.key = 'message';
    this.token++;
    render(this.root, html`
      <div class="game game--message">
        <div class="card game__notice stack">
          <span class="card__icon card__icon--yellow">${icon(ic, { cls: 'icon--lg' })}</span>
          <h1 class="h2">${t}</h1>
          <p class="muted">${text}</p>
          <div class="cluster">
            ${retry ? html`<button class="btn btn--secondary" type="button" data-act="retry">${icon('return')} Erneut versuchen</button>` : ''}
            ${join ? html`<button class="btn btn--success" type="button" data-act="join">${icon('group')} Raum beitreten</button>` : ''}
            ${home ? html`<a class="btn btn--ghost" href="#/">${icon('flag')} Zur Startseite</a>` : ''}
          </div>
        </div>
      </div>`);
    const onClick = async (e) => {
      const b = e.target.closest('[data-act]');
      if (!b) return;
      if (b.dataset.act === 'retry') { this.key = ''; this.st ? this.render() : this.start(); }
      if (b.dataset.act === 'join') {
        b.classList.add('is-loading');
        try { await rpc('join_game', { p_code: this.code }); navigate(`/lobby/${this.code}`); }
        catch (err) { b.classList.remove('is-loading'); toast.error(err.message, { title: 'Beitritt nicht möglich' }); }
      }
    };
    this.root.addEventListener('click', onClick);
    this.parts.push(() => this.root.removeEventListener('click', onClick));
  }

  showMissing() {
    this.showMessage({
      icon: 'map', title: 'Diesen Raum gibt es nicht',
      text: 'Entweder stimmt der Code nicht, oder du bist in diesem Spiel nicht dabei. Wenn du eingeladen wurdest, kannst du hier beitreten.',
      join: true,
    });
  }

  showMapsProblem(err) {
    if (err?.kind === 'no-key') {
      this.showMessage({
        icon: 'map', title: 'Karten sind noch nicht eingerichtet',
        text: 'Für Street View und die Rate-Karte fehlt der Google-Maps-Schlüssel. Wer Geoquest betreibt, trägt ihn in js/config.js ein (siehe CLAUDE.md, „Google-API-Key“).',
      });
    } else {
      this.showMessage({ icon: 'alert', title: 'Karten nicht erreichbar', text: err?.message ?? 'Google Maps konnte nicht geladen werden.', retry: true });
    }
  }

  // ───────────────────────── Gemeinsames ─────────────────────────

  myTotal() { return this.st.players.find((p) => p.user_id === this.me)?.total_score ?? 0; }

  bindExit() {
    const btn = $('#btn-exit', this.root);
    if (!btn) return;
    const onClick = async () => {
      const { game, players } = this.st;
      const duel = game.mode === 'duel' && game.status === 'playing';
      // Party: Verlässt der Host das Spiel, geht die Rolle an den nächsten Mitspieler (macht der Server)
      const handover = game.mode === 'party' && game.status === 'playing' && game.host_id === this.me && players.length > 1;
      const nextHost = handover ? players.find((p) => p.user_id !== this.me)?.name : '';
      const ok = await confirmDialog({
        title: duel ? 'Aufgeben?' : 'Spiel verlassen?',
        message: duel
          ? 'Wenn du aufgibst, zählt das als Niederlage.'
          : handover
            ? `Du bist der Host. Wenn du gehst, startet ${nextHost} die nächsten Runden. Dein Stand bleibt gespeichert, über die Adresse kommst du zurück.`
            : 'Dein bisheriger Stand bleibt gespeichert. Über die Adresse dieses Spiels kommst du zurück.',
        confirmLabel: duel ? 'Aufgeben' : 'Verlassen',
        cancelLabel: 'Weiterspielen',
        danger: duel,
      });
      if (!ok) return;
      if (duel || handover) {
        try { await rpc('leave_game', { p_game_id: this.st.game.id }); }
        catch (err) { toast.error(err.message); return; }
      }
      navigate('/');
    };
    btn.addEventListener('click', onClick);
    this.parts.push(() => btn.removeEventListener('click', onClick));
  }

  /** „Runde 3“ kurz über dem Bild einblenden. */
  banner(text) {
    const el = document.createElement('div');
    el.className = 'game__banner';
    el.setAttribute('aria-hidden', 'true');
    el.textContent = text;
    this.root.querySelector('.game')?.appendChild(el);
    el.addEventListener('animationend', () => el.remove(), { once: true });
    setTimeout(() => el.remove(), 2600);
  }

  // ───────────────────────── Runde läuft ─────────────────────────

  async buildRound(token) {
    const { game } = this.st;
    const round = currentRound(this.st);
    const total = totalRounds(game);
    const timed = game.settings?.time_limit_s > 0 || !!round.ends_at;

    if (!hasGoogleKey()) return this.showMapsProblem({ kind: 'no-key' });

    render(this.root, html`
      <div class="game game--play" data-state="loading">
        <div class="game__pano" id="pano" role="region" aria-label="Street-View-Bild"></div>
        <div class="game__loading" id="pano-loading" role="status"><div class="spinner spinner--lg"></div><span>Ort wird geladen …</span></div>
        ${hudMarkup({ roundNo: round.round_no, total, score: this.myTotal(), current: round.round_no, doneUpTo: round.round_no - 1, pts: pointsByRound(this.st, this.me), timer: timed })}
        ${stripMarkup(this.st, round, this.me)}
        <div class="game__tools">
          <button class="game__tool" type="button" id="btn-compass" aria-label="Nach Norden ausrichten" title="Nach Norden ausrichten">
            <span class="game__needle" id="needle">${icon('compass-dial')}</span>
          </button>
          <button class="game__tool" type="button" id="btn-start" aria-label="Zurück zum Start" title="Zurück zum Start">${icon('return')}</button>
        </div>
        <aside class="guess-map" id="guess" data-open="false" data-big="false" aria-label="Rate-Karte">
          <div class="guess-map__panel">
            <div class="guess-map__map" id="gmap"></div>
            <button class="game__tool game__tool--sm guess-map__size" type="button" id="gm-size" aria-label="Karte vergrößern" title="Karte vergrößern">${icon('expand', { cls: 'icon--sm' })}</button>
            <p class="guess-map__hint" id="gm-hint">Setze deinen Pin</p>
          </div>
          <div class="guess-map__bar">
            <button class="btn btn--secondary guess-map__toggle" type="button" id="gm-toggle" aria-expanded="false" aria-controls="gmap">${icon('map')} <span>Karte</span></button>
            <button class="btn btn--success guess-map__submit" type="button" id="gm-submit" disabled>${icon('pin')} <span id="gm-submit-text">Pin setzen</span></button>
          </div>
        </aside>
      </div>`);
    this.bindExit();
    this.bindForce();
    this.banner(total ? `Runde ${round.round_no} von ${total}` : `Runde ${round.round_no}`);
    this.startTimer();
    this.updateStrip();

    let maps;
    try {
      maps = await loadMaps();
    } catch (err) {
      if (token === this.token) this.showMapsProblem(err);
      return;
    }
    if (token !== this.token || this.dead) return;

    const stage = $('.game--play', this.root);
    this.pano = createPanorama($('#pano', this.root), round, game.settings ?? {}, maps);
    this.guessMap = createGuessMap($('#gmap', this.root), maps);
    this.parts.push(() => { this.pano?.destroy(); this.guessMap?.destroy(); });
    stage.dataset.state = 'ready';
    $('#pano-loading', this.root)?.remove();

    // Werkzeuge: Kompass dreht sich mit, „Zurück zum Start“ nur, wenn man sich bewegen darf
    const needle = $('#needle', this.root);
    const compass = $('#btn-compass', this.root);
    const back = $('#btn-start', this.root);
    this.parts.push(this.pano.onPov((pov) => needle.style.setProperty('--heading', `${-pov.heading}deg`)));
    compass.disabled = !this.pano.canRotate;
    compass.addEventListener('click', () => this.pano.north());
    back.hidden = !(this.pano.canMove || this.pano.canRotate);
    back.addEventListener('click', () => this.pano.backToStart());

    this.bindGuessUi();
    this.updateRound();
  }

  /** Rate-Karte: Größe, Bottom-Sheet auf dem Handy, Pin → Knopf, Abschicken. */
  bindGuessUi() {
    const box = $('#guess', this.root);
    const size = $('#gm-size', this.root);
    const toggle = $('#gm-toggle', this.root);
    const submit = $('#gm-submit', this.root);
    const hint = $('#gm-hint', this.root);

    const setBig = (big) => {
      box.dataset.big = String(big);
      size.setAttribute('aria-label', big ? 'Karte verkleinern' : 'Karte vergrößern');
      size.title = size.getAttribute('aria-label');
      size.innerHTML = String(icon(big ? 'shrink' : 'expand', { cls: 'icon--sm' }));
    };
    const setOpen = (open) => {
      box.dataset.open = String(open);
      toggle.setAttribute('aria-expanded', String(open));
      toggle.querySelector('span').textContent = open ? 'Zuklappen' : 'Karte';
    };
    size.addEventListener('click', () => setBig(box.dataset.big !== 'true'));
    toggle.addEventListener('click', () => setOpen(box.dataset.open !== 'true'));

    this.parts.push(this.guessMap.onPin((pin) => {
      this.refreshSubmit();
      hint.hidden = !!pin || this.submitted;
    }));
    submit.addEventListener('click', () => this.submitGuess());
  }

  refreshSubmit() {
    const submit = $('#gm-submit', this.root);
    const text = $('#gm-submit-text', this.root);
    if (!submit || !this.guessMap) return;
    const round = currentRound(this.st);
    const mine = round && guessOf(this.st, round.id, this.me);
    const over = this.timedOut;
    if (mine || this.submitted) {
      const players = this.st.players.length;
      const done = this.st.players.filter((p) => p.guessed_round >= round.round_no).length;
      submit.disabled = true;
      submit.classList.remove('is-loading');
      submit.classList.add('is-waiting');
      text.textContent = players > 1 ? `Warten … ${done} von ${players} haben getippt` : 'Tipp abgegeben …';
      return;
    }
    submit.classList.remove('is-waiting');
    if (over) { submit.disabled = true; text.textContent = 'Zeit abgelaufen'; return; }
    const has = !!this.guessMap.pin;
    submit.disabled = !has || this.submitting;
    text.textContent = has ? 'Raten' : 'Pin setzen';
    submit.querySelector('svg use')?.setAttribute('href', `img/icons.svg#i-${has ? 'check' : 'pin'}`);
  }

  async submitGuess() {
    const round = currentRound(this.st);
    const pin = this.guessMap?.pin;
    if (!round || !pin || this.submitting || this.submitted) return;
    this.submitting = true;
    const submit = $('#gm-submit', this.root);
    submit.classList.add('is-loading');
    try {
      await rpc('submit_guess', { p_round_id: round.id, p_lat: pin.lat, p_lng: pin.lng });
      this.submitted = true;
      this.guessMap.lock();
      $('#guess', this.root).dataset.open = 'false';
      this.updateStrip();
    } catch (err) {
      toast.error(err.message, { title: 'Tipp nicht möglich' });
      submit.classList.remove('is-loading');
      this.submitting = false;
      this.reload(); // z. B. „Die Runde ist schon vorbei.“ → Ergebnis zeigen
      return;
    }
    this.submitting = false;
    this.refreshSubmit();
    await this.reload();
  }

  /** Stand der laufenden Runde in die Anzeige übernehmen (neue Daten, kein Neuaufbau). */
  updateRound() {
    const round = currentRound(this.st);
    if (!round) return;
    const mine = guessOf(this.st, round.id, this.me);
    const played = this.st.players.find((p) => p.user_id === this.me);
    if ((mine || played?.guessed_round >= round.round_no) && !this.submitted) {
      this.submitted = true; // z. B. Seite neu geladen, nachdem schon getippt wurde
      this.guessMap?.lock();
    }
    this.updateStrip();
    if (!this.guessMap) return;
    const score = $('#hud-score', this.root);
    if (score) score.textContent = fmtNum(this.myTotal());
    this.tickTimer();
    this.refreshSubmit();
  }

  /** Spielerleiste (Haken je Spieler) und – für den Host – „Runde beenden“, wenn andere trödeln. */
  updateStrip() {
    const round = currentRound(this.st);
    if (!round || round.finished_at) return;
    const iGuessed = !!this.submitted || this.timedOut || !!guessOf(this.st, round.id, this.me);
    const res = updateStrip(this.root, this.st, round, this.me, { iGuessed });
    const force = $('#btn-force', this.root);
    if (force && res) force.hidden = !(this.st.game.host_id === this.me && iGuessed && res.done < res.total);
  }

  bindForce() {
    const btn = $('#btn-force', this.root);
    if (!btn) return;
    const onClick = async () => {
      const round = currentRound(this.st);
      if (!round || round.finished_at) return;
      const ok = await confirmDialog({
        title: 'Runde jetzt beenden?',
        message: 'Wer noch nicht geraten hat, bekommt für diese Runde 0 Punkte.',
        confirmLabel: 'Runde beenden', cancelLabel: 'Weiter warten', danger: true,
      });
      if (!ok) return;
      btn.classList.add('is-loading');
      try {
        await rpc('finish_round', { p_round_id: round.id, p_force: true });
        await this.reload();
      } catch (err) {
        toast.error(err.message, { title: 'Runde nicht beendet' });
      } finally {
        btn.classList.remove('is-loading');
      }
    };
    btn.addEventListener('click', onClick);
    this.parts.push(() => btn.removeEventListener('click', onClick));
  }

  // ───────────────────────── Timer ─────────────────────────

  startTimer() {
    this.submitted = false;
    this.submitting = false;
    this.timedOut = false;
    this.tick = setInterval(() => this.tickTimer(), 250);
    this.tickTimer();
  }

  tickTimer() {
    if (!this.key.startsWith('round')) return;
    const round = currentRound(this.st);
    if (!round || round.finished_at) return;
    const ms = msUntil(round.ends_at);
    const el = $('#timer', this.root);
    if (el && ms != null) {
      $('#timer-text', this.root).textContent = fmtClock(ms);
      el.classList.toggle('is-urgent', ms <= 10000 && ms > 0);
    }
    if (ms != null && ms <= 0 && this.timeUpFor !== round.id) {
      this.timeUpFor = round.id;
      this.timeUp(round);
    }
  }

  /** Zeit um: Pin sperren, Server bitten, die Runde aufzulösen (jeder Mitspieler darf das). */
  async timeUp(round) {
    this.timedOut = true;
    this.updateStrip();
    const mine = guessOf(this.st, round.id, this.me);
    if (!mine && !this.submitted) {
      if (AUTO_SUBMIT_PIN_ON_TIMEOUT && this.guessMap?.pin) {
        const pin = this.guessMap.pin;
        try { await rpc('submit_guess', { p_round_id: round.id, p_lat: pin.lat, p_lng: pin.lng }); this.submitted = true; } catch { /* Zeit zu knapp */ }
      } else {
        toast.warning('Die Zeit ist abgelaufen – für diese Runde gibt es 0 Punkte.', { title: 'Zu spät' });
      }
    }
    this.guessMap?.lock();
    const box = $('#guess', this.root);
    if (box) box.dataset.open = 'false';
    this.refreshSubmit();

    for (let i = 0; i < 15 && !this.dead && this.key === `round:${round.id}`; i++) {
      try {
        const done = await rpc('finish_round', { p_round_id: round.id, p_force: false });
        if (done) break;
      } catch (err) {
        console.warn('finish_round', err);
      }
      await sleep(800);
    }
    await this.reload();
  }

  // ───────────────────────── Ergebnis ─────────────────────────

  async buildResult(token) {
    const { game } = this.st;
    const round = currentRound(this.st);
    const total = totalRounds(game);
    const mine = guessOf(this.st, round.id, this.me);
    const hadGuess = !!mine && mine.lat != null && !mine.timed_out;
    const finished = game.status === 'finished';
    const myTotal = this.myTotal();
    const roundScore = mine?.score ?? 0;
    const others = this.st.players
      .filter((p) => p.user_id !== this.me)
      .map((p) => ({ p, g: guessOf(this.st, round.id, p.user_id) }));
    const rows = this.standings(round);

    const headline = !hadGuess
      ? html`<span class="muted">Kein Tipp abgegeben</span>`
      : mine.score >= MAX_POINTS_PER_ROUND
        ? html`<span class="accent">Volltreffer!</span>`
        : html`Du lagst <strong class="accent">${fmtDistance(mine.distance_m)}</strong> daneben`;

    render(this.root, html`
      <div class="game game--result" data-state="loading">
        <div class="game__map" id="rmap"></div>
        ${hudMarkup({ roundNo: round.round_no, total, score: myTotal - roundScore, current: round.round_no, doneUpTo: round.round_no, pts: pointsByRound(this.st, this.me) })}
        <section class="result" id="result" aria-labelledby="result-title">
          <div class="result__head">
            <span class="eyebrow">${total ? `Runde ${round.round_no} von ${total}` : `Runde ${round.round_no}`}</span>
            <h1 class="result__title" id="result-title">${headline}</h1>
          </div>
          <div class="score-bar" id="score-bar" data-points="${roundScore}">
            <div class="score-bar__head"><span class="score-bar__points" aria-live="off">0</span><span class="score-bar__max">/ ${fmtNum(MAX_POINTS_PER_ROUND)} Punkte</span></div>
            <div class="score-bar__track"><div class="score-bar__fill"></div></div>
            <div class="score-bar__meta"><span>${hadGuess ? 'Diese Runde' : 'Keine Punkte'}</span><span>Gesamt <strong class="num" id="result-total">${fmtNum(myTotal - roundScore)}</strong></span></div>
          </div>
          ${rows.length ? html`
            <div class="stack stack--sm" style="--gap:6px">
              <div class="result__list-head"><span>Rangliste nach Runde ${round.round_no}</span><span>Gesamt</span></div>
              <ol class="result__list" aria-label="Rangliste und alle Tipps dieser Runde">
                ${rows.map(({ p, g, rank, move, before, total: tot }) => html`
                  <li class="result__row ${p.user_id === this.me ? 'is-me' : ''}">
                    <span class="result__rank num">${rank}${move ? html`<em class="result__move ${move > 0 ? 'is-up' : 'is-down'}" aria-label="${move > 0 ? `${move} Plätze gutgemacht` : `${-move} Plätze verloren`}">${move > 0 ? '▲' : '▼'}${Math.abs(move)}</em>` : ''}</span>
                    ${avatar({ name: p.name, url: p.avatar, size: 'sm' })}
                    <span class="result__name">${p.name}</span>
                    <span class="result__dist num">${g && g.lat != null ? fmtDistance(g.distance_m) : 'kein Tipp'}</span>
                    <span class="result__pts num">+${fmtNum(g?.score ?? 0)}</span>
                    <span class="result__total num" data-from="${before}" data-to="${tot}">${fmtNum(before)}</span>
                  </li>`)}
              </ol>
            </div>` : ''}
          <div class="result__actions" id="result-actions"></div>
        </section>
      </div>`);
    this.bindExit();
    this.updateResult();

    // Nächsten Ort schon jetzt suchen, damit „Nächste Runde“ sofort losgeht
    if (!finished && this.canAdvance()) this.prefetchNext();

    if (!hasGoogleKey()) { this.scoreAnimation(roundScore, myTotal); return; }
    let maps;
    try {
      maps = await loadMaps();
    } catch (err) {
      if (token === this.token) { toast.error(err.message, { title: 'Karte nicht verfügbar' }); this.scoreAnimation(roundScore, myTotal); }
      return;
    }
    if (token !== this.token || this.dead) return;

    // Handy: Die Karte endet über der Ergebnis-Karte (so bleibt das Google-Logo sichtbar);
    // Desktop: Die Ergebnis-Karte schwebt über der Karte, der Ausschnitt lässt Platz.
    const panel = $('#result', this.root);
    const sheet = matchMedia('(max-width: 720px)').matches;
    if (sheet) $('.game--result', this.root).style.setProperty('--result-h', `${panel.offsetHeight}px`);
    const rm = createResultMap($('#rmap', this.root), maps, {
      target: { lat: round.lat, lng: round.lng },
      mine: hadGuess ? { lat: mine.lat, lng: mine.lng } : null,
      others: others.filter(({ g }) => g && g.lat != null).map(({ p, g }) => ({ lat: g.lat, lng: g.lng, name: p.name })),
      padBottom: sheet ? 0 : panel.offsetHeight,
    });
    this.resultMap = rm;
    this.parts.push(() => rm.destroy());
    $('.game--result', this.root).dataset.state = 'ready';
    await rm.done;
    if (token !== this.token || this.dead) return;
    this.scoreAnimation(roundScore, myTotal);
  }

  /** Rangliste nach dieser Runde (Party/Duell): Platz, Plätze gewonnen/verloren gegenüber vorher, Punkte vorher/nachher. */
  standings(round) {
    if (this.st.players.length < 2) return [];
    const byTotal = (key) => (a, b) => b[key] - a[key] || (a.p.joined_at < b.p.joined_at ? -1 : 1);
    const rows = this.st.players.map((p) => {
      const g = guessOf(this.st, round.id, p.user_id);
      return { p, g, total: p.total_score, before: p.total_score - (g?.score ?? 0) };
    });
    const prev = new Map([...rows].sort(byTotal('before')).map((r, i) => [r.p.user_id, i + 1]));
    return [...rows].sort(byTotal('total')).map((r, i) => ({
      ...r,
      rank: i + 1,
      // Die erste Runde hat kein „vorher“ – dort gibt es keine Pfeile
      move: round.round_no > 1 ? prev.get(r.p.user_id) - (i + 1) : 0,
    }));
  }

  async scoreAnimation(roundScore, myTotal) {
    const bar = $('#score-bar', this.root);
    if (!bar) return;
    await animateScore(bar, roundScore, MAX_POINTS_PER_ROUND);
    const total = $('#result-total', this.root);
    if (total) countUp(total, myTotal, { from: myTotal - roundScore, duration: 600 });
    const hud = $('#hud-score', this.root);
    if (hud) countUp(hud, myTotal, { from: myTotal - roundScore, duration: 600 });
    // Rangliste: alle Gesamtpunkte zählen von „vorher“ auf „nachher“
    $$('.result__total', this.root).forEach((el) => countUp(el, Number(el.dataset.to), { from: Number(el.dataset.from), duration: 900 }));
  }

  /** Darf diese Person die nächste Runde starten? Party/Solo: Host; Duell: jeder. */
  canAdvance() {
    const { game } = this.st;
    return game.mode === 'duel' ? true : game.host_id === this.me;
  }

  prefetchNext() {
    if (this.nextLoc) return;
    this.nextLoc = findLocation().catch((err) => { console.warn('Ortssuche', err); this.nextLoc = null; return null; });
  }

  /** Knöpfe unten im Ergebnis (je nach Rolle und Spielstand). */
  updateResult() {
    const box = $('#result-actions', this.root);
    if (!box) return;
    const { game } = this.st;
    const round = currentRound(this.st);
    const finished = game.status === 'finished';
    const advancer = this.canAdvance();
    let wait = 0;
    if (!finished && game.mode === 'duel') wait = Math.max(0, Date.parse(round.finished_at) + DUEL_NEXT_DELAY_MS - serverNow());

    let state = finished ? 'final' : advancer ? (wait > 0 ? 'duel-wait' : 'next') : `host:${game.host_id}`;
    if (box.dataset.state !== state) {
      box.dataset.state = state;
      if (state === 'final') {
        render(box, html`<button class="btn btn--lg" type="button" data-act="final">${icon('trophy')} Endabrechnung</button>`);
      } else if (state === 'next' || state === 'duel-wait') {
        render(box, html`<button class="btn btn--success btn--lg" type="button" data-act="next" ${raw(state === 'duel-wait' ? 'disabled' : '')}>${icon('play')} <span>Nächste Runde</span></button>`);
      } else {
        render(box, html`<p class="result__waiting"><span class="spinner spinner--sm"></span> ${game.mode === 'duel' ? 'Gleich geht es weiter …' : `${this.hostName} startet gleich die nächste Runde …`}</p>`);
      }
      // Wer (z. B. nach einem Host-Wechsel) jetzt weiterschalten darf, sucht den nächsten Ort schon vorab
      if (state === 'next' || state === 'duel-wait') this.prefetchNext();
      const act = box.querySelector('[data-act]');
      if (act?.dataset.act === 'final') act.addEventListener('click', () => { this.showFinal = true; this.render(); });
      if (act?.dataset.act === 'next') act.addEventListener('click', () => this.nextRound(act));
    }
    if (state === 'duel-wait') {
      // Im Duell erlaubt der Server den Wechsel erst 4 s nach der Auflösung
      clearTimeout(this.waitTimer);
      this.waitTimer = setTimeout(() => { if (!this.dead) this.updateResult(); }, wait + 50);
    }
  }

  async nextRound(btn) {
    if (this.advancing) return;
    this.advancing = true;
    btn.classList.add('is-loading');
    const round = currentRound(this.st);
    try {
      let loc = this.nextLoc ? await this.nextLoc : null;
      if (!loc) loc = await findLocation();
      await rpc('advance_round', {
        p_game_id: this.st.game.id, p_from_round: round.round_no,
        p_lat: loc.lat, p_lng: loc.lng, p_pano: loc.pano,
      });
      this.nextLoc = null;
      await this.reload();
    } catch (err) {
      toast.error(err.message, { title: 'Nächste Runde nicht möglich' });
      btn.classList.remove('is-loading');
      this.nextLoc = null;
    } finally {
      this.advancing = false;
    }
  }

  // ───────────────────────── Endabrechnung ─────────────────────────

  buildFinal() {
    render(this.root, finalMarkup(this.st, this.me));
    animateFinal(this.root);
  }
}
