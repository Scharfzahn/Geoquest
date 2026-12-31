// Copyright (C) 2026 CraftCode Studios
// SPDX-License-Identifier: AGPL-3.0-or-later
// Geoquest – Präsentation (#/praesentation/CODE): Bildschirm für Fernseher/Beamer/Stream, den alle sehen dürfen.
// #/praesentation (ohne Code) fragt nach dem Raum-Code.
//
// Nur Anzeige, keine Aktionen am Spiel. Läuft auf jedem Gerät OHNE Anmeldung, der Raum-Code genügt: Alle Daten kommen
// aus rpc('stage_state'). REGEL: Solange eine Runde läuft, darf hier nichts stehen, was hilft (kein Street View, kein Ort,
// kein Tipp) – der Server liefert Ort und Tipps erst nach `finished_at`.
// Ohne Anmeldung gibt es keine Realtime-Ereignisse (RLS), deshalb wird regelmäßig nachgefragt.

import { html, render, $, fmtNum } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { avatar } from '../ui/avatar.js';
import { loaderHtml, messageCard } from '../ui/status.js';
import { rpc } from '../api.js';
import { navigate } from '../router.js';
import { loadMaps, fmtDistance } from '../maps.js';
import { syncClock, msUntil } from '../clock.js';
import { currentRound, guessOf, totalRounds } from '../game-state.js';
import { fmtClock } from '../game/hud.js';
import { createResultMap } from '../game/result-map.js';
import { hasGuessed } from '../game/players-strip.js';
import { duelSides, startHp } from '../game/duel.js';
import { hasTeams, teamStandings, teamStyle, isActive } from '../teams.js';
import { MODE_NAME } from '../settings-form.js';

export const title = 'Präsentation';
export const chrome = 'game';

/** So lange bleibt die Auflösung der letzten Runde stehen, bevor der Endstand kommt. */
const LAST_RESULT_MS = 12000;
const POLL_MS = 1500;

const bingoPoints = (p) => (p.bingo_found ?? 0) + 2 * (p.bingo_lines ?? 0);

/** Welche Ansicht gehört zum Spielstand? { kind: 'lobby'|'play'|'result'|'bingo'|'voting'|'final', round } */
function phaseOf(st) {
  const { game } = st;
  if (game.status === 'lobby') return { kind: 'lobby' };
  if (game.status === 'voting') return { kind: 'voting' };
  if (game.mode === 'bingo') return { kind: game.status === 'finished' ? 'final' : 'bingo' };
  const round = currentRound(st);
  if (game.status === 'finished') {
    const age = round?.finished_at ? -msUntil(round.finished_at) : Infinity;
    return age < LAST_RESULT_MS ? { kind: 'result', round } : { kind: 'final' };
  }
  if (!round) return { kind: 'lobby' };
  return { kind: round.finished_at ? 'result' : 'play', round };
}

/** Rangliste als Zeilen { name, value, members, team, winner, hp? } – je Modus Punkte, Lebenspunkte oder Bingo-Punkte. */
function standings(st) {
  const { game, players } = st;
  if (game.mode === 'duel') {
    const { me, opp } = duelSides(st, players[0]?.user_id);
    return [me, opp].filter(Boolean).map((s) => ({
      name: s.name, team: s.team, members: s.members, value: s.lead.hp ?? startHp(st), hp: true,
      winner: game.status === 'finished' && (s.isTeam ? game.winner_team === s.team : game.winner_id === s.lead.user_id),
    }));
  }
  const rows = hasTeams(game)
    ? teamStandings(st).map((t) => ({ name: t.name, team: t.no, members: t.members, value: t.total }))
    : players.map((p) => ({ name: p.name, members: [p], value: game.mode === 'bingo' ? bingoPoints(p) : p.total_score }))
      .sort((a, b) => b.value - a.value);
  return rows.map((r) => ({ ...r, winner: game.status === 'finished' && r.value === rows[0].value }));
}

