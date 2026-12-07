// Copyright (C) 2026 CraftCode Studios
// SPDX-License-Identifier: AGPL-3.0-or-later
// Geoquest – Duell: HP-Kopf (zwei HP-Balken + Schadens-Multiplikator + 15-s-Countdown), Schaden nach der Runde
// mit Rechenweg und Treffer-Animation, Endbildschirm (Sieg/Niederlage, HP-Verlauf, Runden-Tabelle, Revanche).
//
// Alles wird aus dem Spielstand abgeleitet (games / game_players.hp + multiplier / guesses.damage + multiplier);
// gerechnet wird auf dem Server (_finish_round). Der Browser zeigt nur an.
//
// Team-Duell (settings.teams = 2): Eine „Seite“ ist ein Team (Mitglieder teilen sich die HP, jeder Tipp eines
// Mitglieds trägt den Team-Schaden in guesses.damage). Im 1 gegen 1 ist eine Seite ein einzelner Spieler.

import { html, $, fmtNum, fmtMult } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { avatar } from '../ui/avatar.js';
import { hpBar, setHp, damage } from '../ui/hp.js';
import { countUp, nextFrame, prefersReducedMotion, replayClass } from '../ui/motion.js';
import { msUntil } from '../clock.js';
import { fmtDistance } from '../maps.js';
import { guessOf } from '../game-state.js';
import { lineChart } from './final.js';
import { hasTeams, teamInfo, teamStyle, isActive } from '../teams.js';
import { play } from '../ui/sound.js';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ───────────────────────── Ableitungen ─────────────────────────

export const startHp = (st) => Number(st.game.settings?.start_hp) || 6000;
export const countdownMs = (st) => (Number(st.game.settings?.guess_countdown_s) || 15) * 1000;

/** Stufe für .mult-badge[data-level]: ×1 → 1, ×1,5 → 2, ×2 → 3, ab ×2,5 → 4. */
export const multLevel = (m) => (m >= 2.5 ? 4 : m >= 2 ? 3 : m >= 1.5 ? 2 : 1);

/**
 * „Ich“ und „Gegner“ als Seiten (ich immer links):
 * { key: 'me'|'opp', team, members, lead, name, color, isTeam, has(uid) }.
 * `name` ist im Team-Duell der Teamname, sonst der Spielername (so bleiben `opp.name`-Texte gültig).
 */
export function duelSides(st, meId) {
  const meP = st.players.find((p) => p.user_id === meId) ?? st.players[0];
  if (!meP) return { me: null, opp: null };
  if (hasTeams(st.game)) {
    const mk = (key, team) => {
      const members = st.players.filter((p) => p.team === team);
      if (!members.length) return null;
      const t = teamInfo(team);
      return { key, team, members, lead: members[0], name: t.name, color: t.color, isTeam: true, has: (uid) => members.some((m) => m.user_id === uid) };
    };
    const myTeam = meP.team ?? 1;
    return { me: mk('me', myTeam), opp: mk('opp', myTeam === 1 ? 2 : 1) };
  }
  const single = (key, p) => (p ? { key, team: null, members: [p], lead: p, name: p.name, color: null, isTeam: false, has: (uid) => uid === p.user_id } : null);
  return { me: single('me', meP), opp: single('opp', st.players.find((p) => p.user_id !== meP.user_id)) };
}

/** Bester Tipp einer Seite in einer Runde (Team: Maximum der Mitglieder). */
export function sideBest(st, round, side) {
  let best = null;
  for (const m of side.members) {
    const g = guessOf(st, round.id, m.user_id);
    if (g && (!best || (g.score ?? 0) > (best.g.score ?? 0))) best = { p: m, g };
  }
  return best;
}
const sideScore = (st, round, side) => sideBest(st, round, side)?.g.score ?? 0;
const sideDamage = (st, round, side) => Math.max(0, ...side.members.map((m) => guessOf(st, round.id, m.user_id)?.damage ?? 0));

