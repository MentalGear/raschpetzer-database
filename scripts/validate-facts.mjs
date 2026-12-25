// Validate the FACTS (data/*.json): sources, paradata, provenance and the credibility invariants.
// Self-contained on purpose: it reads only data/*.json (never data/render/ or anything of the
// app), so it can move to the raschpetzer-database repo as it is. The app's own checks (render
// config, tour, diorama drift) are in validate.mjs, which runs this first.
// Usage: node scripts/validate-facts.mjs   (exits non-zero on any error)
import { readFileSync, readdirSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

export const FACTS_DIR = new URL('../data/', import.meta.url);

export const STATUS = new Set(['documented', 'inferred', 'reconstructed', 'modeled', 'estimated', 'schematic', 'hypothetical']);
// the town context (Walferdange / Helmsange): a coordinate outside is a typo, not a place
export const AREA = { south: 49.63, north: 49.70, west: 6.09, east: 6.20 };
export const isNum = v => typeof v === 'number' && Number.isFinite(v);
export const inArea = (lat, lon) => isNum(lat) && isNum(lon) && lat >= AREA.south && lat <= AREA.north && lon >= AREA.west && lon <= AREA.east;
// the keys a fact POI may carry; presentation keys (icon, colour, photos, marker behaviour) are in data/render/poi.json
export const POI_FACT_KEYS = new Set(['id', 'name', 'kind', 'geo', 'source', 'status', 'caption', 'description', 'note', 'osm', 'anchorShaft']);

export function loadFacts(dir = FACTS_DIR) {
  const data = {};
  for (const f of readdirSync(dir).filter(f => f.endsWith('.json')).sort())
    data[f.slice(0, -5)] = JSON.parse(readFileSync(new URL(f, dir), 'utf8'));
  return data;
}

export function factIds(data) {
  return {
    sourceIds: new Set(Object.keys(data.sources || {}).filter(k => k !== '_doc')),
    paradataIds: new Set(Object.keys(data.paradata || {}).filter(k => k !== '_doc')),
    shaftIds: new Set((data.shafts?.shafts || []).map(s => s.id)),
    crsIds: new Set(Object.keys(data.site?.crsRegistry || {})),
    poiIds: new Set((data.poi?.pois || []).map(p => p.id)),
  };
}

// Walk every object; wherever we see source/paradataRef/status/crs/*Range*, check it against the fact ids.
export function checkRefs(node, path, ids, errs) {
  const { sourceIds, paradataIds, crsIds } = ids;
  const walk = (n, p) => checkRefs(n, p, ids, errs);
  if (Array.isArray(node)) { node.forEach((v, i) => walk(v, `${path}[${i}]`)); return; }
  if (!node || typeof node !== 'object') return;

  if ('source' in node && typeof node.source === 'string' && !sourceIds.has(node.source))
    errs.push(`${path}.source → unknown source id "${node.source}"`);

  if ('status' in node && typeof node.status === 'string' && !STATUS.has(node.status))
    errs.push(`${path}.status → invalid status "${node.status}" (allowed: ${[...STATUS].join(', ')})`);

  if ('paradataRef' in node)
    for (const r of node.paradataRef || [])
      if (!paradataIds.has(r)) errs.push(`${path}.paradataRef → unknown paradata id "${r}"`);

  if ('crs' in node && node.crs && !crsIds.has(node.crs))
    errs.push(`${path}.crs → unknown CRS "${node.crs}" (declare it in site.crsRegistry)`);

  // "no schematic guess promoted to real coords"
  if (node.geo && node.position && node.position.status === 'schematic')
    errs.push(`${path} → has geo coords but position.status is "schematic"`);

  // range sanity: any *Range* array [min,max]
  for (const [k, v] of Object.entries(node)) {
    if (/Range[A-Za-z]*$/.test(k) && Array.isArray(v) && v.length === 2)
      if (!(typeof v[0] === 'number' && typeof v[1] === 'number' && v[0] <= v[1]))
        errs.push(`${path}.${k} → bad range ${JSON.stringify(v)} (need [min<=max])`);
    walk(v, `${path}.${k}`);
  }
}

export function validateFacts(dir = FACTS_DIR) {
  const data = loadFacts(dir);
  const ids = factIds(data);
  const { shaftIds } = ids;
  const errs = [];
  const warns = [];

  for (const [name, node] of Object.entries(data)) checkRefs(node, name, ids, errs);

  // documented ⇒ has a resolvable source (record-level or field-level)
  for (const s of data.shafts?.shafts || []) {
    const st = s.status || 'documented';
    if (STATUS.has(st) && st !== 'inferred' && st !== 'hypothetical' && !s.source)
      warns.push(`shaft ${s.id}: status "${st}" but no record source`);
  }

  // cross-refs: gallery steps / sections / aux reference real shafts
  const g = data.gallery?.gallery;
  if (g) {
    for (const step of g.steps || [])
      if (step.underShaft && !shaftIds.has(step.underShaft))
        errs.push(`gallery.step ${step.id} → unknown shaft "${step.underShaft}"`);
    for (const sec of g.sections || [])
      for (const k of ['from', 'to'])
        if (sec[k] && !shaftIds.has(sec[k]))
          errs.push(`gallery.section ${sec.from}-${sec.to} → unknown shaft "${sec[k]}"`);
    for (const sh of g.auxiliaryChannel?.shafts || [])
      if (!shaftIds.has(sh)) errs.push(`gallery.auxiliaryChannel → unknown shaft "${sh}"`);
  }

  // --- Credibility-derived invariants (see docs/DATA_CREDIBILITY.md) ---
  // Trusted facts become machine-checked gates. Hard errors = physical/documentary
  // impossibilities; warnings = cross-source agreement drift. Tolerances reflect that
  // LiDAR/OSM are ~metre-scale, not survey-grade.
  {
    const shafts = data.shafts?.shafts || [];
    const gg = data.gallery?.gallery;
    const FLOOR_BAND = [350, 362];   // near-level gallery corridor (surveyed ~354–358 m)

    // near-level-gallery: documented constant 0.1% grade (qanat angle ≈ 0.057°)
    if (gg && typeof gg.gradientPct === 'number' && gg.gradientPct > 0.5)
      errs.push(`constraint[near-level-gallery]: gallery.gradientPct ${gg.gradientPct}% > 0.5% (brochure: constant 0.1% P9→P-5)`);
    // grade≈0.1%: warn if the constant fall drifts from the documented value
    if (gg && typeof gg.gradientPct === 'number' && (gg.gradientPct < 0.05 || gg.gradientPct > 0.15))
      warns.push(`constraint[grade≈0.1%]: gallery.gradientPct ${gg.gradientPct}% not ≈0.1% (documented p.26)`);
    // stepped-falls: the two documented steps (1 m under P4, 1.2 m under P6) must be present
    {
      const EXP_STEPS = { P4: 1.0, P6: 1.2 };
      const have = Object.fromEntries((gg?.steps || []).map(s => [s.underShaft, s.dropM]));
      for (const [sh, exp] of Object.entries(EXP_STEPS)) {
        if (have[sh] == null) warns.push(`constraint[steps]: missing documented step under ${sh} (≈${exp} m, p.26-27)`);
        else if (Math.abs(have[sh] - exp) > 0.3) warns.push(`constraint[steps]: step under ${sh} = ${have[sh]} m, expected ≈${exp} m`);
      }
    }

    for (const s of shafts) {
      // positive-depth
      if (typeof s.depthM === 'number' && s.depthM <= 0)
        errs.push(`constraint[positive-depth]: ${s.id} depthM ${s.depthM} ≤ 0`);
      // floor-band: surveyed floors sit in the near-level corridor
      if (typeof s.floorElevM === 'number' && (s.floorElevM < FLOOR_BAND[0] || s.floorElevM > FLOOR_BAND[1]))
        errs.push(`constraint[floor-band]: ${s.id} floorElevM ${s.floorElevM} outside ${FLOOR_BAND[0]}–${FLOOR_BAND[1]} m`);
      // cross-source: LiDAR surface must reconcile with brochure floor+depth.
      // Auxiliary / drop-shafts are a documented exception (P-7A's depthM is the
      // rubble-fill extent, not surface-to-floor), so they only warn.
      if (typeof s.surfaceElevM === 'number' && typeof s.depthM === 'number') {
        if (typeof s.floorElevM === 'number') {
          const d = Math.abs(s.surfaceElevM - (s.floorElevM + s.depthM));
          const hard = s.role !== 'auxiliary';
          if (d > 5 && hard) errs.push(`constraint[lidar≈floor+depth]: ${s.id} |LiDAR ${s.surfaceElevM} − (floor ${s.floorElevM}+depth ${s.depthM})| = ${d.toFixed(1)} m > 5`);
          else if (d > 2.5) warns.push(`constraint[lidar≈floor+depth]: ${s.id} off by ${d.toFixed(1)} m${hard ? ' (>2.5)' : ' (aux/drop-shaft exception)'}`);
        } else {
          // no surveyed floor → the floor implied by LiDAR−depth must stay near-level
          const impl = s.surfaceElevM - s.depthM;
          if (impl < FLOOR_BAND[0] || impl > FLOOR_BAND[1])
            errs.push(`constraint[implied-floor]: ${s.id} LiDAR−depth = ${impl.toFixed(1)} m outside ${FLOOR_BAND[0]}–${FLOOR_BAND[1]} m`);
        }
      }
    }

    // aux-higher: dry auxiliary channel should not sit far below the main channel
    const mainFloors = shafts.filter(s => s.role !== 'auxiliary' && typeof s.floorElevM === 'number').map(s => s.floorElevM);
    const minMain = mainFloors.length ? Math.min(...mainFloors) : null;
    if (minMain != null)
      for (const s of shafts)
        if (s.role === 'auxiliary' && typeof s.floorElevM === 'number' && s.floorElevM < minMain - 2)
          warns.push(`constraint[aux-higher]: aux ${s.id} floor ${s.floorElevM} well below main-channel min ${minMain} m`);

    // extent: georeferenced W–E extent should match the ~306 m OSM chain
    const geos = shafts.filter(s => s.geo && typeof s.geo.lat === 'number');
    if (geos.length >= 2) {
      const R = 6371000, rad = x => x * Math.PI / 180;
      const hav = (a, b) => {
        const dla = rad(b.lat - a.lat), dlo = rad(b.lon - a.lon);
        const h = Math.sin(dla / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dlo / 2) ** 2;
        return 2 * R * Math.asin(Math.sqrt(h));
      };
      let mx = 0;
      for (let i = 0; i < geos.length; i++)
        for (let j = i + 1; j < geos.length; j++)
          mx = Math.max(mx, hav(geos[i].geo, geos[j].geo));
      if (mx < 200 || mx > 600)
        warns.push(`constraint[extent]: georeferenced extent ${mx.toFixed(0)} m outside 200–600 m`);
    }

    // spacing: documented inter-shaft distances vs the geo-derived (haversine) distance,
    // so a positional mismatch (e.g. the OSM P2 node reading short) is machine-tracked.
    {
      const R = 6371000, rad = x => x * Math.PI / 180;
      const hav = (a, b) => {
        const dla = rad(b.lat - a.lat), dlo = rad(b.lon - a.lon);
        const h = Math.sin(dla / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dlo / 2) ** 2;
        return 2 * R * Math.asin(Math.sqrt(h));
      };
      const byId = Object.fromEntries(shafts.map(s => [s.id, s]));
      for (const d of gg?.documentedDistances?.items || []) {
        const a = byId[d.from], b = byId[d.to];
        if (a?.geo?.lat != null && b?.geo?.lat != null && typeof d.distanceM === 'number') {
          const geoM = hav(a.geo, b.geo);
          if (Math.abs(geoM - d.distanceM) > 6)
            warns.push(`constraint[spacing]: ${d.from}–${d.to} geo ${geoM.toFixed(0)} m vs documented ${d.distanceM} m (Δ${(geoM - d.distanceM).toFixed(0)} m > 6)`);
        }
      }
    }

    // floor-coherence: a surveyed floorElevM must agree with the reconstructed floor: the 0.1%
    // grade line from the anchor shaft's surveyed floor (gallery.floorAnchorShaft) + the two
    // documented steps. The app draws the gallery on the same line (floorMaslAtLon() in
    // src/geodata.js reads the same fields), so this also guards the rendered gallery.
    const byId = Object.fromEntries(shafts.map(s => [s.id, s]));
    const anchor = byId[gg?.floorAnchorShaft];
    if (gg && !(anchor && typeof anchor.floorElevM === 'number' && anchor.geo?.lon != null))
      errs.push(`constraint[floor-anchor]: gallery.floorAnchorShaft "${gg.floorAnchorShaft}" must name a shaft with a surveyed floorElevM and a geo position`);
    else if (gg && typeof gg.gradientPct === 'number') {
      const ANCHOR = { lon: anchor.geo.lon, masl: anchor.floorElevM };
      const mPerDegLon = 111320 * Math.cos(anchor.geo.lat * Math.PI / 180);
      const floorAtLon = lon => {
        let e = ANCHOR.masl + (gg.gradientPct / 100) * (lon - ANCHOR.lon) * mPerDegLon;
        for (const step of gg.steps || []) {                    // floor is higher east of each step
          const sr = byId[step.underShaft];
          if (sr?.geo && lon > sr.geo.lon) e += step.dropM;
        }
        return e;
      };
      for (const s of shafts) {
        if (typeof s.floorElevM !== 'number' || s.geo?.lon == null) continue;
        if (s.role === 'auxiliary') continue;                   // aux carries its own surveyed floor
        const model = floorAtLon(s.geo.lon);
        const diff = Math.abs(model - s.floorElevM);
        if (diff > 2)
          warns.push(`constraint[floor-coherence]: ${s.id} surveyed floor ${s.floorElevM} m vs grade-line ${model.toFixed(1)} m (Δ${diff.toFixed(1)} m > 2)`);
      }

      // li2-base: the base of the Luxembourg sandstone (geology.li2Base, read by the standard cross-
      // section) must be given per shaft as numbers, lie ABOVE the gallery floor at every shaft it
      // names (the gallery runs in the marl beds below it, p.14 / fig.4-2 / fig.5-5) and below the
      // ground there. Floor: surveyed floorElevM, else LiDAR surface − documented depth, else the grade line.
      const geo = data.geology?.geology;
      const L = geo?.li2Base?.masl;
      if (!L || typeof L !== 'object' || Object.keys(L).length < 2)
        errs.push('constraint[li2-base]: geology.li2Base.masl missing (need the sandstone base, m a.s.l., at ≥ 2 shafts)');
      else for (const [id, m] of Object.entries(L)) {
        const s = byId[id];
        if (!s) { errs.push(`constraint[li2-base]: geology.li2Base.masl.${id} → unknown shaft`); continue; }
        if (typeof m !== 'number' || !Number.isFinite(m)) { errs.push(`constraint[li2-base]: ${id} = ${JSON.stringify(m)} is not a number`); continue; }
        if (s.geo?.lon == null) { errs.push(`constraint[li2-base]: ${id} has no geo position to place it at`); continue; }
        const floor = typeof s.floorElevM === 'number' ? s.floorElevM
          : (typeof s.surfaceElevM === 'number' && typeof s.depthM === 'number') ? s.surfaceElevM - s.depthM : floorAtLon(s.geo.lon);
        if (!(m > floor)) errs.push(`constraint[li2-base]: ${id} sandstone base ${m} m is not above the gallery floor (${floor.toFixed(1)} m)`);
        if (typeof s.surfaceElevM === 'number' && m >= s.surfaceElevM) warns.push(`constraint[li2-base]: ${id} sandstone base ${m} m is at/above the ground (${s.surfaceElevM} m)`);
      }
      const SEC = geo?.section || {};
      for (const k of ['waterLineBelowFloorM', 'li1BaseBelowFloorM', 'perchedMoundMaxM'])
        if (!(typeof SEC[k] === 'number' && SEC[k] >= 0)) errs.push(`constraint[geo-section]: geology.section.${k} must be a number ≥ 0`);
      if (typeof SEC.li1BaseBelowFloorM === 'number' && typeof SEC.waterLineBelowFloorM === 'number' && SEC.li1BaseBelowFloorM <= SEC.waterLineBelowFloorM)
        errs.push('constraint[geo-section]: geology.section.li1BaseBelowFloorM must be deeper than waterLineBelowFloorM');
    }
  }

  // --- Points of interest (poi.json): ids, required keys, position ---
  // The app reads POIs by key and ignores what it does not know, so a misspelt key or a POI that
  // points at a shaft that no longer exists fails silently on screen. Checked here instead.
  {
    const seen = new Set();
    for (const p of data.poi?.pois || []) {
      const at = `poi "${p.id}"`;
      if (typeof p.id !== 'string' || !/^[a-z0-9][a-z0-9-]*$/.test(p.id)) errs.push(`${at} → id must be lower-case letters, digits and dashes`);
      if (seen.has(p.id)) errs.push(`${at} → duplicate id`);
      seen.add(p.id);
      for (const k of Object.keys(p)) if (!POI_FACT_KEYS.has(k)) errs.push(`${at} → unknown key "${k}" (a fact key: add it to POI_FACT_KEYS in scripts/validate-facts.mjs; a presentation key: put it in data/render/poi.json)`);
      for (const k of ['name', 'kind', 'source', 'status']) if (typeof p[k] !== 'string' || !p[k]) errs.push(`${at} → missing "${k}"`);
      // a POI sits at its own coordinates, or on a shaft
      if (p.geo) { if (!inArea(p.geo.lat, p.geo.lon)) errs.push(`${at} → geo ${p.geo.lat}, ${p.geo.lon} is outside the Walferdange area`); }
      else if (!p.anchorShaft) errs.push(`${at} → needs "geo" or "anchorShaft"`);
      if (p.anchorShaft != null && !shaftIds.has(p.anchorShaft)) errs.push(`${at} → anchorShaft: unknown shaft "${p.anchorShaft}"`);
    }
  }

  // every fact file says what it is: a top-level "_doc" string
  for (const [name, node] of Object.entries(data))
    if (typeof node._doc !== 'string' || !node._doc.trim()) errs.push(`${name}.json → no top-level "_doc" (one line saying what the file holds)`);

  return { data, ids, errs, warns };
}

export function report(label, { errs, warns }, okLine) {
  if (warns.length) console.warn(`${label} warnings:\n  ` + warns.join('\n  '));
  if (errs.length) {
    console.error(`\n${label} validation FAILED (${errs.length}):\n  ` + errs.join('\n  ') + '\n');
    return false;
  }
  console.log(okLine);
  return true;
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
  const r = validateFacts();
  const ok = report('Facts', r, `Facts valid ✓  (${Object.keys(r.data).length} files, ${r.ids.shaftIds.size} shafts, ${r.ids.sourceIds.size} sources)`);
  if (!ok) process.exit(1);
}
