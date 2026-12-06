// Copyright (C) 2026 CraftCode Studios
// SPDX-License-Identifier: AGPL-3.0-or-later
// Geoquest – Duell: HP-Kopf (zwei HP-Balken + Schadens-Multiplikator + 15-s-Countdown), Schaden nach der Runde
// mit Rechenweg und Treffer-Animation, Endbildschirm (Sieg/Niederlage, HP-Verlauf, Runden-Tabelle, Revanche).
//
// Alles wird aus dem Spielstand abgeleitet (games / game_players.hp / rounds.multiplier / guesses.damage);
// gerechnet wird auf dem Server (_finish_round). Der Browser zeigt nur an.

import { html, $, fmtNum, fmtMult } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { avatar } from '../ui/avatar.js';
import { hpBar, setHp, damage } from '../ui/hp.js';
import { countUp, nextFrame, prefersReducedMotion, replayClass } from '../ui/motion.js';
import { msUntil } from '../clock.js';
import { fmtDistance } from '../maps.js';
import { guessOf } from '../game-state.js';
import { lineChart } from './final.js';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ───────────────────────── Ableitungen ─────────────────────────

export const startHp = (st) => Number(st.game.settings?.start_hp) || 6000;
export const countdownMs = (st) => (Number(st.game.settings?.guess_countdown_s) || 15) * 1000;

/** Stufe für .mult-badge[data-level]: ×1 → 1, ×1,5 → 2, ×2 → 3, ab ×2,5 → 4. */
export const multLevel = (m) => (m >= 2.5 ? 4 : m >= 2 ? 3 : m >= 1.5 ? 2 : 1);

/** „Ich“ und „Gegner“ (ich immer links). */
export function duelSides(st, meId) {
  const me = st.players.find((p) => p.user_id === meId) ?? st.players[0];
  const opp = st.players.find((p) => p.user_id !== me?.user_id) ?? null;
  return { me, opp };
}

const finishedRounds = (st) => st.rounds.filter((r) => r.finished_at);

/** HP einer Person vor einer Runde (Startwert minus Schaden aller früher aufgelösten Runden). */
export function hpBefore(st, userId, roundNo) {
  let hp = startHp(st);
  for (const r of finishedRounds(st)) if (r.round_no < roundNo) hp -= guessOf(st, r.id, userId)?.damage ?? 0;
  return Math.max(0, hp);
}

/** HP-Verlauf: [Start, nach R1, nach R2 …]. Hat jemand aufgegeben, endet die Linie bei 0. */
export function hpHistory(st, p) {
  let hp = startHp(st);
  const pts = [hp];
  for (const r of finishedRounds(st)) {
    hp = Math.max(0, hp - (guessOf(st, r.id, p.user_id)?.damage ?? 0));
    pts.push(hp);
  }
  if (st.game.status === 'finished' && p.hp != null && p.hp < pts[pts.length - 1]) pts.push(Math.max(0, p.hp));
  return pts;
}

/** Wer hat aufgegeben? (HP laut Spielstand 0, obwohl der Schaden der Runden dafür nicht reicht.) */
export function surrenderedId(st) {
  if (st.game.status !== 'finished') return null;
  for (const p of st.players) {
    const pts = hpHistory(st, p);
    if (p.hp != null && p.hp <= 0 && pts.length > finishedRounds(st).length + 1) return p.user_id;
  }
  return null;
}

/** Schaden einer aufgelösten Runde: wer verliert wie viel, und der Rechenweg dazu. */
export function roundDamage(st, round, meId) {
  const { me, opp } = duelSides(st, meId);
  const gm = guessOf(st, round.id, me?.user_id);
  const go = opp ? guessOf(st, round.id, opp.user_id) : null;
  const sm = gm?.score ?? 0;
  const so = go?.score ?? 0;
  const dm = gm?.damage ?? 0;
  const dop = go?.damage ?? 0;
  const loser = dm > 0 ? me : dop > 0 ? opp : null;
  return {
    me, opp, gm, go,
    loser,
    dmg: Math.max(dm, dop),
    best: Math.max(sm, so),
    worst: Math.min(sm, so),
    mult: Number(round.multiplier) || 1,
  };
}

/** „4.200 − 1.800 = 2.400 × 1,5 = 3.600 HP“ */
export function damageFormula({ best, worst, mult, dmg }) {
  return `${fmtNum(best)} − ${fmtNum(worst)} = ${fmtNum(best - worst)} × ${fmtMult(mult).slice(1)} = ${fmtNum(dmg)} HP`;
}

