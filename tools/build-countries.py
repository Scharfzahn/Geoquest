#!/usr/bin/env python3
# Copyright (C) 2026 CraftCode Studios
# SPDX-License-Identifier: AGPL-3.0-or-later
"""Baut js/data/countries.json (Ländergrenzen) und js/countries.js (Namenliste) aus Natural Earth.

Quelle: Natural Earth 1:50m „Admin 0 – Countries“ (gemeinfrei), z. B.
  https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson/ne_50m_admin_0_countries.geojson
Aufruf:  python3 tools/build-countries.py ne_50m_admin_0_countries.geojson
Grenzen werden vereinfacht (≈ 2 km) und auf 0,01° gerundet, Ringe als Differenzen gespeichert.
"""
import json, math, sys

TOL = 0.02          # Vereinfachung in Grad
MIN_SPAN = 0.12     # kleinere Inseln fallen weg (außer sie sind alles, was das Land hat)
FIX = {'Norway': 'NO', 'France': 'FR', 'Kosovo': 'XK', 'N. Cyprus': 'CY', 'Somaliland': 'SO'}
CONT = {'Europe': 'EU', 'Asia': 'AS', 'Africa': 'AF', 'North America': 'NA', 'South America': 'SA', 'Oceania': 'OC'}


def dp(pts, tol):
    if len(pts) < 3:
        return pts
    keep = [False] * len(pts)
    keep[0] = keep[-1] = True
    stack = [(0, len(pts) - 1)]
    while stack:
        a, b = stack.pop()
        ax, ay = pts[a]; bx, by = pts[b]
        dx, dy = bx - ax, by - ay
        L = dx * dx + dy * dy
        best, idx = -1, -1
        for i in range(a + 1, b):
            px, py = pts[i]
            if L == 0:
                d = math.hypot(px - ax, py - ay)
            else:
                t = max(0, min(1, ((px - ax) * dx + (py - ay) * dy) / L))
                d = math.hypot(px - (ax + t * dx), py - (ay + t * dy))
            if d > best:
                best, idx = d, i
        if best > tol:
            keep[idx] = True
            stack.append((a, idx)); stack.append((idx, b))
    return [p for p, k in zip(pts, keep) if k]


def ring(coords, tol):
    pts = [(c[0], c[1]) for c in coords]
    s = dp(pts[:-1], tol)
    if len(s) < 3:
        return None
    q = [(round(x * 100), round(y * 100)) for x, y in s]
    out, prev = [], None
    for x, y in q:
        if prev is None or (x, y) != prev:
            out.append((x, y)); prev = (x, y)
    if len(out) < 3:
        return None
    flat = [out[0][0], out[0][1]]
    for (x0, y0), (x1, y1) in zip(out, out[1:]):
        flat += [x1 - x0, y1 - y0]
    return flat, out


def main(path):
    d = json.load(open(path))
    countries = {}
    for f in d['features']:
        p = f['properties']
        code = FIX.get(p['NAME']) or (p['ISO_A2'] if p['ISO_A2'] != '-99' else p['ISO_A2_EH'])
        if code in (None, '-99', 'AQ') or p['NAME'] in ('Siachen Glacier', 'Ashmore and Cartier Is.'):
            continue
        g = f['geometry']
        polys = g['coordinates'] if g['type'] == 'MultiPolygon' else [g['coordinates']]
        c = countries.setdefault(code, {'n': p['NAME_DE'] or p['NAME'], 'k': CONT.get(p['CONTINENT'], 'OC'), 'p': [], 'all': []})
        if p['TYPE'] == 'Sovereign country' or c['n'] is None:
            c['n'] = p['NAME_DE'] or p['NAME']; c['k'] = CONT.get(p['CONTINENT'], c['k'])
        for poly in polys:
            rs = []
            for i, r in enumerate(poly):
                rr = ring(r, TOL if i == 0 else TOL * 1.5)
                if rr:
                    rs.append(rr)
            if not rs:
                continue
            xs = [x for x, _ in rs[0][1]]; ys = [y for _, y in rs[0][1]]
            box = [min(xs), min(ys), max(xs), max(ys)]
            span = max(box[2] - box[0], box[3] - box[1]) / 100
            entry = {'b': box, 'r': [r[0] for r in rs[:1]] + [r[0] for r in rs[1:] if r], 'span': span}
            c['all'].append(entry)
    out = {}
    for code, c in countries.items():
        keep = [e for e in c['all'] if e['span'] >= MIN_SPAN] or sorted(c['all'], key=lambda e: -e['span'])[:1]
        for e in keep:
            e.pop('span')
        out[code] = {'n': c['n'], 'k': c['k'], 'p': keep}
    json.dump(out, open('js/data/countries.json', 'w'), separators=(',', ':'), ensure_ascii=False)
    rows = sorted(((v['n'], k, v['k']) for k, v in out.items()), key=lambda r: r[0].lower().replace('ä', 'a').replace('ö', 'o').replace('ü', 'u'))
    body = ',\n'.join(f"  ['{k}', {json.dumps(n, ensure_ascii=False)}, '{kk}']" for n, k, kk in rows)
    open('js/countries.js', 'w').write(f"""// Copyright (C) 2026 CraftCode Studios
// SPDX-License-Identifier: AGPL-3.0-or-later
// Geoquest – Liste der Länder (ISO-Code, deutscher Name, Erdteil) für die Länderauswahl im Geo-Bingo.
// Erzeugt von tools/build-countries.py aus Natural Earth (gemeinfrei); die Grenzen liegen in js/data/countries.json.

export const CONTINENTS = [
  ['EU', 'Europa'], ['AS', 'Asien'], ['AF', 'Afrika'], ['NA', 'Nordamerika'], ['SA', 'Südamerika'], ['OC', 'Ozeanien'],
];

/** [ISO-Code, Name, Erdteil] – nach Name sortiert */
export const COUNTRIES = [
{body}
];

const NAMES = new Map(COUNTRIES.map((c) => [c[0], c[1]]));

/** Deutscher Name zu einem ISO-Code (unbekannt → der Code selbst) */
export const countryName = (code) => NAMES.get(code) ?? code;

export const isCountry = (code) => NAMES.has(code);
""")
    print(len(out), 'Länder')


main(sys.argv[1])