function standingsMarkup(st) {
  const rows = standings(st);
  const max = st.game.mode === 'duel' ? startHp(st) : Math.max(1, ...rows.map((r) => r.value));
  return html`
    <ol class="stage__ranks">
      ${rows.map((r) => html`
        <li class="stage__rank ${r.winner ? 'is-winner' : ''} ${r.hp ? 'is-hp' : ''}" style="${r.team ? teamStyle(r.team) : ''}">
          <span class="stage__place">${r.winner ? icon('crown') : r.hp ? icon('heart') : rows.findIndex((x) => x.value === r.value) + 1}</span>
          ${r.members.slice(0, 4).map((p) => avatar({ name: p.name, url: p.avatar, size: 'sm' }))}
          <span class="stage__name">${r.name}</span>
          <strong class="num">${fmtNum(r.value)}${r.hp ? ' HP' : ''}</strong>
          <span class="stage__bar"><i style="width:${Math.max(0, Math.min(100, (r.value / max) * 100))}%"></i></span>
        </li>`)}
    </ol>`;
}

/** Große Spielerkacheln; `done(p)` = Haken, `null` = ohne Haken (Lobby). */
function tiles(st, done, labels = []) {
  return html`
    <ul class="stage__tiles">
      ${st.players.map((p) => html`
        <li class="stage__tile ${done?.(p) ? 'is-done' : ''} ${isActive(p) ? '' : 'is-gone'}" style="${p.team ? teamStyle(p.team) : ''}">
          ${avatar({ name: p.name, url: p.avatar, size: 'lg' })}
          <span class="stage__name">${p.name}</span>
          <span class="stage__state">${!isActive(p) ? 'nicht mehr dabei' : done ? (done(p) ? html`${icon('check', { cls: 'icon--sm' })} ${labels[0]}` : labels[1]) : p.user_id === st.game.host_id ? 'Host' : 'ist dabei'}</span>
        </li>`)}
    </ul>`;
}

/** Tipps der aufgelösten Runde, bester zuerst. */
function guessesMarkup(st, round) {
  const rows = st.players.map((p) => ({ p, g: guessOf(st, round.id, p.user_id) }))
    .filter(({ p, g }) => g || isActive(p))
    .sort((a, b) => (b.g?.score ?? 0) - (a.g?.score ?? 0));
  return html`
    <ol class="stage__guesses">
      ${rows.map(({ p, g }) => html`
        <li style="${p.team ? teamStyle(p.team) : ''}">
          ${avatar({ name: p.name, url: p.avatar, size: 'sm' })}
          <span class="stage__name">${p.name}</span>
          <span class="muted">${g?.lat != null ? fmtDistance(g.distance_m) : 'kein Tipp'}</span>
          <strong class="num">+${fmtNum(g?.score ?? 0)}</strong>
        </li>`)}
    </ol>`;
}

class StageView {
  constructor(root, code) {
    this.root = root;
    this.code = code;
    this.dead = false;
    this.sig = '';
    render(root, html`<div class="stage">${loaderHtml('Lade Präsentation …')}</div>`);
    this.onClick = (e) => {
      if (e.target.closest('[data-act="retry"]')) this.load();
      if (e.target.closest('[data-act="full"]')) {
        if (document.fullscreenElement) document.exitFullscreen();
        else document.documentElement.requestFullscreen?.().catch(() => {});
      }
    };
    root.addEventListener('click', this.onClick);
    syncClock().then(() => this.load());
    this.poll = setInterval(() => { if (!this.busy) this.load(); }, POLL_MS);
    this.clock = setInterval(() => this.tick(), 200);
  }

  async load() {
    if (this.dead) return;
    this.busy = true;
    // Überholte Antworten verwerfen
    const my = this.req = (this.req ?? 0) + 1;
    try {
      const st = await rpc('stage_state', { p_code: this.code });
      if (this.dead || my !== this.req) return;
      if (!st) {
        // Der Endstand bleibt stehen, auch wenn der Server den alten Raum nicht mehr herausgibt
        if (this.st?.game.status === 'finished') return;
        this.message('Raum nicht gefunden', `Zum Code ${this.code} gibt es gerade kein Spiel.`,
          html`<a class="btn" href="#/praesentation">Anderen Code eingeben</a>`);
        return;
      }
      this.st = st;
      this.paint();
    } catch (err) {
      if (!this.dead && !this.st) this.message('Das hat nicht geklappt', err.message, '', true);
    } finally {
      if (my === this.req) this.busy = false;
    }
  }

