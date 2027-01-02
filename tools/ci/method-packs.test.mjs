import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { stringify } from 'yaml';
import {
  checkHistory,
  inventory,
  remaining,
} from '../method-packs/distribute.mjs';
import config from '../publishing/config.json' with { type: 'json' };
import { validateDisplayHints } from '../method-packs/display-hints.mjs';
import { fixtureInputs } from '../conformance/typescript.mjs';

test('workspace Method Packs share a canonical JSON definition and policy', () => {
  const { release } = JSON.parse(readFileSync('nx.json'));
  for (const project of release.projects.filter((name) =>
    name.startsWith('method-pack-'),
  )) {
    const root = join(
      'packages/method-pack',
      project.slice('method-pack-'.length),
    );
    const { id, version, contractVersion } = JSON.parse(
      readFileSync(join(root, 'pack.json')),
    );
    const policy = JSON.parse(readFileSync(join(root, 'tests/consumer.json')));
    assert.deepEqual(policy.pack, { id, version, contractVersion }, project);
  }
});

test('a second method builds reproducibly and stages npm from the ZIP alone', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'method-pack-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const root = join(dir, 'sample');
  mkdirSync(join(root, 'examples'), { recursive: true });
  const write = (path, data) =>
    writeFileSync(join(root, path), JSON.stringify(data));
  const { pack, pin, snapshot } = fixtureInputs();
  write('package.json', {
    name: '@anarchitects/method-pack-sample',
    version: '0.0.0',
    private: true,
    license: 'Apache-2.0',
  });
  write('pack.json', pack);
  write('examples/second.json', snapshot);
  write('examples/first.json', snapshot);
  writeFileSync(join(root, 'README.md'), 'Synthetic fixture');
  writeFileSync(join(root, 'unrelated.js'), 'throw new Error()');
  const build = (action) =>
    execFileSync('python3', ['tools/method-packs/archive.py', action, root], {
      encoding: 'utf8',
      stdio: 'pipe',
    }).trim();
  const file = build('build');
  const bytes = readFileSync(file);
  assert.deepEqual(readFileSync(build('build')), bytes);
  const extracted = join(dir, 'unpacked');
  execFileSync('python3', ['-m', 'zipfile', '-e', file, extracted]);
  const manifest = JSON.parse(readFileSync(join(extracted, 'manifest.json')));
  assert.deepEqual(manifest.pack, pin);
  assert.deepEqual(manifest.examples, [
    'examples/first.json',
    'examples/second.json',
  ]);
  assert.deepEqual(manifest.artifact, {
    id: 'method-pack-sample',
    version: '0.0.0',
  });
  const policy = join(dir, 'policy.json');
  writeFileSync(policy, JSON.stringify({ pack: pin, rules: [] }));
  const check = () =>
    execFileSync(
      'cargo',
      [
        'run',
        '--locked',
        '--quiet',
        '--manifest-path',
        'tools/conformance/rust/Cargo.toml',
        '--',
        '--method-pack',
        extracted,
        'method-pack-sample@0.0.0',
        policy,
      ],
      { encoding: 'utf8', stdio: 'pipe' },
    );
  assert.equal(check().match(/valid complete/g)?.length, 2);
  writeFileSync(
    join(extracted, 'manifest.json'),
    JSON.stringify({ ...manifest, requires: [pin] }),
  );
  assert.throws(check, /pack\.mismatch/);

  // Exercise the common distribution path with two examples, no ER assumptions.
  mkdirSync(join(root, 'tests'));
  write('tests/consumer.json', { pack: pin, rules: [] });
  const pkg = JSON.parse(readFileSync(join(root, 'package.json')));
  write('package.json', { ...pkg, version: '0.0.1' });
  const info = {
    license: 'Apache-2.0',
    origin: 'synthetic data',
    impact: 'feature',
    scope: 'test',
    notes: 'first release',
  };
  write('distribution.json', info);
  const assemble = (dest, npm) =>
    execFileSync(
      'python3',
      [
        '-B',
        '-c',
        'import sys; sys.path.insert(0,"tools/method-packs"); from release import assemble, Path; assemble(Path(sys.argv[1]), "a"*40, Path(sys.argv[2]), sys.argv[3]=="true", {"currentVersion":"0.0.1","newVersion":"0.0.1","dependentProjects":[]})',
        root,
        dest,
        String(npm),
      ],
      { stdio: 'pipe' },
    );
  const portable = join(dir, 'portable');
  const wrapped = join(dir, 'wrapped');
  write('coverage.json', {
    formatVersion: 1,
    pack: pin,
    scope: 'Synthetic models.',
    limitations: ['No data validation.'],
  });
  assemble(portable, false);
  assemble(wrapped, true);
  const { data, review } = inventory(wrapped);
  assert.equal(inventory(portable).review.npm, null);
  assert.equal(data.npm.name, '@anarchitects/method-pack-sample');
  assert.deepEqual(data.pack, pin);
  assert.deepEqual(
    readFileSync(join(portable, data.zip.file)),
    readFileSync(join(wrapped, data.zip.file)),
  );
  assert.equal(data.files.length, 8);
  assert.ok(data.files.some((entry) => entry.path === 'coverage.json'));
  assert.equal(
    JSON.parse(readFileSync(join(root, 'package.json'))).private,
    true,
  );
  const publication = {
    user: { id: config.ownerId, login: config.owner },
    issue_url:
      'https://api.github.com/repos/' + config.repository + '/issues/291',
    updated_at: new Date().toISOString(),
    body: '```method-pack-release\n' + JSON.stringify(review) + '\n```',
  };
  const assets = Object.keys(review.hashes).map((name) => ({
    name,
    bytes: readFileSync(join(wrapped, name)),
  }));
  const plan = (
    uploaded,
    expected = review,
    target = review.sourceSha,
    draft = true,
  ) =>
    remaining(
      expected,
      publication,
      291,
      target,
      { tag_name: review.tag, draft },
      uploaded,
    );
  assert.deepEqual(plan([]), Object.keys(review.hashes));
  assert.deepEqual(plan(assets.slice(1)), [assets[0].name]);
  assert.deepEqual(plan(assets), []);
  assert.deepEqual(plan(assets, review, review.sourceSha, false), []);
  assert.throws(
    () => plan([], review, review.sourceSha, false),
    /incomplete public/,
  );
  assert.throws(() => plan([assets[0], assets[0]]), /duplicate/);
  assert.throws(
    () => plan([{ ...assets[0], bytes: Buffer.from('wrong') }]),
    /mismatch/,
  );
  assert.throws(() => plan([], review, 'b'.repeat(40)), /tag target/);
  for (const delta of [
    { npm: null },
    { tag: 'method-pack-other@0.0.1' },
    { hashes: {} },
    { sourceSha: 'b'.repeat(40) },
  ])
    assert.throws(() => plan([], { ...review, ...delta }), /authorization/);
  writeFileSync(join(wrapped, data.npm.file), 'tampered');
  assert.throws(() => inventory(wrapped));
  write('distribution.json', { ...info, origin: '' });
  assert.throws(() => assemble(join(dir, 'invalid'), true), /origin/);
  write('package.json', pkg);
  rmSync(join(root, 'coverage.json'));

  // The wrapper must use only the already-built assets, even if the source changes.
  write('pack.json', { ...pack, version: 'other' });
  const staged = build('npm');
  assert.deepEqual(JSON.parse(readFileSync(join(staged, 'pack.json'))), pack);
  assert.throws(() => build('build'), /does not select/);
  writeFileSync(join(root, 'pack.json'), '{"id":"one","id":"two"}');
  assert.throws(() => build('build'), /duplicate JSON key/);
});

