// Validate the app's data: the facts first (validate-facts.mjs, data/*.json), then the app's
// own render config (data/render/*.json) and the cross-checks between them: render records
// point at real facts and never override one, POI presentation keys and photo files, the
// title-screen tour, and the diorama's copied geology values. Exits non-zero on any error.
// Usage: node scripts/validate.mjs   (or: npm run validate)
import { readFileSync, existsSync } from 'node:fs';
import { validateFacts, checkRefs, report, isNum, inArea } from './validate-facts.mjs';
import { ROOT, RENDER_DIR, loadJsonDir, assemble } from './ssot.mjs';

const F = validateFacts();
const facts = F.data;
const { shaftIds, poiIds } = F.ids;
const errs = [...F.errs];
const warns = [...F.warns];

const render = loadJsonDir(RENDER_DIR);
let data = {};
try { data = assemble(facts, render); }
catch (e) { errs.push(`render merge: ${e.message}`); }

// Render files use the same source / status / paradata / CRS ids as the facts.
for (const [name, node] of Object.entries(render)) checkRefs(node, `render/${name}`, F.ids, errs);

// every render file says what it is: a top-level "_doc" string
for (const [name, node] of Object.entries(render))
  if (typeof node._doc !== 'string' || !node._doc.trim()) warns.push(`render/${name}.json → no top-level "_doc" (one line saying what the file holds)`);

// --- Visitor layer: POI presentation (render/poi.json) and the title tour (render/tour.json) ---
// The app reads these by key and ignores what it does not know, so a misspelt key, a POI id
// that no longer exists or a missing photo fails silently on screen. Checked here instead.
{
  const assetOk = (rel, where) => {
    if (typeof rel !== 'string' || /^(https?:|data:)/.test(rel)) return;
    if (!existsSync(new URL(rel, ROOT))) errs.push(`${where} → file not found: ${rel}`);
  };

  const POI_RENDER_KEYS = new Set(['id', 'icon', 'color', 'kiosk', 'site', 'landmark', 'tour', 'lift', 'buildingRadius',
    'floatingMarker', 'tourName', 'tourExpand', 'tourPhoto', 'tourPhotoPlaceholder', 'tourPhotoCredit', 'photo', 'photoCredit', 'photoUrl']);
  for (const r of render.poi?.pois || []) {
    const at = `render/poi "${r.id}"`;
    if (!poiIds.has(r.id)) errs.push(`${at} → no POI with this id in data/poi.json`);
    for (const k of Object.keys(r)) if (!POI_RENDER_KEYS.has(k)) errs.push(`${at} → unknown key "${k}" (add it to POI_RENDER_KEYS in scripts/validate.mjs if it is new)`);
  }
  const pois = data.poi?.pois || [];
  for (const p of pois) {
    const at = `poi "${p.id}"`;
    if (typeof p.icon !== 'string' || !p.icon) errs.push(`${at} → missing "icon" (data/render/poi.json)`);
    if (p.color != null && !/^#[0-9a-fA-F]{6}$/.test(p.color)) errs.push(`${at} → color "${p.color}" is not #rrggbb`);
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


{
  const DIO = new URL('../diorama/data/diorama.json', import.meta.url);
  if (existsSync(DIO)) {
    const dio = JSON.parse(readFileSync(DIO, 'utf8'));
    const geo = facts.geology?.geology || {};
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


const ok = report('SSOT', { errs, warns },
  `SSOT valid ✓  (${Object.keys(facts).length} fact files + ${Object.keys(render).length} render files, ${shaftIds.size} shafts, ${F.ids.sourceIds.size} sources)`);
if (!ok) process.exit(1);
