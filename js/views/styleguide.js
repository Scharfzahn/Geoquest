// Copyright (C) 2026 CraftCode Studios
// SPDX-License-Identifier: AGPL-3.0-or-later
// Geoquest – Styleguide (#/styleguide): zeigt alle Komponenten des Design-Systems.

import { html, render, raw, $, $$, fmtNum, fmtMult } from '../ui/dom.js';
import { icon, ICON_NAMES } from '../ui/icons.js';
import { avatar } from '../ui/avatar.js';
import { toast } from '../ui/toast.js';
import { openDialog, confirmDialog } from '../ui/dialog.js';
import { hpBar, setHp, damage } from '../ui/hp.js';
import { animateScore, replayClass } from '../ui/motion.js';

export const title = 'Design-System';

const SECTIONS = [
  ['farben', 'Farben'], ['schrift', 'Schrift'], ['logo', 'Logo'], ['icons', 'Icons'],
  ['buttons', 'Buttons'], ['karten', 'Karten'], ['eingaben', 'Eingaben'], ['dialoge', 'Dialoge & Toasts'],
  ['avatare', 'Avatare'], ['fortschritt', 'Fortschritt'], ['runden', 'Runden & HUD'],
  ['punkte', 'Punkte-Balken'], ['hp', 'HP-Balken'], ['badges', 'Badges'], ['lader', 'Lade-Spinner'],
];

const COLORS = [
  ['Hintergrund tief', '--bg-deep'], ['Hintergrund', '--bg-base'], ['Erhöht', '--bg-raised'], ['Karte', '--bg-card'],
  ['Lila 300', '--purple-300'], ['Lila 500', '--purple-500'], ['Lila 700', '--purple-700'],
  ['Gelb 400', '--yellow-400'], ['Gelb 700', '--yellow-700'], ['Grün 400', '--green-400'], ['Grün 700', '--green-700'],
  ['Rot 500', '--red-500'], ['Orange 400', '--orange-400'], ['Blau 400', '--blue-400'],
  ['Text', '--text'], ['Text gedämpft', '--text-muted'],
];

const section = (id, name, intro, ...body) => html`
  <section class="sg-section stack stack--lg" id="sg-${id}" aria-labelledby="sg-${id}-h">
    <header>
      <h2 class="h2" id="sg-${id}-h">${name}</h2>
      ${intro ? html`<p class="muted">${intro}</p>` : ''}
    </header>
    ${body}
  </section>`;

const block = (label, ...body) => html`<div class="sg-block">${label ? html`<h3>${label}</h3>` : ''}${body}</div>`;

const roundBar = (states, compact = false) => html`
  <ol class="round-bar ${compact ? 'round-bar--compact' : ''}" aria-label="Runden">
    ${states.map(([state, pts], i) => html`
      <li class="round-bar__step is-${state}" ${raw(state === 'current' ? 'aria-current="step"' : '')}>
        <span class="round-bar__dot">${state === 'done' ? icon('check', { cls: 'icon--sm' }) : i + 1}</span>
        <span class="round-bar__pts">${pts == null ? '' : fmtNum(pts)}</span>
      </li>`)}
  </ol>`;

const scoreBar = (points, label, meta) => html`
  <div class="score-bar" data-points="${points}">
    <div class="score-bar__head"><span class="score-bar__points">0</span><span class="score-bar__max">/ 5.000 Punkte</span></div>
    <div class="score-bar__track"><div class="score-bar__fill"></div></div>
    <div class="score-bar__meta"><span>${label}</span><span>${meta}</span></div>
  </div>`;