test('one YAML source produces the same portable definition as JSON', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'method-yaml-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const root = join(dir, 'sample');
  mkdirSync(join(root, 'examples'), { recursive: true });
  const save = (file, data) => writeFileSync(join(root, file), data);
  const { pack, snapshot } = fixtureInputs();
  save(
    'package.json',
    JSON.stringify({
      name: '@anarchitects/method-pack-sample',
      version: '0.0.0',
      private: true,
      license: 'Apache-2.0',
    }),
  );
  save('README.md', 'Synthetic method');
  save('examples/sample.json', JSON.stringify(snapshot));
  const build = () =>
    execFileSync('python3', ['tools/method-packs/archive.py', 'build', root], {
      encoding: 'utf8',
      stdio: 'pipe',
    }).trim();
  assert.throws(build, /exactly one/);
  save('pack.json', JSON.stringify(pack, null, 2) + '\n');
  const expected = readFileSync(build());
  save('examples/sample.yaml', stringify(snapshot));
  assert.deepEqual(readFileSync(build()), expected);
  save('examples/sample.yaml', stringify({ ...snapshot, views: ['drift'] }));
  assert.throws(build, /sample.yaml differs from sample.json/);
  save('examples/sample.yaml', 'model: &anchor {}');
  assert.throws(build, /Invalid Method Pack YAML/);
  rmSync(join(root, 'examples/sample.yaml'));
  save('examples/orphan.yml', stringify(snapshot));
  assert.throws(build, /requires a matching JSON example/);
  rmSync(join(root, 'examples/orphan.yml'));
  const yaml = stringify(pack);
  save('pack.yaml', yaml);
  assert.throws(build, /exactly one/);
  rmSync(join(root, 'pack.json'));
  assert.deepEqual(readFileSync(build()), expected);
  assert.deepEqual(readFileSync(build()), expected);
  save('pack.yaml', stringify({ ...pack, contractVersion: 1 }));
  assert.throws(build, /exact pack pin/);
  for (const extra of [
    'id: duplicate',
    'nested: {a: 1, a: 2}',
    'alias: *unknown',
    'anchor: &id text',
    'tag: !custom foo',
    'tag: !!str 1',
    '<<: {key: value}',
    'false: value',
    'number: 9007199254740993',
    'number: 0.1234567890123456789',
    'number: .inf',
    'number: -0',
    'empty:',
    '---\nsecond: document',
  ]) {
    save('pack.yaml', yaml + extra + '\n');
    assert.throws(build, /Invalid Method Pack YAML/, extra);
  }
  save('pack.yaml', Buffer.from([0xff]));
  assert.throws(build, /Invalid Method Pack YAML/);
  rmSync(join(root, 'pack.yaml'));
  save('pack.yml', yaml);
  assert.deepEqual(readFileSync(build()), expected);
});