const finishedRounds = (st) => st.rounds.filter((r) => r.finished_at);

/**
 * Schadens-Multiplikator einer Seite (jeder hat seinen eigenen: ×1, +0,5 pro gewonnener Runde, nach einer verlorenen zurück auf ×1).
 * Mit aufgelöster `round`: der Wert zu Beginn dieser Runde (steht in den Tipps der Runde); sonst der aktuelle Wert aus game_players.
 */
export function sideMult(st, side, round = null) {
  if (round?.finished_at) {
    for (const m of side.members) {
      const g = guessOf(st, round.id, m.user_id);
      if (g?.multiplier != null) return Number(g.multiplier);
    }
  }
  return Number(side.lead.multiplier) || 1;
}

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

/** Welche Seite hat aufgegeben? ('me' | 'opp' | null; HP laut Spielstand 0, obwohl der Rundenschaden dafür nicht reicht.) */
export function surrenderedSide(st, meId) {
  if (st.game.status !== 'finished') return null;
  const sides = duelSides(st, meId);
  for (const side of [sides.me, sides.opp]) {
    if (!side) continue;
    const p = side.lead;
    if (p.hp != null && p.hp <= 0 && hpHistory(st, p).length > finishedRounds(st).length + 1) return side.key;
  }
  return null;
}

/** Schaden einer aufgelösten Runde: welche Seite verliert wie viel, und der Rechenweg dazu. */
export function roundDamage(st, round, meId) {
  const { me, opp } = duelSides(st, meId);
  const bm = me ? sideBest(st, round, me) : null;
  const bo = opp ? sideBest(st, round, opp) : null;
  const sm = bm?.g.score ?? 0;
  const so = bo?.g.score ?? 0;
  const dm = me ? sideDamage(st, round, me) : 0;
  const dop = opp ? sideDamage(st, round, opp) : 0;
  const loser = dm > 0 ? me : dop > 0 ? opp : null;
  return {
    me, opp, bm, bo,
    gm: bm?.g ?? null, go: bo?.g ?? null,
    loser,
    dmg: Math.max(dm, dop),
    best: Math.max(sm, so),
    worst: Math.min(sm, so),
    // Schaden = Differenz × Multiplikator des GEWINNERS (zu Beginn der Runde)
    mult: loser ? sideMult(st, loser === me ? opp : me, round) : 1,
    multMe: me ? sideMult(st, me, round) : 1,
    multOpp: opp ? sideMult(st, opp, round) : 1,
  };
}

/** „4.200 − 1.800 = 2.400 × 1,5 = 3.600 HP“ */
export function damageFormula({ best, worst, mult, dmg }) {
  return `${fmtNum(best)} − ${fmtNum(worst)} = ${fmtNum(best - worst)} × ${fmtMult(mult).slice(1)} = ${fmtNum(dmg)} HP`;
}

// ───────────────────────── HP-Kopf (Runde und Ergebnis) ─────────────────────────

function memberAvatar(p, { meId, done, ring, status = true }) {
  const left = !isActive(p);
  return html`
    <span class="duel-side__avatar duel-member ${done ? 'is-done' : ''} ${left ? 'is-left' : ''}" data-member="${p.user_id}" title="${p.name}${p.user_id === meId ? ' (du)' : ''}${left ? ' – hat das Spiel verlassen' : ''}">
      ${avatar({ name: p.name, url: p.avatar, size: 'sm', ring })}
      <span class="duel-side__check" aria-hidden="true">${icon('check', { cls: 'icon--sm' })}</span>
      ${status || left ? html`<span class="sr-only duel-member__status">${p.name}: ${left ? 'hat verlassen' : done ? 'hat getippt' : 'überlegt noch'}</span>` : ''}
    </span>`;
}

