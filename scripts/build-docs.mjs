// Generate docs/RASCHPETZER_DATA.md, the human-readable knowledge base, from the facts.
// Usage: node scripts/build-docs.mjs           write the file (npm run docs)
//        node scripts/build-docs.mjs --check   fail if the committed file is not what the data produces
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { loadFacts, FACTS_DIR } from './validate.mjs';

export const DOC_FILE = new URL('../docs/RASCHPETZER_DATA.md', import.meta.url);

export function buildDocs(facts) {
  const S = facts;
  const src = S.sources || {};
  const cite = (id, loc) => {
    const s = src[id]; if (!s) return id;
    return `${s.short || id}${loc ? ' ' + loc : (s.locator ? ' ' + s.locator : '')}`;
  };
  // resolve a field's provenance (record default + _prov override)
  const provOf = (rec, field) => {
    const p = (rec._prov || {})[field] || {};
    return { source: p.source || rec.source, loc: p.loc, status: p.status || rec.status || 'documented', note: p.note };
  };
  const rng = a => Array.isArray(a) ? `${a[0]}–${a[1]}` : a;

  let md = `<!-- GENERATED from data/*.json by scripts/build-docs.mjs — DO NOT EDIT. Run \`npm run docs\`. -->\n\n`;
  md += `# Raschpëtzer Qanat — Knowledge Base (generated)\n\n`;
  md += `Generated from the SSOT (\`data/*.json\`). Every fact resolves to a primary source in \`data/sources.json\`.\n`;
  md += `Dataset ${S.site.dataset.version} · ${S.site.dataset.license}.\n\n`;

  md += `## Source\n\n`;
  for (const [id, s] of Object.entries(src)) {
    if (id === '_doc') continue;
    md += `- **${s.short || id}** — ${s.title || ''}` +
          (s.authors ? ` (${s.authors.join('; ')}${s.year ? ', ' + s.year : ''})` : '') +
          (s.isbn ? `, ISBN ${s.isbn}` : '') + (s.url ? ` <${s.url}>` : '') +
          (s.accessed ? ` (accessed ${s.accessed})` : '') + `\n`;
  }

  const site = S.site.site;
  md += `\n## Headline characteristics [${cite(site.source)}]\n\n`;
  md += `| Property | Value | Source |\n|---|---|---|\n`;
  const siteRows = [
    ['Channel length (m)', site.channelLengthM], ['Explored (m)', site.channelExploredM],
    ['Known shafts', site.shaftCountKnown], ['Shaft depth (m)', rng(site.shaftDepthRangeM)],
    ['Shaft diameter (m)', rng(site.shaftDiameterRangeM)], ['Gallery width (m)', rng(site.galleryWidthRangeM)],
    ['Gallery height (m)', rng(site.galleryHeightRangeM)], ['Avg flow (m³/day)', site.avgFlowM3PerDay],
    ['Elevation differential (m)', site.totalElevationDifferentialM],
    ['Service period (AD)', `${site.servicePeriod.fromAD}–${site.servicePeriod.toAD}`],
    ['Flow direction', site.flowDirection]
  ];
  for (const [k, v] of siteRows) {
    const field = { 'Channel length (m)': 'channelLengthM', 'Explored (m)': 'channelExploredM',
      'Known shafts': 'shaftCountKnown', 'Avg flow (m³/day)': 'avgFlowM3PerDay' }[k];
    const p = field ? provOf(site, field) : { source: site.source };
    md += `| ${k} | ${v} | ${cite(p.source, p.loc)} |\n`;
  }

  md += `\n## Shafts (West → East)\n\n`;
  md += `| Shaft | Role | Depth (m) | Floor (m a.s.l.) | Status | Source |\n|---|---|---|---|---|---|\n`;
  for (const sh of S.shafts.shafts) {
    const dp = provOf(sh, 'depthM');
    md += `| ${sh.id} | ${sh.role} | ${sh.depthM ?? '—'} | ${sh.floorElevM ?? '—'} | ${sh.status} | ${cite(dp.source, dp.loc)} |\n`;
  }
  md += `\n### Shaft notes\n\n`;
  for (const sh of S.shafts.shafts) {
    if (!sh.notes) continue;
    const np = provOf(sh, 'notes');
    md += `- **${sh.id}** — ${sh.notes} [${cite(np.source, np.loc)}]\n`;
  }

  const gal = S.gallery.gallery;
  md += `\n## Gallery & channel [${cite(gal.source)}]\n\n`;
  md += `- Gradient: **${gal.gradientPct}%** (${provOf(gal, 'gradientPct').note || ''}) [${cite(provOf(gal, 'gradientPct').source, provOf(gal, 'gradientPct').loc)}]\n`;
  md += `- Steps: ` + gal.steps.map(s => `${s.dropM} m under ${s.underShaft}`).join('; ') + `\n`;
  md += `- Channel: height ${gal.channelHeightCm} cm, width ${rng(gal.channelWidthRangeCm)} cm; flow height ${rng(gal.waterFlowHeightRangeCm)} cm; ${gal.construction}\n`;

  const geo = S.geology.geology;
  md += `\n## Geology [${cite(geo.source)}]\n\n`;
  md += `Strata dip ~${geo.strataDipPct}% ${geo.dipDirection}. Layers (top→bottom):\n\n`;
  for (const l of geo.strata) {
    const scope = l._prov?.thicknessRangeM?.scope;
    md += `- **${l.code}** — ${l.name} (${l.role})${l.thicknessRangeM ? `, ${rng(l.thicknessRangeM)} m${scope ? ` (scope: ${scope})` : ''}` : ''}\n`;
  }

  const hy = S.hydrology.hydrology;
  md += `\n## Hydrology [${cite(hy.source)}]\n\n`;
  const flowWas = (((hy._prov || {}).flowM3PerDay || {}).historical || [])[0];
  md += `- Flow **${hy.flowM3PerDay} m³/d**${flowWas ? ` (formerly ${flowWas.approx ? '~' : ''}${flowWas.valueM3PerDay})` : ''}; P-4 deviation ${hy.deviationAtP4M3PerDay} m³/d; seepage ${hy.seepageLossM3PerDay} m³/d\n`;
  md += `- Hardness ${hy.hardnessFH} °fH · conductivity ${hy.conductivityUScm} µS/cm · pH ${hy.pH}\n`;

  md += `\n## Paradata (reasoning behind modeled/inferred choices)\n\n`;
  for (const [id, p] of Object.entries(S.paradata)) {
    if (id === '_doc') continue;
    md += `- **${id}** — ${p.rationale} _(${p.basis})_\n`;
  }
  return md;
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
  const md = buildDocs(loadFacts(FACTS_DIR));
  if (process.argv.includes('--check')) {
    const have = existsSync(DOC_FILE) ? readFileSync(DOC_FILE, 'utf8') : '';
    if (have !== md) { console.error('docs/RASCHPETZER_DATA.md is stale: run `npm run docs` and commit the result.'); process.exit(1); }
    console.log('docs/RASCHPETZER_DATA.md is up to date ✓');
  } else {
    writeFileSync(DOC_FILE, md);
    console.log('Wrote docs/RASCHPETZER_DATA.md ✓');
  }
}
