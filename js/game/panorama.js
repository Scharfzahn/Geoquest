// Copyright (C) 2026 CraftCode Studios
// SPDX-License-Identifier: AGPL-3.0-or-later
// Geoquest – Street-View-Panorama einer Runde. Bewegen/Zoomen/Drehen werden NUR hier im Browser
// eingeschränkt (der Server kennt die Regeln nur als Einstellung). Keine Straßennamen-Overlays.

/**
 * @param {HTMLElement} el      Container
 * @param {object} round        Zeile aus `rounds` (lat, lng, pano_id)
 * @param {object} settings     games.settings (moving, zooming, rotating)
 * @param {object} maps         google.maps
 * @returns {{ panorama, north(), backToStart(), onPov(cb), canRotate, canMove, destroy() }}
 */
export function createPanorama(el, round, settings, maps) {
  const moving = settings.moving !== false;
  const zooming = settings.zooming !== false;
  const rotating = settings.rotating !== false;

  const START_POV = { heading: 0, pitch: 0 };
  const START_ZOOM = 1;

  const options = {
    pov: { ...START_POV },
    zoom: START_ZOOM,
    // Nichts, was den Ort verrät: keine Adresse, keine Straßennamen auf dem Boden, kein Aufnahmedatum
    addressControl: false,
    showRoadLabels: false,
    imageDateControl: false,
    // eigene Bedienelemente (HUD) statt der von Google
    panControl: false,
    zoomControl: false,
    fullscreenControl: false,
    enableCloseButton: false,
    motionTracking: false,
    motionTrackingControl: false,
    // Einstellungen der Runde
    linksControl: moving,
    clickToGo: moving,
    scrollwheel: zooming,
    disableDoubleClickZoom: !zooming,
  };
  if (round.pano_id) options.pano = round.pano_id;
  else options.position = { lat: round.lat, lng: round.lng };

  const panorama = new maps.StreetViewPanorama(el, options);
  panorama.setOptions?.({ motionTracking: false, motionTrackingControl: false }); // keine Kreisel-Abfrage auf Handys
  let home = round.pano_id || null;
  let guard = false;
  const povListeners = new Set();
  const handles = [];

  const lock = (fn) => { guard = true; try { fn(); } finally { guard = false; }; };

  handles.push(panorama.addListener('pano_changed', () => {
    const now = panorama.getPano();
    if (!home) { home = now; return; }
    if (!moving && now && now !== home) lock(() => panorama.setPano(home));
  }));

  // Ist die gespeicherte Panorama-ID nicht mehr abrufbar (Google ersetzt Aufnahmen), über die Koordinate gehen.
  let fellBack = !round.pano_id;
  handles.push(panorama.addListener('status_changed', () => {
    const status = panorama.getStatus?.();
    if (!fellBack && status && status !== 'OK') {
      fellBack = true;
      home = null;
      lock(() => panorama.setPosition({ lat: round.lat, lng: round.lng }));
    }
  }));

  handles.push(panorama.addListener('pov_changed', () => {
    if (guard) return;
    if (!rotating) {
      const p = panorama.getPov();
      if (p.heading !== START_POV.heading || p.pitch !== START_POV.pitch) lock(() => panorama.setPov({ ...START_POV }));
    }
    const pov = panorama.getPov();
    povListeners.forEach((cb) => cb(pov));
  }));

  if (!zooming) {
    handles.push(panorama.addListener('zoom_changed', () => {
      if (!guard && panorama.getZoom() !== START_ZOOM) lock(() => panorama.setZoom(START_ZOOM));
    }));
  }

  // Ohne Drehen, Bewegen und Zoomen gibt es nichts zu bedienen: Eingaben ganz abfangen,
  // damit das Bild nicht kurz zuckt (das Zurücksetzen oben bleibt als Absicherung).
  let blocker = null;
  if (!rotating && !moving && !zooming) {
    blocker = document.createElement('div');
    blocker.className = 'pano-lock';
    el.appendChild(blocker);
  }

  return {
    panorama,
    canRotate: rotating,
    canMove: moving,
    /** Blickrichtung Norden (nur wenn Drehen erlaubt ist). */
    north() {
      if (!rotating) return;
      panorama.setPov({ heading: 0, pitch: panorama.getPov().pitch });
    },
    /** Zurück zum Startpunkt der Runde (Standort, Blickrichtung, Zoom). */
    backToStart() {
      lock(() => {
        if (home) panorama.setPano(home);
        panorama.setPov({ ...START_POV });
        panorama.setZoom(START_ZOOM);
      });
      povListeners.forEach((cb) => cb(panorama.getPov()));
    },
    onPov(cb) { povListeners.add(cb); cb(panorama.getPov()); return () => povListeners.delete(cb); },
    destroy() {
      handles.forEach((h) => h.remove?.());
      povListeners.clear();
      blocker?.remove();
      panorama.setVisible?.(false);
    },
  };
}
