// Validate the SSOT (data/*.json). Exits non-zero on any error.
// Checks (priority order): referential integrity, status enum,
// "documented ⇒ has source", range sanity, CRS validity.
import { readFileSync, readdirSync, existsSync } from 'node:fs';

const DIR = new URL('../data/', import.meta.url);
const load = f => JSON.parse(readFileSync(new URL(f, DIR), 'utf8'));

const files = readdirSync(DIR).filter(f => f.endsWith('.json'));
const data = {};
for (const f of files) data[f.replace('.json', '')] = load(f);

const STATUS = new Set(['documented', 'inferred', 'reconstructed', 'modeled', 'estimated', 'schematic', 'hypothetical']);
const sourceIds = new Set(Object.keys(data.sources || {}).filter(k => k !== '_doc'));
const paradataIds = new Set(Object.keys(data.paradata || {}).filter(k => k !== '_doc'));
const shaftIds = new Set((data.shafts?.shafts || []).map(s => s.id));
const crsIds = new Set(Object.keys(data.site?.crsRegistry || {}));

const errs = [];
const warns = [];

// Walk every object; wherever we see source/paradataRef/status/*Range*, check it.
function walk(node, path) {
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
for (const [name, node] of Object.entries(data)) walk(node, name);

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

  // floor-coherence: a surveyed floorElevM must agree with the floor the app
  // derives from the 0.1% grade line (anchored at P-4) + the two documented steps.
  // Guards against a surveyed floor drifting out of sync with the rendered gallery.
  // Replicates floorMaslAtLon() in index.html (anchor 355.4 masl at lon 6.148369).
  if (gg && typeof gg.gradientPct === 'number') {
    const SOUTH = 49.6618;                                    // GEO_BBOX.south
    const ANCHOR = { lon: 6.148369, masl: 355.4 };            // P-4 surveyed
    const mPerDegLon = 111320 * Math.cos(SOUTH * Math.PI / 180);
    const byId = Object.fromEntries(shafts.map(s => [s.id, s]));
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

// --- Visitor layer: points of interest (poi.json) and the title tour (tour.json) ---
// The app reads these by key and ignores what it does not know, so a misspelt key, a POI id
// that no longer exists or a missing photo fails silently on screen. Checked here instead.
{
  const ROOT = new URL('../', import.meta.url);
  const isNum = v => typeof v === 'number' && Number.isFinite(v);
  // the town context (Walferdange / Helmsange): anything outside is a typo, not a place
  const AREA = { south: 49.63, north: 49.70, west: 6.09, east: 6.20 };
  const inArea = (lat, lon) => isNum(lat) && isNum(lon) && lat >= AREA.south && lat <= AREA.north && lon >= AREA.west && lon <= AREA.east;
  const assetOk = (rel, where) => {
    if (typeof rel !== 'string' || /^(https?:|data:)/.test(rel)) return;
    if (!existsSync(new URL(rel, ROOT))) errs.push(`${where} → file not found: ${rel}`);
  };

  const POI_KEYS = new Set(['id', 'name', 'kind', 'icon', 'color', 'kiosk', 'geo', 'source', 'status', 'caption', 'description',
    'note', 'tourPhoto', 'tourPhotoPlaceholder', 'tourPhotoCredit', 'site', 'lift', 'landmark', 'tour', 'buildingRadius', 'osm',
    'floatingMarker', 'tourName', 'tourExpand', 'photo', 'photoCredit', 'photoUrl', 'anchorShaft']);
  const pois = data.poi?.pois || [];
  const poiIds = new Set();
  for (const p of pois) {
    const at = `poi "${p.id}"`;
    if (typeof p.id !== 'string' || !/^[a-z0-9][a-z0-9-]*$/.test(p.id)) errs.push(`${at} → id must be lower-case letters, digits and dashes`);
    if (poiIds.has(p.id)) errs.push(`${at} → duplicate id`);
    poiIds.add(p.id);
    for (const k of Object.keys(p)) if (!POI_KEYS.has(k)) errs.push(`${at} → unknown key "${k}" (add it to POI_KEYS in scripts/validate.mjs if it is new)`);
    for (const k of ['name', 'kind', 'icon', 'source', 'status']) if (typeof p[k] !== 'string' || !p[k]) errs.push(`${at} → missing "${k}"`);
    if (p.color != null && !/^#[0-9a-fA-F]{6}$/.test(p.color)) errs.push(`${at} → color "${p.color}" is not #rrggbb`);
    // a POI sits at its own coordinates, or on a shaft
    if (p.geo) { if (!inArea(p.geo.lat, p.geo.lon)) errs.push(`${at} → geo ${p.geo.lat}, ${p.geo.lon} is outside the Walferdange area`); }
    else if (!p.anchorShaft) errs.push(`${at} → needs "geo" or "anchorShaft"`);
    if (p.anchorShaft != null && !shaftIds.has(p.anchorShaft)) errs.push(`${at} → anchorShaft: unknown shaft "${p.anchorShaft}"`);
    for (const k of ['tourPhoto', 'photo']) if (p[k] != null) assetOk(p[k], `${at}.${k}`);
    for (const k of ['buildingRadius', 'lift']) if (p[k] != null && !(isNum(p[k]) && p[k] >= 0)) errs.push(`${at} → ${k} must be a number ≥ 0`);
  }
  if (pois.length && pois.filter(p => p.site).length !== 1) errs.push(`poi → exactly one POI must be the site ("site": true), found ${pois.filter(p => p.site).length}`);

  const tour = data.tour || {};
  const geoKey = (k, at) => {
    if (!k || !inArea(k.lat, k.lon)) errs.push(`${at} → lat/lon missing or outside the Walferdange area`);
    else if (k.agl != null && !isNum(k.agl)) errs.push(`${at} → agl must be a number (metres above ground)`);
  };
  for (const [name, P] of Object.entries(tour.paths || {})) {
    const at = `tour.paths.${name}`;
    if (!Array.isArray(P.keys) || P.keys.length < 2) { errs.push(`${at} → needs at least 2 keys`); continue; }
    if (P.lookAt != null && !['site', 'keys'].includes(P.lookAt)) errs.push(`${at}.lookAt → "${P.lookAt}" (allowed: site, keys)`);
    if (P.style != null && !['smooth', 'straight'].includes(P.style)) errs.push(`${at}.style → "${P.style}" (allowed: smooth, straight)`);
    if (!(isNum(P.duration) && P.duration > 0)) errs.push(`${at}.duration → must be a number of seconds > 0`);
    if (P.openLook) geoKey(P.openLook, `${at}.openLook`);
    P.keys.forEach((k, i) => {
      geoKey(k, `${at}.keys[${i}]`);
      if (k.poiId != null && !poiIds.has(k.poiId)) errs.push(`${at}.keys[${i}].poiId → unknown POI "${k.poiId}"`);
      if (k.poiId != null && !k.station) warns.push(`${at}.keys[${i}] → has a poiId but no "station" title, so the tour does not stop there`);
    });
  }
  const townKeys = tour.paths?.town?.keys || [];
  for (const name of ['walkway', 'walkwayParking']) {
    const W = tour[name];
    if (!W) continue;
    const at = `tour.${name}`;
    if (!Array.isArray(W.points) || W.points.length < 2) errs.push(`${at}.points → needs at least 2 points`);
    else W.points.forEach((pt, i) => { if (!Array.isArray(pt) || !inArea(pt[0], pt[1])) errs.push(`${at}.points[${i}] → not a [lat, lon] in the Walferdange area`); });
    for (const k of ['fromKey', 'toKey'])
      if (W[k] != null && !(Number.isInteger(W[k]) && W[k] >= 0 && W[k] < townKeys.length))
        errs.push(`${at}.${k} → ${W[k]} is not a key of tour.paths.town (0…${townKeys.length - 1})`);
    if (W.fromKey != null && W.toKey != null && W.fromKey >= W.toKey) errs.push(`${at} → fromKey must come before toKey`);
  }
  if (tour.defaultTour != null) {
    const T = tour.defaultTour;
    if (!T || typeof T.name !== 'string' || !Array.isArray(T.spots) || !T.spots.length) errs.push('tour.defaultTour → needs a name and a non-empty "spots" list (the format of an exported tour)');
    else T.spots.forEach((sp, i) => { if (!sp || !sp.cam || !sp.cam.pos) errs.push(`tour.defaultTour.spots[${i}] → missing cam.pos`); else geoKey(sp.cam.pos, `tour.defaultTour.spots[${i}].cam.pos`); });
  }
}

// The diorama page (diorama/) keeps copies of geology values in diorama/data/diorama.json (see its
// "_alignedWith"). They must equal data/geology.json, so the diorama and the app cannot drift apart.
{
  const DIO = new URL('../diorama/data/diorama.json', import.meta.url);
  if (existsSync(DIO)) {
    const dio = JSON.parse(readFileSync(DIO, 'utf8'));
    const geo = data.geology?.geology || {};
    const layer = code => (geo.strata || []).find(s => s.code === code) || {};
    const canon = v => Array.isArray(v) ? v.map(canon) : v && typeof v === 'object'
      ? Object.fromEntries(Object.keys(v).sort().map(k => [k, canon(v[k])])) : v;   // key order does not matter
    const same = (a, b) => JSON.stringify(canon(a)) === JSON.stringify(canon(b));
    const pairs = [
      ['li2BaseMasl.masl', dio.li2BaseMasl?.masl, 'li2Base.masl', geo.li2Base?.masl],
      ['li2BaseMasl.uncertaintyM', dio.li2BaseMasl?.uncertaintyM, 'li2Base.uncertaintyM', geo.li2Base?.uncertaintyM],
      ['water.drainedLevel', dio.water?.drainedLevel, 'groundwater.drainedLevel', geo.groundwater?.drainedLevel],
      ['water.seepageLevel', dio.water?.seepageLevel, 'groundwater.seepageLevel', geo.groundwater?.seepageLevel],
      ['water.seepageLevelAboveFloorM', dio.water?.seepageLevelAboveFloorM, 'groundwater.seepageLevelAboveFloorM', geo.groundwater?.seepageLevelAboveFloorM],
      ['coverAtShaftM.byShaft', dio.coverAtShaftM?.byShaft, 'strata[cover].thicknessAtShaftM', layer('cover').thicknessAtShaftM],
      ['coverAtShaftM.plateauDefaultM', dio.coverAtShaftM?.plateauDefaultM, 'strata[cover].thicknessRangeM[0]', layer('cover').thicknessRangeM?.[0]],
      ['marlBedsMasl.beds', dio.marlBedsMasl?.beds, 'strata[li1].marlBedsMasl', layer('li1').marlBedsMasl],
    ];
    for (const [dk, dv, gk, gv] of pairs) {
      if (gv === undefined) errs.push(`diorama.json ${dk}: data/geology.json has no ${gk} to compare with`);
      else if (!same(dv, gv)) errs.push(`diorama.json ${dk} = ${JSON.stringify(dv)} differs from data/geology.json ${gk} = ${JSON.stringify(gv)} (update the copy and its "_alignedWith")`);
    }
    if (dio.refShaft && !shaftIds.has(dio.refShaft)) errs.push(`diorama.json refShaft → unknown shaft "${dio.refShaft}"`);
  }
}

// every data file says what it is: a top-level "_doc" string
for (const [name, node] of Object.entries(data))
  if (typeof node._doc !== 'string' || !node._doc.trim()) warns.push(`${name}.json → no top-level "_doc" (one line saying what the file holds)`);

if (warns.length) console.warn('SSOT warnings:\n  ' + warns.join('\n  '));
if (errs.length) {
  console.error(`\nSSOT validation FAILED (${errs.length}):\n  ` + errs.join('\n  ') + '\n');
  process.exit(1);
}
console.log(`SSOT valid ✓  (${files.length} files, ${shaftIds.size} shafts, ${sourceIds.size} sources)`);