// ───────────────────────── HP-Kopf (Runde und Ergebnis) ─────────────────────────

function side(p, { hp, max, right, meId, done }) {
  const isMe = p.user_id === meId;
  return html`
    <div class="duel-side ${right ? 'duel-side--right' : ''} ${done ? 'is-done' : ''}" data-uid="${p.user_id}">
      <div class="duel-side__who">
        <span class="duel-side__avatar">
          ${avatar({ name: p.name, url: p.avatar, size: 'sm', ring: isMe ? 'green' : 'red' })}
          <span class="duel-side__check" aria-hidden="true">${icon('check', { cls: 'icon--sm' })}</span>
        </span>
        <span class="duel-side__name">${p.name}${isMe ? html` <span class="duel-side__you">(du)</span>` : ''}</span>
        <span class="sr-only duel-side__status">${done ? 'hat getippt' : 'überlegt noch'}</span>
      </div>
      ${hpBar({ side: right ? 'right' : 'left', id: isMe ? 'hp-me' : 'hp-opp', hp, max })}
    </div>`;
}

/**
 * Kopf mit beiden HP-Balken (ich links, Gegner rechts), dazwischen der Multiplikator der Runde.
 * `hp`: optional { [user_id]: Wert } (z. B. HP vor der Runde im Ergebnis), sonst game_players.hp.
 */
export function duelHudMarkup(st, round, meId, { hp = {}, countdown = true } = {}) {
  const { me, opp } = duelSides(st, meId);
  if (!me || !opp) return '';
  const max = startHp(st);
  const mult = Number(round?.multiplier) || 1;
  const hpOf = (p) => hp[p.user_id] ?? p.hp ?? max;
  const done = (p) => !!round && !round.finished_at && p.guessed_round >= round.round_no;
  return html`
    <div class="duel-top" id="duel">
      <div class="duel-hud">
        ${side(me, { hp: hpOf(me), max, right: false, meId, done: done(me) })}
        <div class="mult-badge" id="duel-mult" data-level="${multLevel(mult)}" title="Schaden in dieser Runde ${fmtMult(mult)}">
          <span class="mult-badge__label">Schaden</span><span class="mult-badge__value">${fmtMult(mult)}</span>
        </div>
        ${side(opp, { hp: hpOf(opp), max, right: true, meId, done: done(opp) })}
      </div>
      ${countdown ? html`
        <div class="duel-countdown" id="duel-cd" hidden>
          <span class="duel-countdown__label">${icon('clock', { cls: 'icon--sm' })}<span id="duel-cd-text"></span></span>
          <div class="progress progress--countdown" aria-hidden="true"><div class="progress__fill"></div></div>
        </div>
        <span class="sr-only" id="duel-cd-live" role="status" aria-live="polite"></span>` : ''}
    </div>`;
}

/** Den Multiplikator beim Rundenstart kurz aufpoppen lassen (ab ×1,5 mit Hinweis). */
export function popMultiplier(root) {
  const badge = $('#duel-mult', root);
  if (badge) replayClass(badge, 'is-pop');
}

/**
 * Laufende Runde: Haken („hat getippt“) und – nach dem ersten Tipp – der Countdown für den anderen.
 * Läuft mit dem Timer (alle 250 ms). Gibt { meDone, oppDone } zurück.
 */
