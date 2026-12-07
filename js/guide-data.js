// Copyright (C) 2026 CraftCode Studios
// SPDX-License-Identifier: AGPL-3.0-or-later
// Geoquest – Inhalte der Lern-Seite (#/lernen). Nur Hinweise, bei denen wir uns sicher sind; lieber weniger als falsch.
//
// Bilder: Datei nach img/guide/ legen (schmal, ~440 px breit, JPG) und hier mit `img` eintragen:
//   { src: 'img/guide/xx-name.jpg', alt: 'Beschreibung für Screenreader', caption: 'Bildunterschrift', credit: 'Foto: … · Lizenz …' }
// `credit` ist Pflicht (Urheber + Lizenz, z. B. „Foto: Max Muster, CC BY-SA 4.0, Wikimedia Commons“).
// Fremde Bilder nie direkt von anderen Seiten einbinden (DSGVO), immer selbst hosten; Fremdlizenzen zusätzlich in THIRD_PARTY.md.

/** Grundlagen: gelten weltweit. `svg` = Name einer eigenen Skizze aus views/guide.js. */
export const BASICS = [
  {
    id: 'sonne',
    title: 'Sonne und Schatten',
    icon: 'compass',
    svg: 'sun',
    points: [
      'Nordhalbkugel (z. B. Europa, USA): Mittags steht die Sonne im **Süden**, Schatten fallen nach **Norden**.',
      'Südhalbkugel (z. B. Australien, Südafrika, Argentinien): genau andersrum – Mittagssonne im **Norden**.',
      'Nahe am Äquator (Tropen) steht die Sonne mittags fast senkrecht – kurze Schatten helfen dort wenig.',
      'So geht’s im Spiel: Kompass oben links zeigt Norden. Dreh dich, bis du die Sonne oder die Schatten siehst, und vergleiche.',
    ],
  },
  {
    id: 'fahrseite',
    title: 'Auf welcher Seite wird gefahren?',
    icon: 'map',
    points: [
      'Die meisten Länder fahren **rechts**.',
      '**Links** fahren u. a.: Vereinigtes Königreich, Irland, Malta, Zypern, Japan, Indien, Thailand, Malaysia, Indonesien, Australien, Neuseeland, Südafrika, Kenia.',
      'Erkennen: Auf welcher Straßenseite parken die Autos, wo stehen die Leitpfosten, welche Seite hat die Mittellinie?',
    ],
  },
  {
    id: 'schrift',
    title: 'Schrift und Sonderzeichen',
    icon: 'info',
    points: [
      '**Kyrillisch** (Я, Ж, Д): Russland, Ukraine, Bulgarien, Serbien u. a. **Griechisch** (Ω, Λ, Σ): Griechenland, Zypern.',
      '**Thai** (runde Schlaufen): Thailand. **Hangul** (Kreise und Striche in Blöcken): Südkorea. **Japanisch**: Japan.',
      'Sonderzeichen auf Schildern: **ß** Deutschland · **ł** Polen · **ő / ű** Ungarn · **ø / æ** Dänemark, Norwegen · **å** Skandinavien · **ñ** Spanisch.',
    ],
  },
  {
    id: 'domains',
    title: 'Internet-Adressen auf Schildern',
    icon: 'link',
    points: [
      'Werbung, Lieferwagen und Läden verraten oft das Land über die Endung: **.de** Deutschland, **.at** Österreich, **.ch** Schweiz, **.fr** Frankreich, **.nl** Niederlande, **.pl** Polen, **.it** Italien, **.es** Spanien, **.br** Brasilien, **.jp** Japan, **.au** Australien.',
    ],
  },
  {
    id: 'kennzeichen',
    title: 'Nummernschilder',
    icon: 'flag',
    points: [
      'In der EU haben Kennzeichen meist einen **blauen Streifen links**.',
      '**Gelbe** Kennzeichen: Niederlande und Luxemburg (vorne und hinten), Vereinigtes Königreich (nur hinten).',
      'Google macht Kennzeichen unscharf – Farbe und Form erkennt man aber oft noch.',
    ],
  },
  {
    id: 'linien',
    title: 'Straßenmarkierungen',
    icon: 'map',
    points: [
      '**Gelbe Mittellinie**: USA, Kanada und viele Länder in Amerika, in Europa z. B. Norwegen.',
      'In den meisten europäischen Ländern ist die Mittellinie **weiß** – z. B. Schweden (gut, um es von Norwegen zu unterscheiden).',
    ],
  },
  {
    id: 'strom',
    title: 'Strommasten',
    icon: 'info',
    points: [
      'Sieht man oben **gar keine Kabel**, liegen die Leitungen oft unter der Erde – typisch für Deutschland und die Niederlande.',
      '**Holzmasten**: typisch für Nordamerika, das Vereinigte Königreich, Irland und Skandinavien. In den USA und Kanada hängen oft graue **Trafo-Tonnen** oben dran.',
      '**Betonmasten mit vielen Kabeln**: typisch für viele Länder in Asien und Lateinamerika, z. B. Japan und Thailand.',
    ],
  },
  {
    id: 'auto',
    title: 'Das Google-Auto',
    icon: 'map',
    points: [
      '**Schau nach unten!** Oft sieht man Teile des Google-Autos: Farbe der Motorhaube, Dachträger, Antennen. In manchen Ländern sieht das Auto ganz eigen aus.',
      'Beispiel **Kenia**: Am Google-Auto sieht man oft einen **Schnorchel** (hochgezogenes Luftansaugrohr).',
      'Die **Bildqualität** verrät die Kamera-Generation: Generation 4 (neueste) ist sehr scharf und farbig, Generation 3 ist die häufigste, Generation 2 (älteste noch zu sehen) wirkt unscharf und blass.',
      'Unten im Bild ist oft ein **verwischter Fleck** – dort hat Google das Auto bzw. die Kamerahalterung unkenntlich gemacht.',
    ],
  },
  {
    id: 'leitpfosten',
    title: 'Leitpfosten (Poller am Straßenrand)',
    icon: 'pin',
    points: [
      'Die weißen Pfosten am Straßenrand sehen in fast jedem Land anders aus – Form, Farbe des Bandes und Reflektor verraten viel.',
      'Beispiel Deutschland: weiß, oben **schräges schwarzes Band** mit länglichem Reflektor. Mehr Länder folgen, sobald wir Fotos haben.',
    ],
    img: { src: 'img/guide/de-leitpfosten.jpg', alt: 'Deutscher Leitpfosten: weißer Pfosten mit schrägem schwarzem Band und länglichem Reflektor', caption: 'Leitpfosten in Deutschland', credit: 'Foto: Wikimedia Commons (Urheber und Lizenz werden nachgetragen)' },
  },
];