function view() {
  return html`
  <div class="container page stack stack--lg">
    <header class="stack">
      <span class="eyebrow">Design-System</span>
      <h1 class="h1">Alles, was Geoquest <span class="accent">ausmacht</span></h1>
      <p class="lead">Farben, Schrift, Logo, Icons und alle Bausteine der Oberfläche – an einem Ort zum Anschauen und Ausprobieren.
        Tipp: Stell im Betriebssystem „Bewegung reduzieren“ ein, dann werden die Animationen ruhiger.</p>
    </header>

    <nav class="sg-nav" aria-label="Abschnitte">
      ${SECTIONS.map(([id, name]) => html`<button type="button" class="sg-chip" data-scroll="sg-${id}">${name}</button>`)}
    </nav>

    ${section('farben', 'Farben', 'Dunkles Lila-Blau als Bühne, Gelb und Grün für die wichtigen Knöpfe.',
      html`<div class="sg-swatches" id="sg-swatches">
        ${COLORS.map(([n, v]) => html`<div class="sg-swatch"><div class="sg-swatch__color" style="background:var(${v})"></div>
          <div class="sg-swatch__meta"><b>${n}</b><span data-var="${v}">${v}</span></div></div>`)}
      </div>`)}

    ${section('schrift', 'Schrift', 'Exo 2 (SIL OFL) – Überschriften, Buttons und Zahlen kursiv, Fließtext aufrecht. Selbst gehostet, es werden keine Daten an Google gesendet.',
      html`<div class="card sg-type">
        <p class="eyebrow">Überzeile</p>
        <p class="h-display">Geoquest</p>
        <h1 class="h1">Überschrift 1 – Entdecke die Welt</h1>
        <h2 class="h2">Überschrift 2 – Runde 3 von 5</h2>
        <h3 class="h3">Überschrift 3 – Dein Ergebnis</h3>
        <p class="lead">Einleitung: Lass dich irgendwo auf der Erde absetzen und finde heraus, wo du bist.</p>
        <p>Fließtext: Je näher dein Tipp am echten Ort liegt, desto mehr Punkte bekommst du – bis zu 5.000 pro Runde.
          Umlaute und Sonderzeichen: Ä Ö Ü ä ö ü ß € „Anführungszeichen“ – Zahlen: <span class="num">0123456789</span></p>
        <p class="muted">Gedämpfter Text für Nebensächliches.</p>
        <p class="small dim">Kleiner, blasser Text für Hinweise.</p>
      </div>`)}

    ${section('logo', 'Logo', 'Selbst gezeichnet: ein Pin auf der Weltkugel und die Wortmarke in Exo 2 ExtraBold Italic (in Pfade umgewandelt). Name und Logo sind nicht mitlizenziert (siehe NOTICE.md).',
      html`<div class="grid" style="--min:280px">
        <div class="sg-logo-panel"><img src="img/logo.svg" alt="Geoquest-Logo mit Wortmarke" width="290" height="64" style="width:min(300px,100%);height:auto"></div>
        <div class="sg-logo-panel"><img src="img/logo-mark.svg" alt="Geoquest-Logo, nur das Zeichen" width="96" height="96"></div>
        <div class="sg-logo-panel sg-light"><img src="img/logo.svg" alt="Geoquest-Logo auf lila Grund" width="290" height="64" style="width:min(300px,100%);height:auto"></div>
      </div>`)}

    ${section('icons', 'Icons', html`${ICON_NAMES.length} eigene Icons als SVG-Sprite (<code>img/icons.svg</code>). Die Farbe kommt über <code>currentColor</code>.`,
      html`<div class="sg-icons">${ICON_NAMES.map((n) => html`<div class="sg-icon">${icon(n)}<span>${n}</span></div>`)}</div>`,
      block('Größen & Farben', html`<div class="sg-row">
        ${icon('pin', { cls: 'icon--sm' })} ${icon('pin')} ${icon('pin', { cls: 'icon--lg' })} ${icon('pin', { cls: 'icon--xl' })}
        <span class="accent">${icon('trophy', { cls: 'icon--lg' })}</span>
        <span style="color:var(--green-400)">${icon('check', { cls: 'icon--lg' })}</span>
        <span style="color:var(--red-400)">${icon('heart', { cls: 'icon--lg' })}</span>
        <span style="color:var(--purple-300)">${icon('crown', { cls: 'icon--lg' })}</span>
      </div>`))}

    ${section('buttons', 'Buttons', 'Pillenform mit „Kante“ darunter. Beim Überfahren heben sie ab, beim Drücken sinken sie ein.',
      block('Varianten', html`<div class="sg-row">
        <button class="btn" type="button">${icon('play')} Spielen</button>
        <button class="btn btn--success" type="button">${icon('check')} Raten</button>
        <button class="btn btn--secondary" type="button">Sekundär</button>
        <button class="btn btn--ghost" type="button">Ghost</button>
        <button class="btn btn--danger" type="button">${icon('logout')} Aufgeben</button>
      </div>`),
      block('Größen', html`<div class="sg-row">
        <button class="btn btn--sm" type="button">Klein</button>
        <button class="btn" type="button">Normal</button>
        <button class="btn btn--lg" type="button">Groß</button>
      </div>`),
      block('Nur Icon', html`<div class="sg-row">
        <button class="btn btn--secondary btn--icon btn--round" type="button" aria-label="Vergrößern">${icon('zoom-in')}</button>
        <button class="btn btn--secondary btn--icon btn--round" type="button" aria-label="Verkleinern">${icon('zoom-out')}</button>
        <button class="btn btn--icon btn--round" type="button" aria-label="Kompass">${icon('compass')}</button>
        <button class="btn btn--ghost btn--icon btn--round" type="button" aria-label="Link kopieren" data-copy>${icon('copy')}</button>
        <button class="btn btn--ghost btn--icon btn--round" type="button" aria-label="Abmelden">${icon('logout')}</button>
      </div>`),
      block('Zustände', html`<div class="sg-row">
        <button class="btn" type="button" disabled>Deaktiviert</button>
        <button class="btn btn--success" type="button" data-loading><span>Zum Laden klicken</span></button>
        <button class="btn btn--ghost" type="button" disabled>Ghost aus</button>
      </div>`),
      block('Volle Breite', html`<div style="max-width:420px"><button class="btn btn--success btn--block btn--lg" type="button">${icon('flag')} Tipp abgeben</button></div>`))}

    ${section('karten', 'Karten', 'Abgerundet, leicht durchscheinend; anklickbare Karten schweben beim Überfahren.',
      html`<div class="grid" style="--min:250px">
        <div class="card"><h3 class="card__title">Normale Karte</h3><p class="card__text" style="margin-top:6px">Für Inhalte auf dem Verlauf-Hintergrund.</p></div>
        <div class="card card--solid"><h3 class="card__title">Feste Karte</h3><p class="card__text" style="margin-top:6px">Undurchsichtig, etwa für Menüs und Dialoge.</p></div>
        <div class="card card--accent"><h3 class="card__title">Hervorgehoben</h3><p style="margin-top:6px">Lila Verlauf mit goldenem Schimmer – für Aufrufe.</p>
          <div class="card__footer"><button class="btn btn--sm" type="button">${icon('play')} Los</button></div></div>
      </div>`,
      block('Anklickbar (Spielmodi)', html`<div class="grid" style="--min:250px">
        <a class="card card--interactive" href="#/styleguide" data-noop><span class="card__icon">${icon('pin', { cls: 'icon--lg' })}</span><h3 class="card__title">Solo</h3><p class="card__text" style="margin-top:6px">Allein auf Weltreise.</p></a>
        <a class="card card--interactive" href="#/styleguide" data-noop><span class="card__icon card__icon--yellow">${icon('group', { cls: 'icon--lg' })}</span><h3 class="card__title">Party</h3><p class="card__text" style="margin-top:6px">Gemeinsam mit Freunden.</p></a>
        <a class="card card--interactive" href="#/styleguide" data-noop><span class="card__icon card__icon--green">${icon('swords', { cls: 'icon--lg' })}</span><h3 class="card__title">Duell</h3><p class="card__text" style="margin-top:6px">Eins gegen eins um Lebenspunkte.</p></a>
      </div>`))}

    ${section('eingaben', 'Eingaben', 'Große Felder mit deutlichem Fokus-Ring, passend für Touch.',
      html`<div class="grid" style="--min:300px;--gap:var(--s-5)">
        <div class="field"><label class="field__label" for="sg-name">Anzeigename</label>
          <input class="input" id="sg-name" type="text" placeholder="z. B. Weltenbummler" autocomplete="off">
          <span class="field__hint">So sehen dich die anderen im Spiel.</span></div>
        <div class="field is-invalid"><label class="field__label" for="sg-bad">Raum-Code</label>
          <input class="input" id="sg-bad" type="text" value="AB1" aria-invalid="true" aria-describedby="sg-bad-e">
          <span class="field__error" id="sg-bad-e">${icon('alert', { cls: 'icon--sm' })} Der Code hat sechs Zeichen.</span></div>
        <div class="field"><label class="field__label" for="sg-search">Mit Icon</label>
          <div class="input-group">${icon('user')}<input class="input" id="sg-search" type="text" placeholder="Spieler suchen"></div></div>
        <div class="field"><label class="field__label" for="sg-sel">Karte</label>
          <select class="select" id="sg-sel"><option>Die ganze Welt</option><option>Europa</option><option>Deutschland</option></select></div>
        <div class="field"><label class="field__label" for="sg-code">Raum beitreten</label>
          <input class="input code-input" id="sg-code" type="text" maxlength="6" placeholder="ABC123" autocomplete="off" spellcheck="false"></div>
        <div class="field"><span class="field__label">Raum-Code (Anzeige)</span>
          <span class="code-display" aria-label="Raum-Code K7P2QX"><span>K</span><span>7</span><span>P</span><span>2</span><span>Q</span><span>X</span></span></div>
      </div>`,
      block('Schalter, Auswahl, Regler', html`<div class="stack" style="max-width:520px;--gap:var(--s-5)">
        <label class="switch"><input type="checkbox" role="switch" checked><span class="switch__track"></span><span>Bewegen erlaubt</span></label>
        <label class="switch"><input type="checkbox" role="switch"><span class="switch__track"></span><span>Zoomen erlaubt</span></label>
        <div class="segmented" role="radiogroup" aria-label="Spielmodus">
          <label><input type="radio" name="sg-mode" value="solo" checked><span>${icon('pin', { cls: 'icon--sm' })} Solo</span></label>
          <label><input type="radio" name="sg-mode" value="party"><span>${icon('group', { cls: 'icon--sm' })} Party</span></label>
          <label><input type="radio" name="sg-mode" value="duel"><span>${icon('swords', { cls: 'icon--sm' })} Duell</span></label>
        </div>
        <div class="field"><label class="field__label" for="sg-range">Zeitlimit: <span id="sg-range-v" class="num">120</span> Sekunden</label>
          <input class="range" id="sg-range" type="range" min="10" max="600" step="10" value="120"></div>
      </div>`))}

    ${section('dialoge', 'Dialoge & Toasts', 'Dialoge nutzen das native <dialog>: Esc schließt, der Fokus bleibt im Dialog.',
      block('Dialoge', html`<div class="sg-row">
        <button class="btn btn--secondary" type="button" data-dialog="info">Hinweis öffnen</button>
        <button class="btn btn--secondary" type="button" data-dialog="confirm">Bestätigen</button>
        <button class="btn btn--danger" type="button" data-dialog="danger">${icon('logout')} Aufgeben?</button>
      </div>`),
      block('Toasts', html`<div class="sg-row">
        <button class="btn btn--sm btn--success" type="button" data-toast="success">Erfolg</button>
        <button class="btn btn--sm btn--secondary" type="button" data-toast="info">Info</button>
        <button class="btn btn--sm" type="button" data-toast="warning">Warnung</button>
        <button class="btn btn--sm btn--danger" type="button" data-toast="error">Fehler</button>
      </div>`))}

    ${section('avatare', 'Avatare', 'Initialen auf einem Farbverlauf, der aus dem Namen entsteht – oder ein Profilbild.',
      block('Größen', html`<div class="sg-row">
        ${avatar({ name: 'Noah K', size: 'sm' })} ${avatar({ name: 'Noah K' })} ${avatar({ name: 'Noah K', size: 'lg' })} ${avatar({ name: 'Noah K', size: 'xl' })}
      </div>`),
      block('Rahmen & Status', html`<div class="sg-row">
        ${avatar({ name: 'Mia', size: 'lg', ring: 'yellow', status: 'host' })}
        ${avatar({ name: 'Ben', size: 'lg', ring: 'green', status: 'online' })}
        ${avatar({ name: 'Lea', size: 'lg', ring: 'red' })}
        ${avatar({ name: 'Tom', size: 'lg', status: 'offline' })}
      </div>`),
      block('Gruppe & Spieler', html`<div class="sg-row">
        <span class="avatar-group">${['Mia', 'Ben', 'Lea', 'Tom', 'Finn'].map((n) => avatar({ name: n }))}</span>
        <span class="player">${avatar({ name: 'Mia Meier', ring: 'yellow', status: 'host' })}<span><span class="player__name">Mia Meier</span><br><span class="player__meta">Gastgeberin · 12.480 Punkte</span></span></span>
      </div>`))}

    ${section('fortschritt', 'Fortschrittsbalken', 'Für Füllstände, Warten und den Countdown nach dem ersten Tipp.',
      html`<div class="stack" style="max-width:640px">
        <div class="progress" role="progressbar" aria-label="Lila" aria-valuenow="65" aria-valuemin="0" aria-valuemax="100" style="--value:.65"><div class="progress__fill"></div></div>
        <div class="progress progress--yellow" role="progressbar" aria-label="Gelb" aria-valuenow="40" aria-valuemin="0" aria-valuemax="100" style="--value:.4"><div class="progress__fill"></div></div>
        <div class="progress progress--green progress--striped" role="progressbar" aria-label="Grün gestreift" aria-valuenow="80" aria-valuemin="0" aria-valuemax="100" style="--value:.8"><div class="progress__fill"></div></div>
        <div class="progress progress--indeterminate" role="progressbar" aria-label="Lädt"><div class="progress__fill"></div></div>
      </div>`,
      block('Countdown (15 Sekunden)', html`<div class="stack" style="max-width:640px">
        <div class="progress progress--countdown" id="sg-countdown" style="--duration:15s" role="progressbar" aria-label="Countdown"><div class="progress__fill"></div></div>
        <div><button class="btn btn--sm btn--secondary" type="button" data-replay-countdown>Neu starten</button></div>
      </div>`))}

    ${section('runden', 'Rundenleiste & Spiel-Anzeigen', 'Fertige Runden werden grün, die aktuelle pulsiert gelb.',
      html`<div class="card stack stack--lg">
        ${roundBar([['done', 4812], ['done', 3290], ['current', null], ['todo', null], ['todo', null]])}
        <hr>
        ${roundBar([['done', 5000], ['done', 4120], ['done', 2230], ['done', 4999], ['done', 150]])}
        <hr>
        ${roundBar([['done'], ['current'], ['todo'], ['todo'], ['todo'], ['todo'], ['todo'], ['todo']], true)}
      </div>`,
      block('HUD', html`<div class="hud">
        <div class="hud-stat"><span class="hud-stat__label">Runde</span><span class="hud-stat__value">3 / 5</span></div>
        <div class="hud-stat"><span class="hud-stat__label">Punkte</span><span class="hud-stat__value">8.102</span></div>
        <span class="timer">${icon('clock')} <span>1:42</span></span>
        <span class="timer is-urgent">${icon('clock')} <span>0:07</span></span>
      </div>`))}

    ${section('punkte', 'Punkte-Balken', 'Der Balken füllt sich, die Zahl zählt hoch (wie auf dem Ergebnis-Bildschirm).',
      html`<div class="card stack stack--lg" id="sg-scores">
        ${scoreBar(5000, 'Volltreffer!', 'Entfernung: 12 m')}
        ${scoreBar(3842, 'Ganz gut', 'Entfernung: 1.250 km')}
        ${scoreBar(412, 'Daneben …', 'Entfernung: 9.870 km')}
        <div><button class="btn btn--secondary btn--sm" type="button" data-replay-scores>${icon('play')} Nochmal abspielen</button></div>
      </div>`)}

    ${section('hp', 'HP-Balken (Duell)', 'Nach einem Treffer sinkt der Balken sofort; das helle Geister-Segment bleibt kurz stehen und zieht dann langsam nach.',
      html`<div class="card stack stack--lg" id="sg-duel">
        <div class="duel-hud">
          <div class="stack stack--sm">
            <span class="player">${avatar({ name: 'Du', ring: 'green', size: 'sm' })}<span class="player__name">Du</span></span>
            ${hpBar({ name: '', side: 'left', id: 'sg-hp-a' })}
          </div>
          <div class="mult-badge" id="sg-mult" data-level="1"><span class="mult-badge__label">Schaden</span><span class="mult-badge__value">${fmtMult(1)}</span></div>
          <div class="stack stack--sm" style="justify-items:end">
            <span class="player">${avatar({ name: 'Gegner', ring: 'red', size: 'sm' })}<span class="player__name">Gegner</span></span>
            ${hpBar({ name: '', side: 'right', id: 'sg-hp-b' })}
          </div>
        </div>
        <div class="sg-row">
          <button class="btn btn--sm btn--danger" type="button" data-hit="800" data-mult="1">Runde 1–2 · −800 (×1)</button>
          <button class="btn btn--sm btn--danger" type="button" data-hit="1200" data-mult="1.5">Runde 3–4 · −1.200 (×1,5)</button>
          <button class="btn btn--sm btn--danger" type="button" data-hit="1800" data-mult="2">Runde 5–6 · −1.800 (×2)</button>
          <button class="btn btn--sm btn--danger" type="button" data-hit="2400" data-mult="2.5">Runde 7+ · −2.400 (×2,5)</button>
          <button class="btn btn--sm btn--ghost" type="button" data-hp-reset>Zurücksetzen</button>
        </div>
        <p class="sg-note">Unter 45 % färbt sich der Balken gelb, unter 20 % rot und pulsiert. Die Treffer gehen auf den Gegner (rechts); „Du“ bekommt jeden zweiten Treffer.</p>
      </div>`)}

    ${section('badges', 'Badges & Multiplikator', null,
      block('Badges', html`<div class="sg-row">
        <span class="badge">Neutral</span><span class="badge badge--purple">${icon('group', { cls: 'icon--sm' })} 4 Spieler</span>
        <span class="badge badge--yellow">${icon('crown', { cls: 'icon--sm' })} Gastgeber</span>
        <span class="badge badge--green">${icon('check', { cls: 'icon--sm' })} Bereit</span>
        <span class="badge badge--red">${icon('clock', { cls: 'icon--sm' })} Zeit abgelaufen</span>
      </div>`),
      block('Schadens-Multiplikator (klicken = Animation)', html`<div class="sg-row" id="sg-mults">
        ${[[1, 1], [1.5, 2], [2, 3], [2.5, 4]].map(([m, l]) => html`
          <button type="button" class="mult-badge" data-level="${l}" style="cursor:pointer;color:inherit;font:inherit" aria-label="Multiplikator ${fmtMult(m)}">
            <span class="mult-badge__label">Schaden</span><span class="mult-badge__value">${fmtMult(m)}</span></button>`)}
      </div>`))}

    ${section('lader', 'Lade-Spinner', 'Bei „Bewegung reduzieren“ drehen sie sich nicht, sondern pulsieren sanft.',
      html`<div class="sg-row">
        <span class="spinner spinner--sm" role="status" aria-label="Lädt"></span>
        <span class="spinner" role="status" aria-label="Lädt"></span>
        <span class="spinner spinner--lg spinner--purple" role="status" aria-label="Lädt"></span>
        <div class="pin-loader" role="status" aria-label="Lädt"><span class="pin-loader__pin">${icon('pin')}</span><span class="pin-loader__shadow"></span></div>
      </div>
      <div class="loader card"><span class="spinner"></span><span>Wir suchen einen Ort mit Street View …</span></div>`)}
  </div>`;
}

