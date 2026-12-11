# Bestandteile von Dritten

Diese Dateien gehören nicht zum Geoquest-Quellcode (AGPL-3.0-or-later), sondern behalten ihre eigene Lizenz.
Die Lizenztexte liegen jeweils neben den Dateien und sind unten vollständig wiedergegeben.

## Exo 2 (Schrift)

- Dateien: `fonts/exo-2-*.woff2` (Variable Font, normal und kursiv, Teilmengen latin und latin-ext)
- Version: @fontsource-variable/exo-2 5.3.0 (Quelle: https://github.com/googlefonts/Exo-2.0)
- Lizenz: SIL Open Font License 1.1 (OFL-1.1), Lizenztext auch in `fonts/OFL.txt`
- Link: https://fontsource.org/fonts/exo-2

```text
Copyright 2013 The Exo 2 Project Authors (https://github.com/googlefonts/Exo-2.0) Exo2-Italic[wght].ttf: Copyright 2013 The Exo 2 Project Authors (https://github.com/googlefonts/Exo-2.0)

This Font Software is licensed under the SIL Open Font License, Version 1.1.
This license is copied below, and is also available with a FAQ at:
http://scripts.sil.org/OFL


-----------------------------------------------------------
SIL OPEN FONT LICENSE Version 1.1 - 26 February 2007
-----------------------------------------------------------

PREAMBLE
The goals of the Open Font License (OFL) are to stimulate worldwide
development of collaborative font projects, to support the font creation
efforts of academic and linguistic communities, and to provide a free and
open framework in which fonts may be shared and improved in partnership
with others.

The OFL allows the licensed fonts to be used, studied, modified and
redistributed freely as long as they are not sold by themselves. The
fonts, including any derivative works, can be bundled, embedded,
redistributed and/or sold with any software provided that any reserved
names are not used by derivative works. The fonts and derivatives,
however, cannot be released under any other type of license. The
requirement for fonts to remain under this license does not apply
to any document created using the fonts or their derivatives.

DEFINITIONS
"Font Software" refers to the set of files released by the Copyright
Holder(s) under this license and clearly marked as such. This may
include source files, build scripts and documentation.

"Reserved Font Name" refers to any names specified as such after the
copyright statement(s).

"Original Version" refers to the collection of Font Software components as
distributed by the Copyright Holder(s).

"Modified Version" refers to any derivative made by adding to, deleting,
or substituting -- in part or in whole -- any of the components of the
Original Version, by changing formats or by porting the Font Software to a
new environment.

"Author" refers to any designer, engineer, programmer, technical
writer or other person who contributed to the Font Software.

PERMISSION & CONDITIONS
Permission is hereby granted, free of charge, to any person obtaining
a copy of the Font Software, to use, study, copy, merge, embed, modify,
redistribute, and sell modified and unmodified copies of the Font
Software, subject to the following conditions:

1) Neither the Font Software nor any of its individual components,
in Original or Modified Versions, may be sold by itself.

2) Original or Modified Versions of the Font Software may be bundled,
redistributed and/or sold with any software, provided that each copy
contains the above copyright notice and this license. These can be
included either as stand-alone text files, human-readable headers or
in the appropriate machine-readable metadata fields within text or
binary files as long as those fields can be easily viewed by the user.

3) No Modified Version of the Font Software may use the Reserved Font
Name(s) unless explicit written permission is granted by the corresponding
Copyright Holder. This restriction only applies to the primary font name as
presented to the users.

4) The name(s) of the Copyright Holder(s) or the Author(s) of the Font
Software shall not be used to promote, endorse or advertise any
Modified Version, except to acknowledge the contribution(s) of the
Copyright Holder(s) and the Author(s) or with their explicit written
permission.

5) The Font Software, modified or unmodified, in part or in whole,
must be distributed entirely under this license, and must not be
distributed under any other license. The requirement for fonts to
remain under this license does not apply to any document created
using the Font Software.

TERMINATION
This license becomes null and void if any of the above conditions are
not met.

DISCLAIMER
THE FONT SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND,
EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO ANY WARRANTIES OF
MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT
OF COPYRIGHT, PATENT, TRADEMARK, OR OTHER RIGHT. IN NO EVENT SHALL THE
COPYRIGHT HOLDER BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY,
INCLUDING ANY GENERAL, SPECIAL, INDIRECT, INCIDENTAL, OR CONSEQUENTIAL
DAMAGES, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING
FROM, OUT OF THE USE OR INABILITY TO USE THE FONT SOFTWARE OR FROM
OTHER DEALINGS IN THE FONT SOFTWARE.
```

## Supabase JavaScript Client

- Datei: `vendor/supabase.js` (UMD-Build, unverändert)
- Version: @supabase/supabase-js 2.120.0
- Lizenz: MIT, Lizenztext auch in `vendor/supabase-js.LICENSE`
- Link: https://github.com/supabase/supabase-js

```text
MIT License

Copyright (c) 2020 Supabase

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

## Google Maps / Street View

Wird (ab Frontend 3) über die offiziellen Google-APIs eingebunden und unterliegt den Nutzungsbedingungen von Google.
Es liegt kein Google-Code im Repository.

## Twitch-Glyphe und Schulplaner-Logo (Anmelde-Knöpfe)

- `img/icons.svg` (Symbol `i-twitch`): Pfad der Twitch-Glyphe aus Simple Icons (CC0 1.0). Die Marke „Twitch“ gehört Twitch Interactive, Inc.
  und wird nur auf dem Knopf „Mit Twitch anmelden“ verwendet.
- `img/schulplaner.svg`: Logo des Schulplaners (eigenes Projekt, `Scharfzahn/Schulplaner-`), nur auf dem Knopf „Mit Schulplaner anmelden“.


## Natural Earth (Ländergrenzen für die Länderregel im Geo-Bingo)

- `js/data/countries.json` und `js/countries.js`: vereinfachte Auszüge aus „Natural Earth 1:50m Admin 0 – Countries“
  (https://www.naturalearthdata.com/), **gemeinfrei (Public Domain)**, keine Namensnennung nötig. Erzeugt mit `tools/build-countries.py`
  (Grenzen auf ≈ 2 km vereinfacht, deshalb sind sehr kleine Staaten wie Monaco und der Vatikan nicht eigens erkennbar).
