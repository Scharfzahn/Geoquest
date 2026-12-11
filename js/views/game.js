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
import { loaderHtml, messageCard } from '../ui/status.js';
import { avatar } from '../ui/avatar.js';
import { toast } from '../ui/toast.js';
import { confirmDialog } from '../ui/dialog.js';
import { animateScore, countUp, prefersReducedMotion } from '../ui/motion.js';
import { play, soundToggleMarkup } from '../ui/sound.js';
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
import { duelHudMarkup, updateDuelHud, popMultiplier, duelResultMarkup, playHit, playScores, roundScores, hpBefore, duelSides, duelFinalMarkup, animateDuelFinal, surrenderedSide } from '../game/duel.js';
import { hasTeams, isActive } from '../teams.js';
import { teamResultMarkup } from '../game/teams-ui.js';
import { copyText } from '../ui/clipboard.js';
import { inviteLink } from './lobby.js';

export const title = 'Spiel';
export const chrome = 'game';

/**
 * Läuft die Zeit ab, während ein Pin gesetzt, aber noch nicht mit „Raten“ bestätigt ist: Dieser Pin wird automatisch
 * abgegeben (wie bei GeoGuessr). Bis dahin darf man den Pin noch verschieben. Der Server nimmt Tipps bis 3 s nach Ablauf
 * an und löst die Runde erst 2 s nach Ablauf auf. Ohne Pin gibt es 0 Punkte.
 */
const AUTO_SUBMIT_PIN_ON_TIMEOUT = true;
/** Ab so vielen Millisekunden Restzeit (ohne eigenen Tipp) wird der Rand rot und es tickt (jede Sekunde, wie im Duell-Countdown). */
const DANGER_MS = 15000;

const DUEL_NEXT_DELAY_MS = 4000; // advance_round im Duell: frühestens 4 s nach der Auflösung (prüft der Server)
/**
 * Im Duell geht es ohne Knopf weiter: Beide zählen bis „Auflösung + DUEL_AUTO_NEXT_MS“ (Serveruhr) herunter
 * („Nächste Runde in 3 …“) und rufen dann advance_round auf (idempotent, wer zuerst kommt, startet die Runde).
 * Etwas länger als die 4 s des Servers, damit Karte, Punkte und Treffer-Animation in Ruhe zu sehen sind.
 */
