import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync, mkdirSync, realpathSync } from 'node:fs';
import { join } from 'node:path';
import {
  fixtureCalls,
  fixtureInputs,
  referenceEntries,
} from '../conformance/typescript.mjs';
import { replay } from './replay.mjs';
import { inspectLayer } from '../boundaries/policy.mjs';

const [source, registry, out] = process.argv.slice(2);
assert.ok(
  source && registry && out,
  'Supply the pinned source checkout, registry installation and output directory',
);
const read = (f) => JSON.parse(readFileSync(f));
const root = 'fixtures/conformance/v1/';
const manifest = read(root + 'manifest.json');
const pins = read('tools/binding-parity/candidate.json');
const baseline = read('tools/boundaries/runtime-baseline.json');
const tree = execFileSync('git', ['rev-parse', 'HEAD:' + root.slice(0, -1)], {
  encoding: 'utf8',
}).trim();
assert.equal(tree, pins.fixtureTree);
const reports = {};
for (const [kind, path] of [
  ['source', source],
  ['registry', registry],
]) {
  const dir = realpathSync(path);
  const archives = {};
  for (const name of Object.keys(pins.packages)) {
    const pkg = '@anarchitects/' + name;
    const dist = join(dir, 'node_modules', pkg, 'dist');
    for (const layer of ['javascript', 'declaration'])
      inspectLayer(dist, name, layer, baseline.packages[name][layer]);
    if (kind === 'registry') {
      const archive = readFileSync(
        join(dir, 'anarchitects-' + name + '-0.0.4.tgz'),
      );
      assert.equal(
        'sha512-' + createHash('sha512').update(archive).digest('base64'),
        manifest.references.registry[pkg].integrity,
      );
      archives[pkg] = createHash('sha256').update(archive).digest('hex');
    }
  }
  const harness = ['tools/conformance/typescript.mjs', kind, dir];
  execFileSync(process.execPath, [...harness, '--cases']);
  const negative = spawnSync(
    process.execPath,
    [...harness, '--negative-control'],
    { encoding: 'utf8' },
  );
  assert.equal(negative.status, 1);
  assert.match(negative.stderr, /deliberately-wrong-identity/);
  const { core, meta } = await referenceEntries(kind, dir);
  const cases = {
    calls: fixtureCalls(core, meta),
    data: fixtureInputs(),
    control: read(root + manifest.negativeControl)[0],
  };
  const result = await replay(core, meta, cases);
  const ok = result.rows.every((r) => r.status === 'passed');
  assert.ok(
    ok &&
      result.negativeControl.detected &&
      result.extraPlanRetry &&
      Object.keys(result.envelopes).length === 2,
  );
  reports[kind] = {
    identity: kind === 'source' ? manifest.references.source : archives,
    ...result,
  };
}
assert.deepEqual(reports.source.rows, reports.registry.rows);
assert.deepEqual(reports.source.envelopes, reports.registry.envelopes);
assert.deepEqual(
  reports.source.negativeControl,
  reports.registry.negativeControl,
);
mkdirSync(out, { recursive: true });
writeFileSync(
  join(out, 'oracle.json'),
  JSON.stringify(
    {
      fixtureTree: tree,
      references: {
        source: reports.source.identity,
        registry: reports.registry.identity,
      },
      rows: reports.source.rows,
      negativeControl: reports.source.negativeControl,
      envelopes: reports.source.envelopes,
    },
    null,
    2,
  ) + '\n',
);
console.log(
  reports.source.rows.length +
    ' matching observations on each pinned TypeScript reference',
);