/** Kleines Schild mit dem eigenen Multiplikator (nur sichtbar, wenn die Seite Schaden macht: ab ×1,5 hervorgehoben). */
function multChip(mult, mine) {
  if (mult == null) return '';
  const who = mine ? 'Dein Schaden' : 'Sein Schaden';
  return html`<span class="mult-chip" data-level="${multLevel(mult)}" title="${who}: ${fmtMult(mult)}"><span class="sr-only">${who} </span>${fmtMult(mult)}</span>`;
}

/** Eine Seite im HP-Kopf. `done(p)`: hat diese Person schon getippt? */
function side(sd, { hp, max, right, meId, mult = null, done: doneFn = null, score = null }) {
  const status = !!doneFn;
  const done = doneFn ?? (() => false);
  const isMine = sd.key === 'me';
  const barId = isMine ? 'hp-me' : 'hp-opp';
  if (sd.isTeam) {
    return html`
      <div class="duel-side duel-side--team ${right ? 'duel-side--right' : ''}" data-side="${sd.key}" style="${teamStyle(sd.team)}">
        <div class="duel-side__who">
          <span class="duel-side__name duel-team__name">${sd.name}${isMine ? html` <span class="duel-side__you">(dein Team)</span>` : ''}</span>
          ${multChip(mult, isMine)}
          <span class="duel-team__members">${sd.members.map((p) => memberAvatar(p, { meId, done: done(p), status, ring: p.user_id === meId ? 'green' : '' }))}</span>
        </div>
        ${hpBar({ side: right ? 'right' : 'left', id: barId, hp, max })}
        ${scoreTag(sd, score)}
      </div>`;
  }
  const p = sd.lead;
  const d = done(p);
  return html`
    <div class="duel-side ${right ? 'duel-side--right' : ''} ${d ? 'is-done' : ''}" data-side="${sd.key}" data-uid="${p.user_id}">
      <div class="duel-side__who">
        <span class="duel-side__avatar duel-member ${d ? 'is-done' : ''}" data-member="${p.user_id}">
          ${avatar({ name: p.name, url: p.avatar, size: 'sm', ring: isMine ? 'green' : 'red' })}
          <span class="duel-side__check" aria-hidden="true">${icon('check', { cls: 'icon--sm' })}</span>
          ${status ? html`<span class="sr-only duel-member__status">${d ? 'hat getippt' : 'überlegt noch'}</span>` : ''}
        </span>
        <span class="duel-side__name">${p.name}${isMine ? html` <span class="duel-side__you">(du)</span>` : ''}</span>
        ${multChip(mult, isMine)}
      </div>
      ${hpBar({ side: right ? 'right' : 'left', id: barId, hp, max })}
      ${scoreTag(sd, score)}
    </div>`;
}

/** Große Rundenpunktzahl unter dem HP-Balken (nur im Ergebnis): zählt hoch, beim Treffer wird die Zahl des Verlierers zum Schaden. */
function scoreTag(sd, score) {
  if (score == null) return '';
  return html`<div class="duel-score" data-score-side="${sd.key}" data-to="${score}" aria-hidden="true"><span class="duel-score__num num">0</span></div>`;
}

/**
 * Kopf mit beiden HP-Balken (ich links, Gegner rechts), dazwischen der Multiplikator der Runde.
 * `hp`: optional { [user_id]: Wert } (z. B. HP vor der Runde im Ergebnis), sonst game_players.hp.
 */