export function mount(root) {
  render(root, view());

  // echte Farbwerte der Tokens anzeigen
  const cs = getComputedStyle(document.documentElement);
  $$('[data-var]', root).forEach((n) => { n.textContent = cs.getPropertyValue(n.dataset.var).trim(); });

  const on = (e) => {
    const t = e.target;

    const scroll = t.closest('[data-scroll]');
    if (scroll) { document.getElementById(scroll.dataset.scroll)?.scrollIntoView({ behavior: 'smooth', block: 'start' }); return; }

    if (t.closest('[data-noop]')) { e.preventDefault(); return; }

    const loading = t.closest('[data-loading]');
    if (loading) {
      loading.classList.add('is-loading');
      setTimeout(() => loading.classList.remove('is-loading'), 2200);
      return;
    }

    if (t.closest('[data-copy]')) {
      navigator.clipboard?.writeText('https://scharfzahn.github.io/Geoquest/#/lobby/K7P2QX').catch(() => {});
      toast('Der Einladungslink liegt in der Zwischenablage.', { type: 'success', title: 'Kopiert' });
      return;
    }

    const tbtn = t.closest('[data-toast]');
    if (tbtn) {
      const type = tbtn.dataset.toast;
      const msg = {
        success: ['Tipp abgegeben.', 'Gespeichert'],
        info: ['Anna ist dem Raum beigetreten.', 'Neuer Spieler'],
        warning: ['Noch 10 Sekunden für deinen Tipp.', 'Gleich vorbei'],
        error: ['Die Verbindung wurde unterbrochen. Wir versuchen es erneut.', 'Verbindungsfehler'],
      }[type];
      toast(msg[0], { type, title: msg[1], duration: type === 'error' ? 8000 : 5000 });
      return;
    }

    const d = t.closest('[data-dialog]');
    if (d) {
      const kind = d.dataset.dialog;
      if (kind === 'info') {
        openDialog({
          title: 'Willkommen bei Geoquest',
          body: html`<p>Du wirst gleich irgendwo auf der Erde abgesetzt. Setze deinen Tipp auf der Karte – je näher, desto mehr Punkte.</p>`,
          actions: [{ label: 'Alles klar', value: true, variant: 'success' }],
        });
      } else if (kind === 'confirm') {
        confirmDialog({ title: 'Raum verlassen?', message: 'Du kannst jederzeit über den Code wieder beitreten.', confirmLabel: 'Verlassen' })
          .then((ok) => toast(ok ? 'Du hast den Raum verlassen.' : 'Du bleibst im Raum.', { type: ok ? 'info' : 'success' }));
      } else {
        confirmDialog({ title: 'Wirklich aufgeben?', message: 'Im Duell zählt das als Niederlage. Das lässt sich nicht rückgängig machen.', confirmLabel: 'Aufgeben', danger: true })
          .then((ok) => ok && toast('Du hast aufgegeben.', { type: 'error' }));
      }
      return;
    }

    if (t.closest('[data-replay-countdown]')) {
      const bar = $('#sg-countdown', root);
      const fill = $('.progress__fill', bar);
      fill.style.animation = 'none'; void fill.offsetWidth; fill.style.animation = '';
      return;
    }

    if (t.closest('[data-replay-scores]')) { playScores(root); return; }

    const hit = t.closest('[data-hit]');
    if (hit) { duelHit(root, Number(hit.dataset.hit), Number(hit.dataset.mult)); return; }
    if (t.closest('[data-hp-reset]')) { duelReset(root); return; }

    const mult = t.closest('#sg-mults .mult-badge');
    if (mult) { replayClass(mult, 'is-pop'); }
  };
  root.addEventListener('click', on);

  const range = $('#sg-range', root);
  const syncRange = () => {
    $('#sg-range-v', root).textContent = range.value;
    range.style.setProperty('--pct', ((range.value - range.min) / (range.max - range.min)) * 100 + '%');
  };
  range.addEventListener('input', syncRange);
  syncRange();

  const code = $('#sg-code', root);
  code.addEventListener('input', () => { code.value = code.value.toUpperCase().replace(/[^A-Z0-9]/g, ''); });

  // Punkte-Balken starten, sobald sichtbar
  const io = 'IntersectionObserver' in window
    ? new IntersectionObserver((entries) => {
      entries.forEach((en) => { if (en.isIntersecting) { playScores(root); io.disconnect(); } });
    }, { threshold: 0.4 })
    : null;
  const scores = $('#sg-scores', root);
  if (io) io.observe(scores); else playScores(root);

  return () => { root.removeEventListener('click', on); io?.disconnect(); };
}

function playScores(root) {
  $$('#sg-scores .score-bar', root).forEach((bar, i) => {
    setTimeout(() => animateScore(bar, Number(bar.dataset.points)), i * 250);
  });
}

let hitCount = 0;
function duelHit(root, amount, mult) {
  const a = $('#sg-hp-a', root);
  const b = $('#sg-hp-b', root);
  const badge = $('#sg-mult', root);
  badge.dataset.level = String({ 1: 1, 1.5: 2, 2: 3, 2.5: 4 }[mult] ?? 1);
  $('.mult-badge__value', badge).textContent = fmtMult(mult);
  replayClass(badge, 'is-pop');
  hitCount += 1;
  damage(b, amount);
  if (hitCount % 2 === 0) damage(a, Math.round(amount / 2));
}
function duelReset(root) {
  hitCount = 0;
  setHp($('#sg-hp-a', root), 6000);
  setHp($('#sg-hp-b', root), 6000);
  const badge = $('#sg-mult', root);
  badge.dataset.level = '1';
  $('.mult-badge__value', badge).textContent = fmtMult(1);
}