export function updateDuelHud(root, st, round, meId, { iGuessed = false } = {}) {
  const box = $('#duel', root);
  if (!box || !round) return null;
  const { me, opp } = duelSides(st, meId);
  if (!me || !opp) return null;
  const meDone = iGuessed || me.guessed_round >= round.round_no;
  const oppDone = opp.guessed_round >= round.round_no;
  for (const [p, d] of [[me, meDone], [opp, oppDone]]) {
    const el = box.querySelector(`.duel-side[data-uid="${p.user_id}"]`);
    if (!el) continue;
    if (d && !el.classList.contains('is-done')) {
      el.classList.add('is-done');
      replayClass(el.querySelector('.duel-side__avatar'), 'is-pop');
      el.querySelector('.duel-side__status').textContent = 'hat getippt';
    } else if (!d && el.classList.contains('is-done')) {
      el.classList.remove('is-done');
      el.querySelector('.duel-side__status').textContent = 'überlegt noch';
    }
  }

  // Countdown nach dem ersten Tipp (Server setzt rounds.ends_at auf jetzt + 15 s)
  const cd = $('#duel-cd', box);
  if (!cd) return { meDone, oppDone };
  const ms = msUntil(round.ends_at);
  const show = !round.finished_at && (meDone !== oppDone) && ms != null && ms <= countdownMs(st) + 1500;
  if (!show) {
    cd.hidden = true;
    return { meDone, oppDone };
  }
  const left = Math.max(0, ms);
  const secs = Math.ceil(left / 1000);
  const urgent = oppDone && !meDone;
  const text = urgent
    ? `${opp.name} hat getippt – noch ${secs} s!`
    : `${opp.name} hat noch ${secs} s`;
  if (cd.hidden) {
    cd.hidden = false;
    replayClass(cd, 'is-pop');
    $('#duel-cd-live', box).textContent = urgent
      ? `${opp.name} hat getippt. Dir bleiben ${secs} Sekunden.`
      : `${opp.name} hat noch ${secs} Sekunden.`;
  }
  const label = $('#duel-cd-text', cd);
  if (label.textContent !== text) label.textContent = text;
  cd.classList.toggle('is-urgent', urgent);
  const bar = cd.querySelector('.progress');
  bar.classList.toggle('is-urgent', urgent || secs <= 5);
  // Nach der Serveruhr füllen (nicht per CSS-Animation, damit Neu-Laden und Uhrversatz stimmen)
  const fill = bar.querySelector('.progress__fill');
  fill.style.animation = 'none';
  fill.style.transform = `scaleX(${Math.min(1, left / countdownMs(st)).toFixed(4)})`;
  return { meDone, oppDone };
}

// ───────────────────────── Ergebnis der Runde ─────────────────────────

/** Überschrift + zwei Zeilen (Distanz, Punkte) + Rechenweg für die Ergebnis-Karte. */
export function duelResultMarkup(st, round, meId) {
  const d = roundDamage(st, round, meId);
  if (!d.me || !d.opp) return { title: '', body: '' };
  const ko = st.game.status === 'finished' && d.loser && hpBefore(st, d.loser.user_id, round.round_no) - d.dmg <= 0;
  const title = !d.loser
    ? html`Unentschieden – <span class="accent">kein Schaden</span>`
    : d.loser.user_id === meId
      ? ko ? html`<span class="duel-bad">K.o.!</span> Du verlierst das Duell` : html`Treffer! Du verlierst <span class="duel-bad num">${fmtNum(d.dmg)} HP</span>`
      : ko ? html`<span class="accent">K.o.!</span> Du gewinnst das Duell` : html`Du triffst ${d.opp.name}: <span class="accent num">−${fmtNum(d.dmg)} HP</span>`;

  const row = (p, g) => {
    const lost = d.loser?.user_id === p.user_id;
    const guessed = g && g.lat != null && !g.timed_out;
    return html`
      <li class="duel-row ${p.user_id === meId ? 'is-me' : ''} ${lost ? 'is-loser' : d.loser ? 'is-winner' : ''}">
        ${avatar({ name: p.name, url: p.avatar, size: 'sm', ring: p.user_id === meId ? 'green' : 'red' })}
        <span class="duel-row__name">${p.name}</span>
        <span class="duel-row__dist num">${guessed ? fmtDistance(g.distance_m) : 'kein Tipp'}</span>
        <span class="duel-row__pts num">${fmtNum(g?.score ?? 0)}</span>
        <span class="duel-row__dmg num">${lost ? `−${fmtNum(d.dmg)}` : ''}</span>
      </li>`;
  };

  const body = html`
    <ol class="duel-rows" aria-label="Tipps dieser Runde">
      ${row(d.me, d.gm)}
      ${row(d.opp, d.go)}
    </ol>
    <p class="duel-calc" id="duel-calc">
      ${d.loser
        ? html`<span class="duel-calc__label">Schaden</span> <span class="duel-calc__math num">${damageFormula(d)}</span>`
        : html`<span class="duel-calc__label">Schaden</span> <span class="duel-calc__math">Gleich viele Punkte – niemand verliert HP.</span>`}
    </p>`;
  return { title, body };
}

/**
 * Treffer-Animation im HP-Kopf: Balken des Verlierers sinkt (Geister-Segment), Schadenszahl, Wackeln;
 * trifft es mich, blitzt der Bildschirm rot. Löst auf, wenn alles durch ist.
 */
