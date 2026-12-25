// Tests for the validator: the real data passes, every fixture in tests/fixtures/ fails with the
// errors it names, and the locator format accepts and rejects what it should.
// A fixture is one edit set applied to a copy of data/: { description, edits: [{ file, path, set | delete }], expect: [substring] }.
// A path segment is a key, an array index, or {"id": "..."} for the record with that id.
// Usage: node tests/run.mjs   (or: npm test)
import { readdirSync, readFileSync, writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { validateFacts, loadFacts, LOCATOR_RE } from '../scripts/validate.mjs';

let failed = 0;
const pass = msg => console.log(`  ok    ${msg}`);
const fail = msg => { failed++; console.log(`  FAIL  ${msg}`); };

// 1. The data as committed is valid.
{
  const r = validateFacts();
  r.errs.length ? fail(`data/ is valid (got ${r.errs.length} errors: ${r.errs.slice(0, 3).join(' | ')})`) : pass('data/ is valid');
}

// 2. Every fixture fails, with the errors it expects.
const FIX = new URL('./fixtures/', import.meta.url);
const step = (node, seg) => {
  if (seg && typeof seg === 'object') return node.find(r => r && r.id === seg.id);
  return node?.[seg];
};
for (const f of readdirSync(FIX).filter(f => f.endsWith('.json')).sort()) {
  const fx = JSON.parse(readFileSync(new URL(f, FIX), 'utf8'));
  const data = structuredClone(loadFacts());
  try {
    for (const e of fx.edits) {
      let node = data[e.file];
      for (const seg of e.path.slice(0, -1)) node = step(node, seg);
      const last = e.path.at(-1);
      if (node == null || (typeof last === 'object')) throw new Error(`path ${JSON.stringify(e.path)} does not resolve`);
      if (e.delete) { if (!(last in node)) throw new Error(`nothing to delete at ${JSON.stringify(e.path)}`); delete node[last]; }
      else node[last] = e.set;
    }
  } catch (err) { fail(`${f}: ${err.message}`); continue; }
  const dir = mkdtempSync(join(tmpdir(), 'rdb-fixture-'));
  try {
    for (const [name, json] of Object.entries(data)) writeFileSync(join(dir, `${name}.json`), JSON.stringify(json, null, 1));
    const r = validateFacts(dir);
    const missing = fx.expect.filter(s => !r.errs.some(e => e.includes(s)));
    if (!r.errs.length) fail(`${f}: expected to fail validation, but it passed`);
    else if (missing.length) fail(`${f}: no error containing ${missing.map(s => JSON.stringify(s)).join(', ')}; got:\n          ${r.errs.join('\n          ')}`);
    else pass(`${f}: fails (${fx.description})`);
  } finally { rmSync(dir, { recursive: true, force: true }); }
}

// 3. The locator format.
const good = ['p.4', 'p.26-27', 'fig.4-2', 'fig.B5', 'p.14; fig.4-2', 'fig.4-2 legend; fig.4-3', 'p.30, table 6-1', 'fig.2-1, p.6'];
const bad = ['p. 4', 'page 4', 'pp.4-5', 'p.4;fig.4-2', 'fig 4-2', 'p.4 ', '', 'p.26–27'];
for (const s of good) LOCATOR_RE.test(s) ? pass(`locator accepted: "${s}"`) : fail(`locator should be accepted: "${s}"`);
for (const s of bad) !LOCATOR_RE.test(s) ? pass(`locator rejected: "${s}"`) : fail(`locator should be rejected: "${s}"`);

console.log(failed ? `\n${failed} test(s) FAILED` : '\nall tests passed ✓');
process.exit(failed ? 1 : 0);