test('draft attachment checks the reviewed Nx baseline and compatibility policy', () => {
  const data = {
    artifact: { id: 'method-pack-er', version: '0.0.1' },
    nx: { currentVersion: '0.0.1', newVersion: '0.0.1' },
    zip: { file: 'pack.zip', sha256: 'f'.repeat(64) },
  };
  const review = {
    sourceSha: 'b'.repeat(40),
    tag: 'method-pack-er@0.0.1',
    hashes: { 'pack.zip': data.zip.sha256 },
    registryChecked: true,
    otherChannelsReviewed: true,
    impact: 'feature',
  };
  const comment = {
    user: { login: config.owner },
    html_url:
      'https://github.com/' + config.repository + '/issues/291#issuecomment-1',
    updated_at: new Date().toISOString(),
  };
  const check = (versions) => checkHistory({ data, review }, comment, versions);
  assert.deepEqual(check([]), ['method-pack-er']);
  assert.throws(() => check(['0.0.2']), /baseline/);
  data.nx.newVersion = data.artifact.version = '0.0.2';
  review.tag = 'method-pack-er@0.0.2';
  assert.deepEqual(check(['0.0.1']), ['method-pack-er']);
  review.impact = 'breaking';
  assert.throws(() => check(['0.0.1']), /insufficient bump/);
});

test('catalogue summaries describe the current five semantic pins and their standards', () => {
  for (const slug of ['er', 'relational', 'dimensional', 'odcs', 'odps']) {
    const read = (file) =>
      JSON.parse(readFileSync(join('packages/method-pack', slug, file)));
    const coverage = read('coverage.json');
    assert.deepEqual(coverage.pack, read('tests/consumer.json').pack);
    if (slug === 'odcs' || slug === 'odps') {
      const { name, version } = coverage.standard;
      assert.ok(name.includes(slug.toUpperCase()));
      const root = slug === 'odcs' ? 'odcs:contract' : 'odps:product';
      const type = read('pack.json').types.find((t) => t.id === root);
      const api = type.properties.find((p) => p.id === slug + ':api-version');
      assert.deepEqual(api.value.permittedValues, [version]);
    } else {
      assert.equal(coverage.standard, undefined);
    }
  }
});