export async function playHit(root, st, round, meId) {
  const d = roundDamage(st, round, meId);
  const calc = $('#duel-calc', root);
  if (calc) calc.classList.add('is-shown');
  if (!d.loser || !d.dmg) return;
  const bar = $(d.loser.user_id === d.me.user_id ? '#hp-me' : '#hp-opp', root);
  if (!bar) return;
  damage(bar, d.dmg, startHp(st));
  const sideEl = bar.closest('.duel-side');
  if (sideEl) replayClass(sideEl, 'is-hit');
  if (Number(bar.dataset.hp) <= 0) sideEl?.classList.add('is-ko');
  if (d.loser.user_id === meId) {
    flash(root);
    if (!prefersReducedMotion()) navigator.vibrate?.(180);
  }
  await sleep(prefersReducedMotion() ? 200 : 1600);
}

/** Roter Rand-Blitz über der ganzen Ansicht (ich wurde getroffen). */
function flash(root) {
  const host = root.querySelector('.game');
  if (!host) return;
  const el = document.createElement('div');
  el.className = 'duel-flash';
  el.setAttribute('aria-hidden', 'true');
  host.appendChild(el);
  el.addEventListener('animationend', () => el.remove(), { once: true });
  setTimeout(() => el.remove(), 1500);
}

// ───────────────────────── Endbildschirm ─────────────────────────

const HP_COLORS = ['#7fd33a', '#ff6b72']; // ich grün, Gegner rot

function roundsTable(st, me, opp) {
  const rounds = finishedRounds(st);
  if (!rounds.length) return '';
  return html`
    <div class="table-scroll" tabindex="0" role="region" aria-label="Runden im Überblick">
      <table class="round-table duel-table">
        <thead><tr>
          <th class="round-table__name" scope="col">Runde</th>
          <th scope="col">Schaden</th>
          <th scope="col">Du</th>
          <th scope="col">${opp.name}</th>
          <th scope="col">HP-Verlust</th>
        </tr></thead>
        <tbody>
          ${rounds.map((r) => {
            const a = guessOf(st, r.id, me.user_id);
            const b = guessOf(st, r.id, opp.user_id);
            const sa = a?.score ?? 0;
            const sb = b?.score ?? 0;
            const lostMe = (a?.damage ?? 0) > 0;
            const lostOpp = (b?.damage ?? 0) > 0;
            return html`<tr>
              <th class="round-table__name" scope="row">R${r.round_no}</th>
              <td class="num">${fmtMult(Number(r.multiplier) || 1)}</td>
              <td class="num ${sa > sb ? 'is-best' : sa === 0 ? 'is-zero' : ''}">${fmtNum(sa)}</td>
              <td class="num ${sb > sa ? 'is-best' : sb === 0 ? 'is-zero' : ''}">${fmtNum(sb)}</td>
              <td class="num ${lostMe ? 'duel-table__me' : lostOpp ? 'duel-table__opp' : 'is-zero'}">${lostMe ? `Du −${fmtNum(a.damage)}` : lostOpp ? `${opp.name} −${fmtNum(b.damage)}` : '–'}</td>
            </tr>`;
          })}
        </tbody>
      </table>
    </div>`;
}