  message(titleText, text, actions = '', retry = false) {
    // Beim regelmäßigen Nachfragen dieselbe Meldung nicht neu zeichnen (sonst verliert der Knopf den Fokus)
    const sig = `message:${titleText}:${text}`;
    if (sig === this.sig) return;
    this.dropMap();
    this.st = null;
    this.sig = sig;
    render(this.root, html`<div class="stage"><div class="stage__center">${messageCard({ icon: 'alert', title: titleText, text, actions, retry })}</div></div>`);
  }

  dropMap() { this.map?.destroy(); this.map = null; }

  paint() {
    const { st } = this;
    const ph = phaseOf(st);
    const key = `${ph.kind}:${ph.round?.id ?? ''}`;
    // Eine laufende Auflösung nicht neu aufbauen (Karte/Animation), sonst nur bei sichtbaren Änderungen
    const sig = ph.kind === 'result' ? key : key + JSON.stringify([st.game, st.players]);
    if (sig === this.sig) return;
    this.sig = sig;
    this.dropMap();
    const { game } = st;
    const total = totalRounds(game);
    const ends = ph.kind === 'play' ? ph.round.ends_at : ph.kind === 'bingo' ? game.ends_at : null;
    this.ends = ends;
    render(this.root, html`
      <div class="stage" data-kind="${ph.kind}">
        <header class="stage__head">
          <img src="img/logo.svg" alt="Geoquest" height="44">
          <span class="badge badge--purple">${MODE_NAME[game.mode] ?? game.mode}</span>
          ${ph.round ? html`<strong class="stage__round">Runde ${ph.round.round_no}${total ? ` / ${total}` : ''}</strong>` : ''}
          <span class="stage__gap"></span>
          ${ends ? html`<span class="timer stage__timer" role="timer">${icon('clock')}<span id="stage-time"></span></span>` : ''}
          <button class="btn btn--ghost btn--icon btn--round" type="button" data-act="full" aria-label="Vollbild">${icon('expand')}</button>
          <a class="btn btn--ghost btn--icon btn--round" href="#/praesentation" aria-label="Präsentation schließen">${icon('close')}</a>
        </header>
        <div class="stage__body">${this.body(ph)}</div>
      </div>`);
    this.tick();
    if (ph.kind === 'result') this.showMap(ph.round, key);
  }

  body(ph) {
    const { st } = this;
    const active = st.players.filter(isActive);
    if (ph.kind === 'lobby') {
      return html`
        <div class="stage__center">
          <p class="stage__lead">Mach mit auf <strong>${location.host + location.pathname.replace(/index\.html$/, '')}</strong></p>
          <p class="stage__code" aria-label="Raum-Code">${this.code}</p>
          ${tiles(st, null)}
        </div>`;
    }
    if (ph.kind === 'result') {
      return html`
        <div class="stage__split">
          <div class="stage__map" id="stage-map"></div>
          <aside class="stage__side" id="stage-side"><h1 class="h2">Auflösung …</h1></aside>
        </div>`;
    }
    if (ph.kind === 'final') {
      const wins = standings(st).filter((r) => r.winner);
      return html`
        <div class="stage__center">
          <h1 class="stage__title">${wins.length === 1 ? html`${wins[0].name} <span class="accent">gewinnt!</span>` : wins.length ? 'Gleichstand!' : 'Spiel beendet'}</h1>
          ${standingsMarkup(st)}
        </div>`;
    }
    const cfg = {
      play: { done: (p) => hasGuessed(p, ph.round), text: 'haben getippt', labels: ['hat getippt', 'überlegt noch'], title: 'Wo sind wir?' },
      bingo: { done: (p) => !!p.done_at, text: 'sind fertig', labels: ['ist fertig', 'sucht noch'], title: 'Wer findet alles?' },
      voting: { done: (p) => !!p.votes_done_at, text: 'haben abgestimmt', labels: ['hat abgestimmt', 'stimmt noch ab'], title: 'Zählt das Bild?' },
    }[ph.kind];
    const terms = ph.kind === 'bingo' ? st.game.settings?.terms ?? [] : [];
    return html`
      <div class="stage__split">
        <div class="stage__center">
          <h1 class="stage__title">${cfg.title}</h1>
          <p class="stage__lead">${active.filter(cfg.done).length} von ${active.length} ${cfg.text}</p>
          ${tiles(st, cfg.done, cfg.labels)}
        </div>
        ${ph.kind === 'voting' ? '' : html`<aside class="stage__side">
          ${terms.length ? html`<h2 class="h2">Gesucht</h2><ul class="stage__terms">${terms.map((t) => html`<li>${t}</li>`)}</ul>`
            : html`<h2 class="h2">Zwischenstand</h2>${standingsMarkup(st)}`}
        </aside>`}
      </div>`;
  }