test('coverage is optional, bound to the exact pack and staged from the ZIP', (t) => {
  const temp = mkdtempSync(join(tmpdir(), 'pack-coverage-'));
  t.after(() => rmSync(temp, { recursive: true, force: true }));
  const root = join(temp, 'sample');
  mkdirSync(join(root, 'examples'), { recursive: true });
  const { pack, pin, snapshot } = fixtureInputs();
  const write = (file, value) =>
    writeFileSync(join(root, file), JSON.stringify(value));
  write('package.json', {
    name: '@anarchitects/method-pack-sample',
    version: '2.3.4',
    private: true,
    license: 'Apache-2.0',
  });
  write('pack.json', pack);
  write('examples/sample.json', snapshot);
  writeFileSync(join(root, 'README.md'), 'Synthetic fixture');
  const build = (action) =>
    execFileSync('python3', ['tools/method-packs/archive.py', action, root], {
      encoding: 'utf8',
      stdio: 'pipe',
    }).trim();
  const staged = (file) =>
    JSON.parse(readFileSync(join(root, 'dist/npm', file)));
  const plain = readFileSync(build('build'));
  build('npm');
  const manifest = staged('manifest.json');
  const coverage = {
    formatVersion: 1,
    pack: pin,
    scope: 'Synthetic models.',
    limitations: ['No interchange.'],
  };
  for (const [change, message] of [
    [{ formatVersion: true }, /unsupported coverage.json format/],
    [{ artifact: manifest.artifact }, /unexpected coverage.json fields/],
    [{ pack: { ...pin, version: 'stale' } }, /exact pack pin/],
    [{ scope: ' ' }, /scope and non-empty limitations/],
    [{ limitations: [] }, /scope and non-empty limitations/],
    [{ limitations: [false] }, /scope and non-empty limitations/],
    [{ standard: { name: 'Example' } }, /standard name and version/],
    [{ certified: true }, /unexpected coverage.json fields/],
  ]) {
    write('coverage.json', { ...coverage, ...change });
    assert.throws(() => build('build'), message);
  }
  write('coverage.json', coverage);
  build('build');
  rmSync(join(root, 'coverage.json'));
  build('npm');
  assert.deepEqual(staged('manifest.json'), manifest);
  assert.deepEqual(staged('coverage.json'), {
    artifact: manifest.artifact,
    ...coverage,
  });
  assert.equal(staged('package.json').exports['./coverage'], './coverage.json');
  assert.deepEqual(readFileSync(build('build')), plain);
  build('npm');
  assert.equal(staged('package.json').exports['./coverage'], undefined);
  assert.equal(existsSync(join(root, 'dist/npm/coverage.json')), false);
});

test('Workbench examples describe both sales profiles without changing the snapshots', () => {
  for (const [slug, relationship, property] of [
    ['er', 'er:association', 'er:targetRole'],
    ['relational', 'rel:foreign-key', 'rel:physical-name'],
  ]) {
    const read = (file) =>
      JSON.parse(readFileSync(join('packages/method-pack', slug, file)));
    const sidecar = read('workbench.json');
    const snapshot = read(sidecar.example);
    assert.deepEqual(snapshot.views, []);
    assert.deepEqual(snapshot.notationBindings, []);
    assert.deepEqual(sidecar.presentation.profile, snapshot.profile);
    const { types } = sidecar.presentation;
    assert.deepEqual(
      types.map((t) => t.target.id).sort(),
      read('pack.json')
        .types.map((t) => t.id)
        .sort(),
    );
    assert.equal(
      types.find((t) => t.target.id === relationship).labelProperty,
      property,
    );
    assert.ok(sidecar.views[0].elements.length >= 2);
    assert.ok(sidecar.views[0].connectors.length > 0);
  }
});