/**
 * Länder-Steckbriefe. `drive`: 'rechts' | 'links'. `facts`: kurze Erkennungsmerkmale (Markdown-light: **fett**).
 * `img`: optional wie oben.
 */
export const COUNTRIES = [
  {
    code: 'DE', name: 'Deutschland', region: 'Europa', drive: 'rechts', tld: '.de', lang: 'Deutsch',
    facts: ['Leitpfosten weiß mit **schrägem schwarzem Band** und Reflektor', 'Ortsschilder **gelb**', 'Autobahnschilder **blau**, Bundesstraßen **gelb**', 'Kennzeichen weiß mit blauem EU-Streifen', 'Mittellinien weiß', 'In Orten kaum Strommasten (Kabel in der Erde)'],
    img: { src: 'img/guide/de-leitpfosten.jpg', alt: 'Deutscher Leitpfosten', caption: 'Leitpfosten', credit: 'Foto: Wikimedia Commons (Urheber und Lizenz werden nachgetragen)' },
  },
  {
    code: 'AT', name: 'Österreich', region: 'Europa', drive: 'rechts', tld: '.at', lang: 'Deutsch',
    facts: ['Kennzeichen mit **rot-weiß-roten Streifen** oben und unten', 'Berge und Alpendörfer, aber Sprache wie in Deutschland – auf Kennzeichen und .at achten'],
  },
  {
    code: 'CH', name: 'Schweiz', region: 'Europa', drive: 'rechts', tld: '.ch', lang: 'Deutsch, Französisch, Italienisch, Rätoromanisch',
    facts: ['Autobahnschilder **grün**, Hauptstraßen **blau** (andersrum als in Deutschland)', 'Kennzeichen weiß mit Wappen, **kein** EU-Streifen'],
  },
  {
    code: 'FR', name: 'Frankreich', region: 'Europa', drive: 'rechts', tld: '.fr', lang: 'Französisch',
    facts: ['Kennzeichen mit blauem Streifen **links und rechts** (rechts Region und Département-Nummer)'],
  },
  {
    code: 'NL', name: 'Niederlande', region: 'Europa', drive: 'rechts', tld: '.nl', lang: 'Niederländisch',
    facts: ['**Gelbe** Kennzeichen', 'Sehr flach, viele **rote Radwege**', 'Häuser oft aus dunkelrotem Backstein', 'Fast **keine Strommasten** (Kabel in der Erde)'],
  },
  {
    code: 'PL', name: 'Polen', region: 'Europa', drive: 'rechts', tld: '.pl', lang: 'Polnisch',
    facts: ['Buchstaben **ł, ą, ę, ś, ź, ż** auf Schildern', 'Kennzeichen weiß mit EU-Streifen'],
  },
  {
    code: 'NO', name: 'Norwegen', region: 'Europa', drive: 'rechts', tld: '.no', lang: 'Norwegisch',
    facts: ['**Gelbe Mittellinie**', 'Buchstaben **ø, æ, å**'],
  },
  {
    code: 'SE', name: 'Schweden', region: 'Europa', drive: 'rechts', tld: '.se', lang: 'Schwedisch',
    facts: ['**Weiße** Mittellinie (anders als Norwegen)', 'Buchstaben **å, ä, ö**'],
  },
  {
    code: 'GB', name: 'Vereinigtes Königreich', region: 'Europa', drive: 'links', tld: '.uk', lang: 'Englisch',
    facts: ['**Linksverkehr**', 'Kennzeichen vorne **weiß**, hinten **gelb**', 'Entfernungen in **Meilen**'],
  },
  {
    code: 'IE', name: 'Irland', region: 'Europa', drive: 'links', tld: '.ie', lang: 'Englisch, Irisch',
    facts: ['**Linksverkehr**, aber Entfernungen in **km** (anders als UK)', 'Schilder oft **zweisprachig** Irisch/Englisch'],
  },
  {
    code: 'RU', name: 'Russland', region: 'Europa / Asien', drive: 'rechts', tld: '.ru', lang: 'Russisch',
    facts: ['**Kyrillische** Schrift', 'Riesiges Land – Landschaft allein hilft wenig'],
  },
  {
    code: 'US', name: 'USA', region: 'Nordamerika', drive: 'rechts', tld: '.us / .com', lang: 'Englisch',
    facts: ['**Gelbe Mittellinie**', 'Entfernungen und Tempo in **Meilen**', 'Breite Straßen, **Holz-Strommasten**, oft mit grauen **Trafo-Tonnen**'],
  },
  {
    code: 'CA', name: 'Kanada', region: 'Nordamerika', drive: 'rechts', tld: '.ca', lang: 'Englisch, Französisch',
    facts: ['**Gelbe Mittellinie** wie in den USA, aber Entfernungen in **km**', 'In Québec Schilder auf Französisch', 'Holz-Strommasten wie in den USA'],
  },
  {
    code: 'BR', name: 'Brasilien', region: 'Südamerika', drive: 'rechts', tld: '.br', lang: 'Portugiesisch',
    facts: ['**Portugiesisch** (ã, ç) – nicht Spanisch wie die Nachbarländer', 'Liegt fast ganz auf der Südhalbkugel: Mittagssonne meist im **Norden**'],
  },
  {
    code: 'JP', name: 'Japan', region: 'Asien', drive: 'links', tld: '.jp', lang: 'Japanisch',
    facts: ['**Linksverkehr**', '**Japanische** Schrift', 'Kleinwagen („Kei-Cars“) mit **gelben** Kennzeichen', '**Betonmasten** mit vielen Kabeln; Abspannseile oft mit **gelb-schwarz gestreifter** Schutzhülle'],
  },
  {
    code: 'TH', name: 'Thailand', region: 'Asien', drive: 'links', tld: '.th', lang: 'Thai',
    facts: ['**Linksverkehr**', '**Thai-Schrift** mit runden Schlaufen', '**Betonmasten** mit dicken Kabelbündeln'],
  },
  {
    code: 'AU', name: 'Australien', region: 'Ozeanien', drive: 'links', tld: '.au', lang: 'Englisch',
    facts: ['**Linksverkehr**', 'Südhalbkugel: Mittagssonne im **Norden**', 'Im Outback **rote Erde**'],
  },
  {
    code: 'NZ', name: 'Neuseeland', region: 'Ozeanien', drive: 'links', tld: '.nz', lang: 'Englisch, Māori',
    facts: ['**Linksverkehr**', 'Südhalbkugel: Mittagssonne im **Norden**', 'Sehr grün und hügelig'],
  },
  {
    code: 'KE', name: 'Kenia', region: 'Afrika', drive: 'links', tld: '.ke', lang: 'Englisch, Swahili',
    facts: ['**Linksverkehr**', 'Am Google-Auto oft ein **Schnorchel** sichtbar (nach unten schauen)', 'Liegt am Äquator: Sonne mittags fast senkrecht'],
  },
  {
    code: 'ZA', name: 'Südafrika', region: 'Afrika', drive: 'links', tld: '.za', lang: 'Englisch, Afrikaans u. a.',
    facts: ['**Linksverkehr**', 'Südhalbkugel: Mittagssonne im **Norden**'],
  },
];