  async showMap(round, key) {
    const still = () => !this.dead && this.sig === key;
    const reveal = () => {
      if (!still()) return;
      render($('#stage-side', this.root), html`
        <h1 class="h2">Runde ${round.round_no}</h1>${guessesMarkup(this.st, round)}
        <h2 class="h2">${this.st.game.mode === 'duel' ? 'Lebenspunkte' : 'Gesamt'}</h2>${standingsMarkup(this.st)}`);
    };
    try {
      const maps = await loadMaps();
      if (!still()) return;
      const others = this.st.players.map((p) => ({ p, g: guessOf(this.st, round.id, p.user_id) }))
        .filter(({ g }) => g?.lat != null).map(({ p, g }) => ({ lat: g.lat, lng: g.lng, name: p.name }));
      this.map = createResultMap($('#stage-map', this.root), maps, { target: { lat: round.lat, lng: round.lng }, mine: null, others });
      await this.map.done;
    } catch (err) {
      if (!still()) return;
      render($('#stage-map', this.root), html`<p class="stage__center muted">${err.message}</p>`);
    }
    reveal();
  }

  tick() {
    if (!this.st) return;
    const el = $('#stage-time', this.root);
    if (el && this.ends) {
      const ms = msUntil(this.ends);
      el.textContent = fmtClock(ms);
      el.parentElement.classList.toggle('is-low', ms < 15000);
    }
    // Nach der letzten Auflösung von selbst zum Endstand
    if (this.st.game.status === 'finished' && this.sig.startsWith('result:')) this.paint();
  }

  destroy() {
    this.dead = true;
    clearInterval(this.poll);
    clearInterval(this.clock);
    this.dropMap();
    this.root.removeEventListener('click', this.onClick);
    if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
  }
}

/** Ohne Code: großes Eingabefeld, damit man am Fernseher nur die sechs Zeichen tippen muss. */
function mountCodeForm(root) {
  render(root, html`
    <div class="stage">
      <form class="stage__center stage__form" novalidate>
        <img src="img/logo-mark.svg" alt="" width="84" height="84">
        <h1 class="stage__title">Präsentation</h1>
        <p class="stage__lead">Zeig ein Spiel auf diesem Gerät. Du brauchst nur den Raum-Code, keine Anmeldung.</p>
        <label class="sr-only" for="stage-code">Raum-Code</label>
        <input class="input code-input" id="stage-code" type="text" placeholder="ABC123" maxlength="6" autocomplete="off"
               autocapitalize="characters" autocorrect="off" spellcheck="false" enterkeyhint="go">
        <button class="btn btn--success btn--lg" type="submit">${icon('play')} Anzeigen</button>
        <a class="btn btn--ghost" href="#/">Zur Startseite</a>
      </form>
    </div>`);
  const input = $('#stage-code', root);
  input.focus();
  $('form', root).addEventListener('submit', (e) => {
    e.preventDefault();
    const code = input.value.trim().toUpperCase();
    if (/^[A-Z0-9]{6}$/.test(code)) navigate(`/praesentation/${code}`);
    else { input.setAttribute('aria-invalid', 'true'); input.focus(); }
  });
}

export function mount(root, { params }) {
  if (!params.code) return mountCodeForm(root);
  const view = new StageView(root, params.code);
  return () => view.destroy();
}