test('the optional Workbench file is pinned to a declared example and its release', (t) => {
  const temp = mkdtempSync(join(tmpdir(), 'pack-workbench-'));
  t.after(() => rmSync(temp, { recursive: true, force: true }));
  const root = join(temp, 'er');
  mkdirSync(join(root, 'examples'), { recursive: true });
  const source = 'packages/method-pack/er';
  const descriptor = JSON.parse(readFileSync(join(source, 'workbench.json')));
  for (const name of ['README.md', 'pack.json', descriptor.example]) {
    writeFileSync(join(root, name), readFileSync(join(source, name)));
  }
  const pkg = JSON.parse(readFileSync(join(source, 'package.json')));
  pkg.version = '2.3.4';
  writeFileSync(join(root, 'package.json'), JSON.stringify(pkg));
  const sidecar = join(root, 'workbench.json');
  const build = (action) =>
    execFileSync('python3', ['tools/method-packs/archive.py', action, root], {
      encoding: 'utf8',
      stdio: 'pipe',
    }).trim();
  const staged = (name) =>
    JSON.parse(readFileSync(join(root, 'dist/npm', name)));
  const plain = readFileSync(build('build'));
  build('npm');
  const manifest = staged('manifest.json');
  assert.equal(staged('package.json').exports['./workbench'], undefined);
  for (const [mutate, message] of [
    [(d) => (d.formatVersion = 3), /unsupported workbench.json format/],
    [(d) => (d.multiplicityRules[0].version = 2), /multiplicity rule version/],
    [
      (d) => (d.multiplicityRules[0].relationship.pack.version = '1.0.0'),
      /pinned multiplicity/,
    ],
    [
      (d) => d.multiplicityRules.push(d.multiplicityRules[0]),
      /distinct pinned/,
    ],
    [
      (d) => (d.multiplicityRules[0].targetProperty = 'missing'),
      /endpoint property/,
    ],
    [(d) => (d.displayHints.version = 2), /Invalid displayHints.version/],
    [
      (d) => (d.displayHints.cardinalities[0].sourceProperty = 'missing'),
      /sourceProperty missing/,
    ],
    [(d) => (d.example = '../pack.json'), /unknown Workbench example/],
    [
      (d) => (d.presentation.contractVersion = 2),
      /unsupported Workbench contract/,
    ],
    [
      (d) => (d.presentation.profile.version = 'other'),
      /mismatched example profile/,
    ],
    [
      (d) => (d.presentation.profile.selections[0].pack.version = '2.0.0'),
      /mismatched example profile/,
    ],
    [(d) => (d.notationBindings = []), /bound Workbench example/],
    [
      (d) => (d.artifact = manifest.artifact),
      /unexpected workbench.json fields/,
    ],
  ]) {
    const changed = structuredClone(descriptor);
    mutate(changed);
    writeFileSync(sidecar, JSON.stringify(changed));
    assert.throws(() => build('build'), message);
  }
  writeFileSync(sidecar, JSON.stringify(descriptor));
  const bytes = readFileSync(build('build'));
  assert.deepEqual(readFileSync(build('build')), bytes);
  rmSync(sidecar);
  build('npm');
  assert.deepEqual(staged('manifest.json'), manifest);
  assert.deepEqual(staged('workbench.json'), {
    artifact: { id: 'method-pack-er', version: '2.3.4' },
    ...descriptor,
  });
  assert.equal(
    staged('package.json').exports['./workbench'],
    './workbench.json',
  );
  assert.deepEqual(readFileSync(build('build')), plain);
  build('npm');
  assert.equal(staged('package.json').exports['./workbench'], undefined);
  assert.equal(existsSync(join(root, 'dist/npm/workbench.json')), false);
});