export function duelHudMarkup(st, round, meId, { hp = {}, countdown = true, scores = null } = {}) {
  const { me, opp } = duelSides(st, meId);
  if (!me || !opp) return '';
  const max = startHp(st);
  const hpOf = (sd) => hp[sd.lead.user_id] ?? sd.lead.hp ?? max;
  const done = (p) => !!round && !round.finished_at && p.guessed_round >= round.round_no;
  return html`
    <div class="duel-top ${me.isTeam ? 'duel-top--teams' : ''}" id="duel">
      <div class="duel-hud">
        ${side(me, { hp: hpOf(me), max, right: false, meId, done, mult: sideMult(st, me, round), score: scores?.me ?? null })}
        <div class="mult-badge" id="duel-mult" data-level="1" title="Runde ${round?.round_no ?? ''}">
          <span class="mult-badge__label">Runde</span><span class="mult-badge__value">${round?.round_no ?? ''}</span>
        </div>
        ${side(opp, { hp: hpOf(opp), max, right: true, meId, done, mult: sideMult(st, opp, round), score: scores?.opp ?? null })}
      </div>
      ${countdown ? html`
        <div class="duel-countdown" id="duel-cd" hidden>
          <span class="duel-countdown__label">${icon('clock', { cls: 'icon--sm' })}<span id="duel-cd-text"></span></span>
          <div class="progress progress--countdown" aria-hidden="true"><div class="progress__fill"></div></div>
        </div>
        <span class="sr-only" id="duel-cd-live" role="status" aria-live="polite"></span>` : ''}
    </div>`;
}

/** Die Multiplikator-Schilder beim Rundenstart kurz aufpoppen lassen (nur die ab ×1,5). */
export function popMultiplier(root) {
  root.querySelectorAll('.mult-chip:not([data-level="1"])').forEach((chip) => replayClass(chip, 'is-pop'));
}

/**
 * Laufende Runde: Haken („hat getippt“) und – nach dem ersten Tipp – der Countdown für alle anderen.
 * Läuft mit dem Timer (alle 250 ms). Gibt { meDone, oppDone, allDone } zurück (Seite fertig = ein Mitglied hat getippt).
 */