export function duelFinalMarkup(st, meId) {
  const { game } = st;
  const { me, opp } = duelSides(st, meId);
  if (!me || !opp) return html`<div class="game game--final"><div class="final"><div class="card final__card"><h1 class="h2">Duell beendet</h1><a class="btn" href="#/">${icon('flag')} Zur Startseite</a></div></div></div>`;
  const won = game.winner_id === me.user_id;
  const gaveUp = surrenderedId(st);
  const rounds = finishedRounds(st);
  const last = rounds[rounds.length - 1];
  const loser = won ? opp : me;
  const max = startHp(st);
  const hist = { [me.user_id]: hpHistory(st, me), [opp.user_id]: hpHistory(st, opp) };
  // Letzter Treffer: Balken starten beim vorletzten Stand und fallen auf den Endstand
  const prev = (p) => { const h = hist[p.user_id]; return h[Math.max(0, h.length - 2)]; };
  const final = (p) => hist[p.user_id][hist[p.user_id].length - 1];
  const why = gaveUp
    ? gaveUp === me.user_id ? 'Du hast aufgegeben.' : `${opp.name} hat aufgegeben.`
    : last ? `K.o. in Runde ${last.round_no}` : '';
  const bestHit = Math.max(0, ...rounds.map((r) => guessOf(st, r.id, opp.user_id)?.damage ?? 0));
  const worstHit = Math.max(0, ...rounds.map((r) => guessOf(st, r.id, me.user_id)?.damage ?? 0));

  return html`
    <div class="game game--final game--duel-final ${won ? 'is-won' : 'is-lost'}">
      <div class="final final--wide">
        <div class="final__card card stack stack--lg">
          <div class="final__head">
            <span class="final__trophy duel-final__badge ${won ? 'is-winner' : 'is-loser'}">${icon(won ? 'trophy' : 'swords', { cls: 'icon--xl' })}</span>
            <span class="eyebrow">Duell beendet</span>
            <h1 class="h1 duel-final__title">${won ? html`<span class="accent">Sieg!</span>` : html`<span class="duel-bad">Niederlage</span>`}</h1>
            <p class="muted">${why}${why ? ' · ' : ''}${won ? `Du hast ${opp.name} besiegt.` : `${opp.name} gewinnt.`}</p>
          </div>

          <div class="duel-top duel-top--static" id="duel" data-loser="${loser.user_id}">
            <div class="duel-hud">
              ${side(me, { hp: prev(me), max, right: false, meId, done: false })}
              <div class="mult-badge" data-level="${multLevel(Number(last?.multiplier) || 1)}"><span class="mult-badge__label">Runden</span><span class="mult-badge__value">${rounds.length}</span></div>
              ${side(opp, { hp: prev(opp), max, right: true, meId, done: false })}
            </div>
          </div>
          <div class="duel-final__targets" hidden data-me="${final(me)}" data-opp="${final(opp)}"></div>

          <div class="stats duel-stats">
            <div class="card card--flat stat"><span class="hud-stat__label">Deine Punkte</span><span class="stat__value num" data-count="${me.total_score}">0</span></div>
            <div class="card card--flat stat"><span class="hud-stat__label">Punkte ${opp.name}</span><span class="stat__value num" data-count="${opp.total_score}">0</span></div>
            <div class="card card--flat stat"><span class="hud-stat__label">Härtester Treffer</span><span class="stat__value num" data-count="${bestHit}">0</span></div>
            <div class="card card--flat stat"><span class="hud-stat__label">Größter Verlust</span><span class="stat__value num" data-count="${worstHit}">0</span></div>
          </div>

          ${rounds.length ? html`
            <div class="final__progress stack">
              <h2 class="h4 muted">HP-Verlauf</h2>
              ${lineChart([{ p: me, pts: hist[me.user_id] }, { p: opp, pts: hist[opp.user_id] }], {
                meId, max, colors: HP_COLORS,
                label: 'HP-Verlauf über alle Runden',
                desc: 'Liniendiagramm: Lebenspunkte beider Spieler nach jeder Runde',
              })}
              <h2 class="h4 muted">Runden</h2>
              ${roundsTable(st, me, opp)}
            </div>` : ''}

          <div class="cluster cluster--center">
            <button class="btn btn--success btn--lg" type="button" id="btn-rematch">${icon('swords')} Revanche</button>
            <a class="btn btn--ghost btn--lg" href="#/">${icon('flag')} Zur Startseite</a>
          </div>
        </div>
      </div>
    </div>`;
}

/** Endbildschirm beleben: letzter Treffer auf den Verlierer, Zahlen zählen hoch. */
export async function animateDuelFinal(root, st, meId) {
  await nextFrame();
  root.querySelectorAll('.duel-stats [data-count]').forEach((el) => countUp(el, Number(el.dataset.count), { duration: 1100 }));
  const t = $('.duel-final__targets', root);
  if (!t) return;
  await sleep(prefersReducedMotion() ? 0 : 700);
  const max = startHp(st);
  for (const [id, key] of [['#hp-me', 'me'], ['#hp-opp', 'opp']]) {
    const bar = $(id, root);
    if (!bar) continue;
    const to = Number(t.dataset[key]);
    const from = Number(bar.dataset.hp);
    if (to < from) {
      damage(bar, from - to, max);
      const sideEl = bar.closest('.duel-side');
      replayClass(sideEl, 'is-hit');
      if (to <= 0) sideEl.classList.add('is-ko');
    } else if (to !== from) {
      setHp(bar, to, max);
    }
  }
}