const DUEL_AUTO_NEXT_MS = Math.max(DUEL_NEXT_DELAY_MS, 8000);
const DUEL_AUTO_FINAL_MS = 3500; // nach dem K.o.-Treffer: so lange bleibt das Ergebnis stehen, dann Endbildschirm

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Layouts wie in css/game.css: Hochformat-Handy = Bottom-Sheets, niedriges Querformat = Seiten-Sheets
const SHEET_MQ = '(max-width: 720px)';
const SIDE_MQ = '(orientation: landscape) and (max-height: 520px)';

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
  get duel() { return this.st?.game.mode === 'duel'; }

  // ───────────────────────── Start / Ende ─────────────────────────

  async start() {
    this.showLoader();
    toast.clearInfo(); // Hinweise aus der Lobby würden HUD und Spielerleiste verdecken
    // Wer mit der Tastatur spielt, landet in jeder neuen Runde direkt auf der Rate-Karte
    const onKey = (e) => { if (e.key === 'Tab' || e.key === 'Enter' || e.key === ' ') this.keyboard = true; };
    const onPointer = () => { this.keyboard = false; };
    this.root.addEventListener('keydown', onKey);
    this.root.addEventListener('pointerdown', onPointer);
    this.offInput = () => { this.root.removeEventListener('keydown', onKey); this.root.removeEventListener('pointerdown', onPointer); };
    document.addEventListener('geoquest:maps-auth-failure', this.mapsAlert);
    if (mapsAuthFailed()) this.mapsAlert();
    try {
      const [st] = await Promise.all([fetchGame(this.code), syncClock()]);
      if (this.dead) return;
      if (!st) return this.showMissing();
      if (st.game.mode === 'bingo') { navigate(`/bingo/${this.code}`); return; }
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
    this.offInput?.();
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
    this.setGuessOpen = null;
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

    this.noticeDuelEnd();
    let key;
    // Ein Spiel, das mitten in der Runde endet (Duell: jemand gibt auf), geht direkt zum Endbildschirm
    if (game.status === 'finished' && (this.showFinal || !round.finished_at)) key = 'final';
    else if (round.finished_at) key = `result:${round.id}`;
    else key = `round:${round.id}`;

    if (key === this.key) return this.update();
    // Runde → Ergebnis derselben Runde: Street-View-Bild aufheben, damit es in die Karte überblenden kann
    const keptPano = key.startsWith('result:') && this.key === `round:${key.slice(7)}` ? this.takePano() : null;
    this.teardown();
    this.key = key;
    const token = ++this.token;
    if (key === 'final') this.buildFinal();
    else if (key.startsWith('result')) this.buildResult(token, keptPano);
    else this.buildRound(token);
  }

  /** Street View der Runde aus der Ansicht lösen (wird nicht zerstört), für das Überblenden ins Ergebnis. */
  takePano() {
    const el = $('#pano', this.root);
    const pano = this.pano;
    if (!el || !pano || prefersReducedMotion()) return null;
    this.pano = null; // Aufräumen der Runde lässt es dann in Ruhe
    el.remove();
    el.removeAttribute('id');
    el.setAttribute('aria-hidden', 'true');
    el.inert = true;
    return { el, pano };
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

  /** Duell: Hat der Gegner aufgegeben (oder man selbst in einem anderen Tab), kurz Bescheid geben. */
  noticeDuelEnd() {
    const { game } = this.st;
    const before = this.lastStatus;
    this.lastStatus = game.status;
    if (!this.duel || before !== 'playing' || game.status !== 'finished') return;
    const quit = surrenderedSide(this.st, this.me);
    if (quit === 'opp') {
      const { opp } = duelSides(this.st, this.me);
      toast.success(opp?.isTeam
        ? `${opp.name} hat aufgegeben – dein Team gewinnt das Duell!`
        : `${opp?.name ?? 'Dein Gegner'} hat aufgegeben – du gewinnst das Duell!`, { title: 'Sieg' });
    }
  }

  get hostName() { return this.st.players.find((p) => p.user_id === this.st.game.host_id)?.name ?? 'Der Host'; }

  update() {
    if (this.key.startsWith('round')) this.updateRound();
    else if (this.key.startsWith('result')) this.updateResult();
  }

  // ───────────────────────── Meldungen ─────────────────────────

  showLoader() {
    render(this.root, html`<div class="game game--message">${loaderHtml('Lade Spiel …')}</div>`);
  }

  showMessage({ icon: ic = 'info', title: t, text, retry = false, home = true, join = false }) {
    this.teardown();
    this.key = 'message';
    this.token++;
    const actions = join ? html`<button class="btn btn--success" type="button" data-act="join">${icon('group')} Raum beitreten</button>` : '';
    render(this.root, html`<div class="game game--message">${messageCard({ icon: ic, title: t, text, retry, home, actions })}</div>`);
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

  /** Habe ich (bzw. mein Team) das Party-Spiel gewonnen? Solo zählt nicht. */
  isMyWin() {
    const { game, players } = this.st;
    if (players.length < 2) return false;
    if (game.winner_team) return players.find((p) => p.user_id === this.me)?.team === game.winner_team;
    return game.winner_id === this.me;
  }

  bindExit() {
    const btn = $('#btn-exit', this.root);
    if (!btn) return;
    const onClick = async () => {
      const { game, players } = this.st;
      let duel = game.mode === 'duel' && game.status === 'playing';
      // Team-Duell: Sind noch andere aus meinem Team da, spielt das Team ohne mich weiter (kein Aufgeben)
      const meP = players.find((p) => p.user_id === this.me);
      const teamLeave = duel && hasTeams(game) && !meP?.left_at
        && players.some((p) => p.team === meP?.team && p.user_id !== this.me && isActive(p));
      const teamGiveUp = duel && hasTeams(game) && !teamLeave && !meP?.left_at;
      if (duel && meP?.left_at) duel = false; // schon gegangen: nur noch zuschauen
      if (teamLeave) duel = false;
      // Party: Verlässt der Host das Spiel, geht die Rolle an den nächsten Mitspieler (macht der Server)
      const handover = game.mode === 'party' && game.status === 'playing' && game.host_id === this.me && players.length > 1;
      const nextHost = handover ? players.find((p) => p.user_id !== this.me)?.name : '';
      const ok = await confirmDialog({
        title: duel ? (teamGiveUp ? 'Für dein Team aufgeben?' : 'Aufgeben?') : 'Spiel verlassen?',
        message: duel
          ? (teamGiveUp ? 'Du bist der Letzte in deinem Team. Wenn du gehst, gibt dein Team auf – das zählt als Niederlage.' : 'Wenn du aufgibst, zählt das als Niederlage.')
          : teamLeave
            ? 'Dein Team spielt ohne dich weiter. Du kannst danach nicht mehr mittippen.'
            : handover
            ? `Du bist der Host. Wenn du gehst, startet ${nextHost} die nächsten Runden. Dein Stand bleibt gespeichert, über die Adresse kommst du zurück.`
            : 'Dein bisheriger Stand bleibt gespeichert. Über die Adresse dieses Spiels kommst du zurück.',
        confirmLabel: duel ? 'Aufgeben' : 'Verlassen',
        cancelLabel: 'Weiterspielen',
        danger: duel,
      });
      if (!ok) return;
      if (duel || handover || teamLeave) {
        try { await rpc('leave_game', { p_game_id: this.st.game.id }); }
        catch (err) { toast.error(err.message); return; }
      }
      if (duel) {
        // Aufgegeben: Endbildschirm (Niederlage) mit Revanche und „Zur Startseite“
        this.showFinal = true;
        this.lastStatus = 'finished';
        await this.reload();
        return;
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
      <div class="game game--play ${this.duel ? 'game--duel' : ''}" data-state="loading">
        <div class="game__pano" id="pano" role="region" aria-label="Street-View-Bild"></div>
        <div class="game__danger" id="danger" aria-hidden="true"></div>
        <div class="game__loading" id="pano-loading" role="status"><div class="spinner spinner--lg"></div><span>Ort wird geladen …</span></div>
        ${hudMarkup({ roundNo: round.round_no, total, score: this.myTotal(), current: round.round_no, doneUpTo: round.round_no - 1, pts: pointsByRound(this.st, this.me), timer: timed })}
        ${this.duel ? duelHudMarkup(this.st, round, this.me) : stripMarkup(this.st, round, this.me)}
        <div class="game__tools">
          <button class="game__tool" type="button" id="btn-compass" aria-label="Nach Norden ausrichten" title="Nach Norden ausrichten">
            <span class="game__needle" id="needle">${icon('compass-dial')}</span>
          </button>
          <button class="game__tool" type="button" id="btn-start" aria-label="Zurück zum Start" title="Zurück zum Start">${icon('return')}</button>
          ${soundToggleMarkup('game__tool game__tool--sound')}
        </div>
        <aside class="guess-map" id="guess" data-open="false" data-big="false" aria-label="Rate-Karte">
          <div class="guess-map__panel">
            <div class="guess-map__map" id="gmap"></div>
            <div class="guess-map__cross" aria-hidden="true"></div>
            <button class="game__tool game__tool--sm guess-map__size" type="button" id="gm-size" aria-label="Karte vergrößern" title="Karte vergrößern">${icon('expand', { cls: 'icon--sm' })}</button>
            <p class="guess-map__hint" id="gm-hint" aria-hidden="true">Setze deinen Pin</p>
            <p class="sr-only" id="gm-live" aria-live="polite"></p>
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
    if (this.duel) popMultiplier(this.root);
    play('round');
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
    if (this.keyboard && !this.submitted) $('#gmap', this.root)?.focus({ preventScroll: true });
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
    this.setGuessOpen = setOpen;
    size.addEventListener('click', () => setBig(box.dataset.big !== 'true'));
    toggle.addEventListener('click', () => setOpen(box.dataset.open !== 'true'));
    // Escape klappt das Sheet (Handy) bzw. die große Karte (Desktop) wieder zu
    box.addEventListener('keydown', (e) => {
      if (e.key !== 'Escape') return;
      if (box.dataset.open === 'true' && getComputedStyle(toggle).display !== 'none') { setOpen(false); toggle.focus(); }
      else if (box.dataset.big === 'true') setBig(false);
    });

    const live = $('#gm-live', this.root);
    this.parts.push(this.guessMap.onPin((pin) => {
      this.refreshSubmit();
      if (pin && !this.submitted && !this.timedOut) play('pin');
      hint.hidden = !!pin || this.submitted;
      if (pin && live) live.textContent = 'Pin gesetzt. Mit „Raten“ bestätigen oder den Pin verschieben.';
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
      const sides = this.duel ? duelSides(this.st, this.me) : null;
      text.textContent = this.duel
        ? (sides.me?.isTeam ? 'Warten auf die anderen …' : `Warten auf ${sides.opp?.name ?? 'Gegner'} …`)
        : players > 1 ? `Warten … ${done} von ${players} haben getippt` : 'Tipp abgegeben …';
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
      play('guess');
      this.danger(null);
      this.guessMap.lock();
      this.setGuessOpen?.(false);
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
    if ((mine || played?.guessed_round >= round.round_no || played?.left_at) && !this.submitted) {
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
    if (this.duel) { updateDuelHud(this.root, this.st, round, this.me, { iGuessed: !!this.submitted || !!guessOf(this.st, round.id, this.me) }); return; }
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
        message: 'Wer noch keinen Tipp abgegeben hat, bekommt für diese Runde 0 Punkte.',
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
    this.tick = setInterval(() => this.tickTimer(), 100); // 100 ms: Piepser sitzen sauber im Sekundentakt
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
    this.danger(ms, round);
    if (this.duel) this.updateStrip(); // Countdown nach dem ersten Tipp
    if (ms != null && ms <= 0 && this.timeUpFor !== round.id) {
      this.timeUpFor = round.id;
      this.timeUp(round);
    }
  }

  /**
   * Letzte Sekunden, ohne dass ich getippt habe (z. B. Gegner hat im Duell schon getippt): roter, pulsierender
   * Rand über dem Bild (wird mit der Zeit stärker) und Ticken je Sekunde. `ms = null` schaltet ab.
   */
  danger(ms, round) {
    const el = $('#danger', this.root);
    const mine = round && guessOf(this.st, round.id, this.me);
    const on = ms != null && ms > 0 && ms <= DANGER_MS && !mine && !this.submitted && !this.timedOut;
    if (el) {
      el.classList.toggle('is-on', on);
      if (on) el.style.setProperty('--danger', (1 - ms / DANGER_MS).toFixed(3));
    }
    // (Ein eigener Alarm-Ton beim Start des Duell-Countdowns entfällt: das Ticken genügt, wie im Vorbild.)
    const secs = on ? Math.ceil(ms / 1000) : null;
    if (secs != null && secs !== this.lastTick) {
      // Erster Schlag des Countdowns (nur wenn er wirklich bei vollen 15 s beginnt): Gong, danach Ticks
      if (this.lastTick == null && secs >= DANGER_MS / 1000 - 2) play('gong');
      else play(secs <= 3 ? 'tickHigh' : 'tick', secs);
    }
    this.lastTick = secs;
  }

  /** Zeit um: Pin sperren, Server bitten, die Runde aufzulösen (jeder Mitspieler darf das). */
  async timeUp(round) {
    this.timedOut = true;
    this.danger(null);
    this.updateStrip();
    const mine = guessOf(this.st, round.id, this.me);
    if (!mine && !this.submitted) play('timeUp');
    if (!mine && !this.submitted) {
      if (AUTO_SUBMIT_PIN_ON_TIMEOUT && this.guessMap?.pin) {
        const pin = this.guessMap.pin;
        this.guessMap.lock(); // ab jetzt nicht mehr verschieben
        try {
          await rpc('submit_guess', { p_round_id: round.id, p_lat: pin.lat, p_lng: pin.lng });
          this.submitted = true;
          toast.info('Die Zeit ist abgelaufen – dein gesetzter Pin wurde abgegeben.', { title: 'Zeit um' });
        } catch {
          toast.warning('Die Zeit ist abgelaufen – dein Pin ist leider zu spät angekommen.', { title: 'Zu spät' });
        }
      } else {
        toast.warning('Die Zeit ist abgelaufen – für diese Runde gibt es 0 Punkte.', { title: 'Zu spät' });
      }
    }
    this.guessMap?.lock();
    this.setGuessOpen?.(false);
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

  async buildResult(token, keptPano = null) {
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
    const duel = this.duel;
    const rows = duel ? [] : this.standings(round);
    const duelPart = duel ? duelResultMarkup(this.st, round, this.me) : null;
    this.hitDone = false;
    this.nextSpan = 0;
    this.autoTried = false;

    const headline = duelPart?.title ? duelPart.title : !hadGuess
      ? html`<span class="muted">Kein Tipp abgegeben</span>`
      : mine.score >= MAX_POINTS_PER_ROUND
        ? html`<span class="accent">Volltreffer!</span>`
        : html`Du lagst <strong class="accent">${fmtDistance(mine.distance_m)}</strong> daneben`;

    render(this.root, html`
      <div class="game game--result ${duel ? 'game--duel' : ''}" data-state="loading">
        <div class="game__map" id="rmap"></div>
        ${hudMarkup({ roundNo: round.round_no, total, score: myTotal - roundScore, current: round.round_no, doneUpTo: round.round_no, pts: pointsByRound(this.st, this.me) })}
        ${duel ? duelHudMarkup(this.st, round, this.me, { countdown: false, scores: roundScores(this.st, round, this.me), hp: Object.fromEntries(this.st.players.map((p) => [p.user_id, hpBefore(this.st, p.user_id, round.round_no)])) }) : ''}
        <section class="result" id="result" aria-labelledby="result-title">
          <div class="result__head">
            <span class="eyebrow">${total ? `Runde ${round.round_no} von ${total}` : `Runde ${round.round_no}`}</span>
            <h1 class="result__title" id="result-title" tabindex="-1">${headline}</h1>
          </div>
          <div class="score-bar" id="score-bar" data-points="${roundScore}">
            <div class="score-bar__head"><span class="score-bar__points" aria-live="off">0</span><span class="score-bar__max">/ ${fmtNum(MAX_POINTS_PER_ROUND)} Punkte</span></div>
            <div class="score-bar__track"><div class="score-bar__fill"></div></div>
            <div class="score-bar__meta"><span>${!hadGuess ? 'Keine Punkte' : duel ? `Du lagst ${fmtDistance(mine.distance_m)} daneben` : 'Diese Runde'}</span><span>Gesamt <strong class="num" id="result-total">${fmtNum(myTotal - roundScore)}</strong></span></div>
          </div>
          ${duelPart ? duelPart.body : ''}
          ${!duel && hasTeams(game) ? teamResultMarkup(this.st, round, this.me) : ''}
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
    // Street-View-Bild der Runde liegt unter der (noch unsichtbaren) Karte und wird gleich überblendet
    const stage = $('.game--result', this.root);
    stage.dataset.fade = 'wait';
    let dropPano = () => {};
    if (keptPano) {
      stage.prepend(keptPano.el);
      keptPano.el.classList.add('game__pano--out');
      dropPano = () => { keptPano.pano.destroy(); keptPano.el.remove(); dropPano = () => {}; };
      this.parts.push(() => dropPano());
    }
    const fadeIn = async () => {
      if (token !== this.token || this.dead) return;
      stage.dataset.fade = 'in';
      await sleep(prefersReducedMotion() ? 0 : 900);
      dropPano();
    };
    this.bindExit();
    this.updateResult();
    // Der Knopf „Raten“ ist weg – Fokus auf die Überschrift, damit Screenreader das Ergebnis vorlesen
    $('#result-title', this.root)?.focus({ preventScroll: true });

    // Nächsten Ort schon jetzt suchen, damit „Nächste Runde“ sofort losgeht
    if (!finished && this.canAdvance()) this.prefetchNext();

    // Punkte zählen im Vorbild schon während der Kamerafahrt hoch – nur einmal starten
    let revealed = false;
    const reveal = () => { if (revealed) return; revealed = true; this.revealScores(token, roundScore, myTotal); };
    if (!hasGoogleKey()) { fadeIn(); reveal(); return; }
    let maps;
    try {
      maps = await loadMaps();
    } catch (err) {
      if (token === this.token) { toast.error(err.message, { title: 'Karte nicht verfügbar' }); fadeIn(); reveal(); }
      return;
    }
    if (token !== this.token || this.dead) return;

    // Handy: Die Karte endet über der Ergebnis-Karte (so bleibt das Google-Logo sichtbar);
    // Desktop: Die Ergebnis-Karte schwebt über der Karte, der Ausschnitt lässt Platz.
    // Querformat: Die Ergebnis-Karte steht links, die Karte daneben.
    const panel = $('#result', this.root);
    const side = matchMedia(SIDE_MQ).matches;
    const sheet = !side && matchMedia(SHEET_MQ).matches;
    if (sheet) $('.game--result', this.root).style.setProperty('--result-h', `${panel.offsetHeight}px`);
    const rm = createResultMap($('#rmap', this.root), maps, {
      target: { lat: round.lat, lng: round.lng },
      mine: hadGuess ? { lat: mine.lat, lng: mine.lng } : null,
      others: others.filter(({ g }) => g && g.lat != null).map(({ p, g }) => ({ lat: g.lat, lng: g.lng, name: p.name })),
      padBottom: sheet || side ? 0 : panel.offsetHeight,
      // Duell: Pins nicht unter den HP-Kopf legen
      padTop: duel ? Math.round(($('#duel', this.root)?.getBoundingClientRect().bottom ?? 72) + 24) : 96,
      beforePlay: fadeIn,
      onTravel: () => { if (token === this.token && !this.dead) reveal(); },
    });
    this.resultMap = rm;
    this.parts.push(() => rm.destroy());
    stage.dataset.state = 'ready';
    // Während der Fahrt keine Unschärfe-Filter über der Karte (kostet auf Handys sichtbar Bilder pro Sekunde)
    stage.classList.add('is-flying');
    await rm.done;
    stage.classList.remove('is-flying');
    if (token !== this.token || this.dead) return;
    play('reveal');
    reveal();
  }

  /** Punkte hochzählen; im Duell danach der Treffer (HP-Balken, Schadenszahl, Wackeln). */
  async revealScores(token, roundScore, myTotal) {
    await Promise.all([this.scoreAnimation(roundScore, myTotal), this.duel ? playScores(this.root) : null]);
    if (!this.duel || token !== this.token || this.dead) return;
    await playHit(this.root, this.st, currentRound(this.st), this.me);
    if (token !== this.token || this.dead) return;
    this.hitDone = true;
    this.hitAt = Date.now();
    this.updateResult();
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
    play('score', roundScore / MAX_POINTS_PER_ROUND);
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
    if (this.duel) return this.updateDuelResult(box);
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

  /**
   * Duell: kein Knopf. Nach der Treffer-Animation läuft „Nächste Runde in 3 …“ (Serveruhr, bei beiden gleich);
   * bei 0 rufen beide advance_round auf. Ist das Duell vorbei, geht es nach dem K.o. von selbst zum Endbildschirm.
   */
  updateDuelResult(box) {
    const { game } = this.st;
    const round = currentRound(this.st);
    const finished = game.status === 'finished';
    const target = Date.parse(round.finished_at) + DUEL_AUTO_NEXT_MS;
    // Seite erst nach Ablauf geöffnet oder Animation hängt: trotzdem weiter
    const ready = this.hitDone || serverNow() > target + 3000;
    const state = finished ? (ready ? 'end' : 'end-wait') : ready ? 'next' : 'wait';
    if (box.dataset.state !== state) {
      box.dataset.state = state;
      if (finished) {
        render(box, html`
          <div class="duel-next">
            <p class="duel-next__text" role="status">${ready ? html`Gleich kommt die Abrechnung …` : html`<span class="spinner spinner--sm"></span> Das Duell ist entschieden …`}</p>
            <button class="btn btn--lg" type="button" data-act="final">${icon('trophy')} Zum Endbildschirm</button>
          </div>`);
        box.querySelector('[data-act="final"]').addEventListener('click', () => { this.showFinal = true; this.render(); });
        if (ready) {
          clearTimeout(this.waitTimer);
          this.waitTimer = setTimeout(() => { if (!this.dead && this.key.startsWith('result')) { this.showFinal = true; this.render(); } }, DUEL_AUTO_FINAL_MS);
        }
      } else if (state === 'next') {
        render(box, html`
          <div class="duel-next">
            <p class="duel-next__text" role="status" aria-live="off">Nächste Runde in <strong class="duel-next__sec num" id="next-sec">…</strong></p>
            <div class="progress progress--countdown" aria-hidden="true"><div class="progress__fill" id="next-fill"></div></div>
          </div>`);
        this.prefetchNext();
        clearInterval(this.tick);
        this.tick = setInterval(() => this.tickDuelNext(target), 200);
        this.tickDuelNext(target);
      } else {
        render(box, html`<p class="result__waiting"><span class="spinner spinner--sm"></span> Gleich geht es weiter …</p>`);
        this.prefetchNext();
      }
    }
  }

  tickDuelNext(target) {
    if (!this.key.startsWith('result') || this.dead) return;
    const left = target - serverNow();
    const sec = $('#next-sec', this.root);
    const fill = $('#next-fill', this.root);
    const shown = Math.max(1, Math.ceil(left / 1000));
    if (sec && sec.textContent !== `${shown} …`) sec.textContent = `${shown} …`;
    if (fill) {
      // Leiste über die letzte Strecke ab dem Ende der Animation (höchstens die volle Wartezeit)
      if (!this.nextSpan) this.nextSpan = Math.max(1500, Math.min(DUEL_AUTO_NEXT_MS, left));
      fill.style.animation = 'none';
      fill.style.transform = `scaleX(${Math.max(0, Math.min(1, left / this.nextSpan)).toFixed(4)})`;
    }
    if (left <= 0 && !this.advancing && !this.autoTried) {
      this.autoTried = true;
      this.autoAdvance();
    }
  }

  /** advance_round mit ein paar Wiederholungen (Server: „Einen Moment noch …“, Ortssuche kann scheitern). */
  async autoAdvance() {
    const key = this.key;
    for (let i = 0; i < 5 && !this.dead && this.key === key; i++) {
      if (this.st.game.status !== 'playing') return; // z. B. ein Team hat inzwischen aufgegeben
      const ok = await this.nextRound(null, { quiet: i < 4 });
      if (ok || this.key !== key) return;
      await sleep(1500);
    }
    // Klappt es gar nicht (z. B. kein Ort gefunden), bleibt ein Knopf zum Weitermachen
    const box = $('#result-actions', this.root);
    if (!box || this.dead || this.key !== key) return;
    clearInterval(this.tick);
    box.dataset.state = 'manual';
    render(box, html`<button class="btn btn--success btn--lg" type="button" data-act="next">${icon('play')} <span>Nächste Runde</span></button>`);
    const btn = box.querySelector('[data-act="next"]');
    btn.addEventListener('click', () => this.nextRound(btn));
  }

  async nextRound(btn, { quiet = false } = {}) {
    if (this.advancing) return false;
    this.advancing = true;
    btn?.classList.add('is-loading');
    const round = currentRound(this.st);
    try {
      let loc = this.nextLoc ? await this.nextLoc : null;
      if (!loc) loc = await findLocation();
      await rpc('advance_round', {
        p_game_id: this.st.game.id, p_from_round: round.round_no,
        p_lat: loc.lat, p_lng: loc.lng, p_pano: loc.pano,
      });
      this.nextLoc = null;
      this.advancing = false;
      await this.reload();
      return true;
    } catch (err) {
      if (!quiet) toast.error(err.message, { title: 'Nächste Runde nicht möglich' });
      else console.warn('advance_round', err);
      btn?.classList.remove('is-loading');
      this.nextLoc = null;
      this.advancing = false;
      return false;
    }
  }

  // ───────────────────────── Endabrechnung ─────────────────────────

  buildFinal() {
    if (this.duel) {
      render(this.root, duelFinalMarkup(this.st, this.me));
      animateDuelFinal(this.root, this.st, this.me);
      play($('.game--duel-final', this.root)?.classList.contains('is-won') ? 'win' : 'lose');
      this.focusHeading();
      const btn = $('#btn-rematch', this.root);
      if (btn) btn.addEventListener('click', () => this.rematch(btn));
      return;
    }
    render(this.root, finalMarkup(this.st, this.me));
    animateFinal(this.root);
    play(this.isMyWin() ? 'win' : 'finish');
    this.focusHeading();
  }

  focusHeading() {
    const h = $('.final h1', this.root);
    if (!h) return;
    h.tabIndex = -1;
    h.focus({ preventScroll: true });
  }

  /** Revanche: neuer Duell-Raum mit denselben Einstellungen, Einladungslink in die Zwischenablage, ab in die Lobby. */
  async rematch(btn) {
    if (btn.classList.contains('is-loading')) return;
    btn.classList.add('is-loading');
    const s = this.st.game.settings ?? {};
    const settings = { time_limit_s: s.time_limit_s ?? 180, moving: s.moving !== false, zooming: s.zooming !== false, rotating: s.rotating !== false, start_hp: s.start_hp ?? 6000, teams: hasTeams(this.st.game) ? 2 : 0 };
    try {
      const game = await rpc('create_game', { p_mode: 'duel', p_settings: settings });
      const { opp } = duelSides(this.st, this.me);
      const copied = await copyText(inviteLink(game.code));
      const who = opp?.isTeam ? 'allen Mitspielern' : opp?.name ?? 'deinem Gegner';
      toast.success(copied
        ? `Einladungslink kopiert – schick ihn ${who}.`
        : `Raum ${game.code} ist bereit – lade ${opp?.isTeam ? 'die anderen' : opp?.name ?? 'deinen Gegner'} mit dem Link aus der Lobby ein.`, { title: 'Revanche' });
      navigate(`/lobby/${game.code}`);
    } catch (err) {
      btn.classList.remove('is-loading');
      toast.error(err.message, { title: 'Revanche nicht möglich' });
    }
  }
}