export function updateDuelHud(root, st, round, meId, { iGuessed = false } = {}) {
  const box = $('#duel', root);
  if (!box || !round) return null;
  const { me, opp } = duelSides(st, meId);
  if (!me || !opp) return null;
  const did = (p) => (p.user_id === meId && iGuessed) || p.guessed_round >= round.round_no;
  for (const p of [...me.members, ...opp.members]) {
    const el = box.querySelector(`.duel-member[data-member="${p.user_id}"]`);
    if (!el) continue;
    const d = did(p);
    const st2 = el.querySelector('.duel-member__status');
    const label = me.isTeam ? `${p.name}: ` : '';
    // Wer das Spiel verlassen hat, wird ausgegraut (auch mitten in der Runde)
    const gone = !isActive(p);
    if (gone !== el.classList.contains('is-left')) {
      el.classList.toggle('is-left', gone);
      el.title = `${p.name}${p.user_id === meId ? ' (du)' : ''}${gone ? ' – hat das Spiel verlassen' : ''}`;
      if (gone && st2) st2.textContent = `${label}hat verlassen`;
    }
    if (d && !el.classList.contains('is-done')) {
      el.classList.add('is-done');
      el.closest('.duel-side:not(.duel-side--team)')?.classList.add('is-done');
      replayClass(el, 'is-pop');
      if (st2) st2.textContent = `${label}hat getippt`;
    } else if (!d && el.classList.contains('is-done')) {
      el.classList.remove('is-done');
      el.closest('.duel-side')?.classList.remove('is-done');
      if (st2) st2.textContent = `${label}überlegt noch`;
    }
  }
  const active = (sd) => sd.members.filter(isActive);
  const meDone = me.members.some(did);
  const oppDone = opp.members.some(did);
  const allDone = [...active(me), ...active(opp)].every(did);
  const iDid = did(me.members.find((p) => p.user_id === meId) ?? me.lead);

  // Countdown nach dem ersten Tipp (Server setzt rounds.ends_at auf jetzt + 15 s)
  const cd = $('#duel-cd', box);
  if (!cd) return { meDone, oppDone, allDone };
  const ms = msUntil(round.ends_at);
  const anyone = meDone || oppDone;
  const show = !round.finished_at && anyone && !allDone && ms != null && ms <= countdownMs(st) + 1500;
  if (!show) {
    cd.hidden = true;
    return { meDone, oppDone, allDone };
  }
  const left = Math.max(0, ms);
  const secs = Math.ceil(left / 1000);
  const urgent = !iDid;
  let text, live;
  if (!me.isTeam) {
    text = urgent ? `${opp.name} hat getippt – noch ${secs} s!` : `${opp.name} hat noch ${secs} s`;
    live = urgent ? `${opp.name} hat getippt. Dir bleiben ${secs} Sekunden.` : `${opp.name} hat noch ${secs} Sekunden.`;
  } else {
    const first = oppDone && !meDone ? opp.name : 'Es wurde getippt';
    text = urgent ? `${oppDone && !meDone ? `${first} hat getippt` : first} – noch ${secs} s!` : `Die anderen haben noch ${secs} s`;
    live = urgent ? `${text.replace(' s!', ' Sekunden.')}` : `Die anderen haben noch ${secs} Sekunden.`;
  }
  if (cd.hidden) {
    cd.hidden = false;
    replayClass(cd, 'is-pop');
    $('#duel-cd-live', box).textContent = live;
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
  return { meDone, oppDone, allDone };
}

// ───────────────────────── Ergebnis der Runde ─────────────────────────

/** Hinweis nach dem Rechenweg: Multiplikator des Gewinners steigt, der des Verlierers fällt zurück. */
function multNote(d) {
  if (!d.loser) return '';
  const meWon = d.loser.key === 'opp';
  const winner = meWon ? d.me : d.opp;
  const wMult = meWon ? d.multMe : d.multOpp;
  const lMult = meWon ? d.multOpp : d.multMe;
  const parts = [meWon
    ? `Dein Multiplikator steigt auf ${fmtMult(wMult + 0.5)}`
    : `Der Multiplikator von ${winner.name} steigt auf ${fmtMult(wMult + 0.5)}`];
  if (lMult > 1) parts.push(meWon ? `der von ${d.loser.name} fällt auf ×1` : 'deiner fällt auf ×1');
  return html`<span class="duel-calc__note">${parts.join(' · ')}</span>`;
}

/** Überschrift + Zeilen (Distanz, Punkte) + Rechenweg für die Ergebnis-Karte. */
export function duelResultMarkup(st, round, meId) {
  const d = roundDamage(st, round, meId);
  if (!d.me || !d.opp) return { title: '', body: '' };
  const ko = st.game.status === 'finished' && d.loser && hpBefore(st, d.loser.lead.user_id, round.round_no) - d.dmg <= 0;
  const team = d.me.isTeam;
  const title = !d.loser
    ? html`Unentschieden – <span class="accent">kein Schaden</span>`
    : d.loser.key === 'me'
      ? ko ? html`<span class="duel-bad">K.o.!</span> ${team ? 'Dein Team verliert' : 'Du verlierst'} das Duell`
        : html`Treffer! ${team ? 'Dein Team verliert' : 'Du verlierst'} <span class="duel-bad num">${fmtNum(d.dmg)} HP</span>`
      : ko ? html`<span class="accent">K.o.!</span> ${team ? 'Dein Team gewinnt' : 'Du gewinnst'} das Duell`
        : html`${team ? 'Ihr trefft' : 'Du triffst'} ${d.opp.name}: <span class="accent num">−${fmtNum(d.dmg)} HP</span>`;

  const lostCls = (sd) => (d.loser?.key === sd.key ? 'is-loser' : d.loser ? 'is-winner' : '');
  const dist = (g) => (g && g.lat != null && !g.timed_out ? fmtDistance(g.distance_m) : 'kein Tipp');

  const row = (sd, g) => {
    const p = sd.lead;
    const lost = d.loser?.key === sd.key;
    return html`
      <li class="duel-row ${sd.key === 'me' ? 'is-me' : ''} ${lostCls(sd)}">
        ${avatar({ name: p.name, url: p.avatar, size: 'sm', ring: sd.key === 'me' ? 'green' : 'red' })}
        <span class="duel-row__name">${p.name}</span>
        <span class="duel-row__dist num">${dist(g)}</span>
        <span class="duel-row__pts num">${fmtNum(g?.score ?? 0)}</span>
        <span class="duel-row__dmg num">${lost ? `−${fmtNum(d.dmg)}` : ''}</span>
      </li>`;
  };

  // Team-Duell: je Team eine Kopfzeile (bester Tipp = Teamwert, Schaden) und darunter alle Mitglieder
  const teamBlock = (sd, best) => {
    const lost = d.loser?.key === sd.key;
    const members = [...sd.members].sort((a, b) => (guessOf(st, round.id, b.user_id)?.score ?? 0) - (guessOf(st, round.id, a.user_id)?.score ?? 0));
    return html`
      <li class="duel-team-block ${sd.key === 'me' ? 'is-me' : ''} ${lostCls(sd)}" style="${teamStyle(sd.team)}">
        <div class="duel-row duel-row--team">
          <span class="duel-team__dot" aria-hidden="true"></span>
          <span class="duel-row__name">${sd.name}${sd.key === 'me' ? html` <span class="duel-side__you">(dein Team)</span>` : ''}</span>
          <span class="duel-row__dist num muted">bester Tipp</span>
          <span class="duel-row__pts num">${fmtNum(best?.g.score ?? 0)}</span>
          <span class="duel-row__dmg num">${lost ? `−${fmtNum(d.dmg)}` : ''}</span>
        </div>
        <ol class="duel-members" aria-label="Tipps von ${sd.name}">
          ${members.map((p) => {
            const g = guessOf(st, round.id, p.user_id);
            const isBest = best && best.p.user_id === p.user_id && (g?.score ?? 0) > 0;
            return html`
              <li class="duel-row duel-row--member ${p.user_id === meId ? 'is-self' : ''} ${isBest ? 'is-best' : ''}">
                ${avatar({ name: p.name, url: p.avatar, size: 'sm' })}
                <span class="duel-row__name">${p.name}${p.user_id === meId ? ' (du)' : ''}${!isActive(p) ? html` <span class="muted small">weg</span>` : ''}</span>
                <span class="duel-row__dist num">${dist(g)}</span>
                <span class="duel-row__pts num">${fmtNum(g?.score ?? 0)}</span>
                <span class="duel-row__dmg">${isBest ? html`<span class="duel-best" title="Zählt fürs Team">${icon('crown', { cls: 'icon--sm' })}<span class="sr-only">zählt fürs Team</span></span>` : ''}</span>
              </li>`;
          })}
        </ol>
      </li>`;
  };

  const body = html`
    <ol class="duel-rows ${team ? 'duel-rows--teams' : ''}" aria-label="Tipps dieser Runde">
      ${team ? html`${teamBlock(d.me, d.bm)}${teamBlock(d.opp, d.bo)}` : html`${row(d.me, d.gm)}${row(d.opp, d.go)}`}
    </ol>
    <p class="duel-calc" id="duel-calc">
      ${d.loser
        ? html`<span class="duel-calc__label">Schaden</span> <span class="duel-calc__math num">${damageFormula(d)}</span>`
        : html`<span class="duel-calc__label">Schaden</span> <span class="duel-calc__math">Gleich viele Punkte – niemand verliert HP.</span>`}
      ${ko ? '' : multNote(d)}
    </p>`;
  return { title, body };
}

/** Rundenpunkte beider Seiten (bester Tipp der Seite) – für die großen Zahlen im Ergebnis. */
export function roundScores(st, round, meId) {
  const d = roundDamage(st, round, meId);
  return { me: d.bm?.g.score ?? 0, opp: d.bo?.g.score ?? 0 };
}

/** Große Punktzahlen beider Seiten gleichzeitig hochzählen (zusammen mit Karte und Punkte-Balken). */
export async function playScores(root) {
  const tags = [...root.querySelectorAll('.duel-score')];
  if (!tags.length) return;
  const long = prefersReducedMotion() ? 0 : 1500;
  await Promise.all(tags.map((t) => {
    t.classList.add('is-counting');
    return countUp(t.querySelector('.duel-score__num'), Number(t.dataset.to), { duration: long });
  }));
  tags.forEach((t) => t.classList.remove('is-counting'));
}

/**
 * Treffer-Animation im HP-Kopf: Balken des Verlierers sinkt (Geister-Segment), Schadenszahl, Wackeln;
 * trifft es mich, blitzt der Bildschirm rot. Löst auf, wenn alles durch ist.
 */
export async function playHit(root, st, round, meId) {
  const d = roundDamage(st, round, meId);
  const calc = $('#duel-calc', root);
  if (calc) calc.classList.add('is-shown');
  if (!prefersReducedMotion()) await sleep(450); // die fertigen Punktzahlen kurz stehen lassen
  // Große Zahlen: Der Gewinner leuchtet, die Zahl des Verlierers wird zum Schaden („−244“), dann leert sich sein Balken
  const winTag = d.loser && root.querySelector(`.duel-score[data-score-side="${d.loser.key === 'me' ? 'opp' : 'me'}"]`);
  const loseTag = d.loser && root.querySelector(`.duel-score[data-score-side="${d.loser.key}"]`);
  winTag?.classList.add('is-win');
  if (loseTag && d.dmg) {
    loseTag.classList.add('is-dmg');
    loseTag.querySelector('.duel-score__num').textContent = `−${fmtNum(d.dmg)}`;
    replayClass(loseTag, 'is-dmg-pop');
  }
  if (!d.loser || !d.dmg) return;
  const bar = $(d.loser.key === 'me' ? '#hp-me' : '#hp-opp', root);
  if (!bar) return;
  damage(bar, d.dmg, startHp(st));
  play('hit', d.loser.key === 'me');
  const sideEl = bar.closest('.duel-side');
  if (sideEl) replayClass(sideEl, 'is-hit');
  if (Number(bar.dataset.hp) <= 0) sideEl?.classList.add('is-ko');
  if (d.loser.key === 'me') {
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
  const meLabel = me.isTeam ? 'Dein Team' : 'Du';
  return html`
    <div class="table-scroll" tabindex="0" role="region" aria-label="Runden im Überblick">
      <table class="round-table duel-table">
        <thead><tr>
          <th class="round-table__name" scope="col">Runde</th>
          <th scope="col">Multiplikator <span class="muted small">(du · Gegner)</span></th>
          <th scope="col">${meLabel}</th>
          <th scope="col">${opp.name}</th>
          <th scope="col">HP-Verlust</th>
        </tr></thead>
        <tbody>
          ${rounds.map((r) => {
            const sa = sideScore(st, r, me);
            const sb = sideScore(st, r, opp);
            const da = sideDamage(st, r, me);
            const db = sideDamage(st, r, opp);
            return html`<tr>
              <th class="round-table__name" scope="row">R${r.round_no}</th>
              <td class="num">${fmtMult(sideMult(st, me, r))} · ${fmtMult(sideMult(st, opp, r))}</td>
              <td class="num ${sa > sb ? 'is-best' : sa === 0 ? 'is-zero' : ''}">${fmtNum(sa)}</td>
              <td class="num ${sb > sa ? 'is-best' : sb === 0 ? 'is-zero' : ''}">${fmtNum(sb)}</td>
              <td class="num ${da ? 'duel-table__me' : db ? 'duel-table__opp' : 'is-zero'}">${da ? `${meLabel} −${fmtNum(da)}` : db ? `${opp.name} −${fmtNum(db)}` : '–'}</td>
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
  const team = me.isTeam;
  const won = team ? game.winner_team === me.team : game.winner_id === me.lead.user_id;
  const gaveUp = surrenderedSide(st, meId);
  const rounds = finishedRounds(st);
  const last = rounds[rounds.length - 1];
  const loser = won ? opp : me;
  const max = startHp(st);
  const hist = { me: hpHistory(st, me.lead), opp: hpHistory(st, opp.lead) };
  // Letzter Treffer: Balken starten beim vorletzten Stand und fallen auf den Endstand
  const prev = (sd) => { const h = hist[sd.key]; return h[Math.max(0, h.length - 2)]; };
  const final = (sd) => hist[sd.key][hist[sd.key].length - 1];
  const why = gaveUp
    ? gaveUp === 'me' ? (team ? 'Dein Team hat aufgegeben.' : 'Du hast aufgegeben.') : `${opp.name} hat aufgegeben.`
    : last ? `K.o. in Runde ${last.round_no}` : '';
  const bestHit = Math.max(0, ...rounds.map((r) => sideDamage(st, r, opp)));
  const worstHit = Math.max(0, ...rounds.map((r) => sideDamage(st, r, me)));
  const teamPts = (sd) => rounds.reduce((a, r) => a + sideScore(st, r, sd), 0);
  const meP = me.members.find((p) => p.user_id === meId) ?? me.lead;
  const sub = won
    ? (team ? `Dein Team hat ${opp.name} besiegt.` : `Du hast ${opp.name} besiegt.`)
    : `${opp.name} gewinnt.`;

  return html`
    <div class="game game--final game--duel-final ${won ? 'is-won' : 'is-lost'}">
      <div class="final final--wide">
        <div class="final__card card stack stack--lg">
          <div class="final__head">
            <span class="final__trophy duel-final__badge ${won ? 'is-winner' : 'is-loser'}">${icon(won ? 'trophy' : 'swords', { cls: 'icon--xl' })}</span>
            <span class="eyebrow">Duell beendet</span>
            <h1 class="h1 duel-final__title">${won ? html`<span class="accent">Sieg!</span>` : html`<span class="duel-bad">Niederlage</span>`}</h1>
            <p class="muted">${why}${why ? ' · ' : ''}${sub}</p>
          </div>

          <div class="duel-top duel-top--static ${team ? 'duel-top--teams' : ''}" id="duel" data-loser="${loser.key}">
            <div class="duel-hud">
              ${side(me, { hp: prev(me), max, right: false, meId })}
              <div class="mult-badge" data-level="1"><span class="mult-badge__label">Runden</span><span class="mult-badge__value">${rounds.length}</span></div>
              ${side(opp, { hp: prev(opp), max, right: true, meId })}
            </div>
          </div>
          <div class="duel-final__targets" hidden data-me="${final(me)}" data-opp="${final(opp)}"></div>

          <div class="stats duel-stats">
            <div class="card card--flat stat"><span class="hud-stat__label">Deine Punkte</span><span class="stat__value num" data-count="${meP.total_score}">0</span></div>
            ${team
              ? html`<div class="card card--flat stat"><span class="hud-stat__label">Teamwerte (beste Tipps)</span><span class="stat__value num" data-count="${teamPts(me)}">0</span></div>`
              : html`<div class="card card--flat stat"><span class="hud-stat__label">Punkte ${opp.name}</span><span class="stat__value num" data-count="${opp.lead.total_score}">0</span></div>`}
            <div class="card card--flat stat"><span class="hud-stat__label">Härtester Treffer</span><span class="stat__value num" data-count="${bestHit}">0</span></div>
            <div class="card card--flat stat"><span class="hud-stat__label">Größter Verlust</span><span class="stat__value num" data-count="${worstHit}">0</span></div>
          </div>

          ${rounds.length ? html`
            <div class="final__progress stack">
              <h2 class="h4 muted">HP-Verlauf</h2>
              ${lineChart([
                { p: team ? { user_id: 'side-me', name: `${me.name} (dein Team)` } : me.lead, pts: hist.me },
                { p: team ? { user_id: 'side-opp', name: opp.name } : opp.lead, pts: hist.opp },
              ], {
                meId: team ? null : meId, max, colors: team ? [me.color, opp.color] : HP_COLORS,
                label: 'HP-Verlauf über alle Runden',
                desc: `Liniendiagramm: Lebenspunkte beider ${team ? 'Teams' : 'Spieler'} nach jeder Runde`,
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