test('default views cover the projected profile and only use compatible reference fields', (t) => {
  const temp = mkdtempSync(join(tmpdir(), 'pack-default-view-'));
  t.after(() => rmSync(temp, { recursive: true, force: true }));
  const root = join(temp, 'odps');
  const source = 'packages/method-pack/odps';
  const descriptor = JSON.parse(readFileSync(join(source, 'workbench.json')));
  mkdirSync(join(root, 'examples'), { recursive: true });
  for (const name of [
    'package.json',
    'README.md',
    'pack.json',
    ...descriptor.examples,
  ]) {
    writeFileSync(join(root, name), readFileSync(join(source, name)));
  }
  const build = (d) => {
    writeFileSync(join(root, 'workbench.json'), JSON.stringify(d));
    return execFileSync(
      'python3',
      ['tools/method-packs/archive.py', 'build', root],
      { encoding: 'utf8', stdio: 'pipe' },
    ).trim();
  };
  const path = build(descriptor);
  const bytes = readFileSync(path);
  const section = (d, role) =>
    d.defaultView.sections.find((s) => s.role === role);
  for (const mutate of [
    (d) => d.examples.push('examples/missing.json'),
    (d) => d.examples.push(d.examples[0]),
    (d) => d.presentation.types.pop(),
    (d) => (d.presentation.types[0].target.pack.version = 'other'),
    (d) => d.defaultView.sections.pop(),
    (d) => d.defaultView.sections.push(d.defaultView.sections[0]),
    (d) => (section(d, 'input').fields[0].property = 'unknown'),
    (d) => (section(d, 'output').fields[0].versionProperty = 'odps:unknown'),
    (d) => (section(d, 'output').fields[1].link = 'source'),
    (d) => (section(d, 'input').fields[0].link = 'dependencies'),
    (d) => (section(d, 'input').fields[0].link = 'navigate'),
    (d) => (section(d, 'component').fields[0].link = 'navigate'),
    (d) => (section(d, 'input').fields[0].target = 'copied-port'),
    (d) => (d.views = []),
  ]) {
    const changed = structuredClone(descriptor);
    mutate(changed);
    assert.throws(() => build(changed), /Workbench|workbench.json/);
  }
  assert.deepEqual(readFileSync(build(descriptor)), bytes);
  const second = join(root, descriptor.examples[1]);
  const other = JSON.parse(readFileSync(second));
  other.profile.version = 'other';
  writeFileSync(second, JSON.stringify(other));
  assert.throws(() => build(descriptor), /mismatched example profile/);
});

test('display hints fail before rendering even for unused selectors', () => {
  const read = (file) =>
    JSON.parse(readFileSync(join('packages/method-pack/relational', file)));
  const overview = read('workbench.json');
  const profile = read(overview.example).profile;
  const pack = read('pack.json');
  const check = (d, p = pack) => validateDisplayHints(d, p, profile);
  check(overview);
  const old = structuredClone(overview);
  delete old.displayHints;
  check(old);
  const wrong = structuredClone(overview);
  wrong.presentation.profile.version = 'other';
  assert.throws(() => check(wrong), /displayHints.profile/);
  assert.throws(
    () => check(overview, { ...pack, version: '2' }),
    /displayHints.profile/,
  );

  for (const [mutate, message] of [
    [(h) => (h.namespaces[0].type = 'rel:missing'), /type rel:missing/],
    [(h) => (h.namespaces[0].type = 'rel:integer'), /type rel:integer/],
    [
      (h) => (h.namespaces[0].members[1].referenceProperty = 'rel:inputs'),
      /referenceProperty rel:inputs/,
    ],
    [
      (h) => (h.namespaces[0].members[0].nameProperty = 'rel:schema'),
      /nameProperty rel:schema/,
    ],
    [
      (h) => (h.memberBadges[0].constraint = 'rel:pairs'),
      /constraint rel:pairs/,
    ],
    [
      (h) => (h.memberBadges[0].role = 'foundation:source'),
      /role foundation:source/,
    ],
    [(h) => h.memberBadges.push(h.memberBadges[0]), /duplicate selector/],
    [(h) => (h.memberBadges[0].edit = true), /memberBadges/],
  ]) {
    const changed = structuredClone(overview);
    mutate(changed.displayHints);
    assert.throws(() => check(changed), message);
  }
  const unordered = structuredClone(pack);
  unordered.constraints.find((c) => c.id === 'rel:keys').roles[0].ordered =
    false;
  assert.throws(() => check(overview, unordered), /role rel:primary/);
  const foreign = structuredClone(pack);
  foreign.types
    .find((t) => t.id === 'rel:view')
    .properties.find(
      (p) => p.id === 'rel:schema',
    ).value.target.types[0].pack.version = 'other';
  assert.throws(() => check(overview, foreign), /referenceProperty rel:schema/);
});
