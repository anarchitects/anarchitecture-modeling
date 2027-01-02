import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import {
  copyFileSync,
  mkdirSync,
  realpathSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { safari } from './browser.mjs';
import { connected, race, scenarios } from './scenarios.mjs';
import { multiplicities } from './multiplicities.mjs';
import { fixture } from './fixture.mjs';
import { hostTarget } from '../../bindings/node/loader.mjs';
import { digest } from '../boundaries/policy.mjs';

const read = (file) => JSON.parse(readFileSync(file));
const proof = read('dist/workbench/proof.json');
const archive = resolve('dist/workbench', proof.file);
assert.equal(digest(readFileSync(archive)), proof.sha256);
assert.ok(proof.platforms.includes(hostTarget()));
assert.equal(
  digest(readFileSync(join('dist/workbench', proof.rust.file))),
  proof.rust.sha256,
);
const cwd = realpathSync(mkdtempSync(join(tmpdir(), 'workbench-consumer-')));
try {
  writeFileSync(join(cwd, 'package.json'), '{"private":true,"type":"module"}');
  execFileSync(
    'npm',
    [
      'install',
      '--ignore-scripts',
      '--no-audit',
      '--no-fund',
      '--prefer-offline',
      archive,
      '@anarchitects/method-pack-er@0.0.1',
      '@anarchitects/method-pack-relational@0.0.1',
    ],
    { cwd, stdio: 'inherit' },
  );
  // Exercise the new Metamodel overload before publication. Keep the
  // Workbench install and its registry dependency checks independent.
  const examples = join(cwd, 'examples');
  const metamodel = join(
    examples,
    'node_modules/@anarchitects/modeling-metamodel',
  );
  mkdirSync(metamodel, { recursive: true });
  const pack = join(cwd, 'metamodel.tgz');
  execFileSync('yarn', [
    'workspace',
    '@anarchitects/modeling-metamodel',
    'pack',
    '--out',
    pack,
  ]);
  execFileSync('tar', ['-xzf', pack, '--strip-components=1', '-C', metamodel]);
  for (const example of ['atomic-creation.mjs', 'guarded-deletion.mjs']) {
    copyFileSync(join('tools/workbench', example), join(examples, example));
    execFileSync(process.execPath, [example, '--workspace'], {
      cwd: examples,
      stdio: 'inherit',
    });
  }
  copyFileSync('tools/workbench/consumer.mts', join(cwd, 'consumer.mts'));
  execFileSync(
    resolve('node_modules/.bin/tsc'),
    [
      '--strict',
      '--noEmit',
      '--module',
      'nodenext',
      '--target',
      'es2022',
      'consumer.mts',
    ],
    { cwd, stdio: 'inherit' },
  );
  writeFileSync(
    join(cwd, 'load.mjs'),
    `
    export * as api from '@anarchitects/modeling-workbench';
    export * as native from '@anarchitects/modeling-workbench/native';
    export * as web from '@anarchitects/modeling-workbench/wasm';
  `,
  );
  const root = join(cwd, 'node_modules/@anarchitects/modeling-workbench');
  const { api, native, web } = await import(
    pathToFileURL(join(cwd, 'load.mjs'))
  );
  assert.equal(api, native);
  const { context, session } = fixture('logical');
  const pins = context.runtime;
  function checkRuntime(binding) {
    assert.deepEqual(binding.runtime(), pins);
    // Published and previous workspace hosts must opt in to the new tuple.
    for (const metamodel of ['0.1.1', '0.1.2', '0.1.3']) {
      const stale = { ...context, runtime: { ...pins, metamodel } };
      assert.deepEqual(binding.execute(stale, session, { kind: 'project' }), {
        ok: false,
        error: { code: 'runtime-mismatch' },
      });
    }
  }
  checkRuntime(api);
  const metadata = JSON.parse(
    execFileSync('cargo', [
      'metadata',
      '--locked',
      '--no-deps',
      '--format-version',
      '1',
    ]),
  );
  for (const name of ['core', 'metamodel', 'workbench']) {
    assert.equal(
      metadata.packages.find((p) => p.name === 'anarchitects-modeling-' + name)
        .version,
      pins[name],
    );
  }
  for (const bad of [
    { a: undefined },
    [NaN],
    new Map(),
    {
      toJSON() {
        return 1;
      },
    },
    Array(1).concat(1), // Deliberately leave a hole before the first value.
    { n: 2 ** 54 },
  ])
    assert.throws(() => api.execute({}, bad, {}), TypeError);

  const hostTrace = [];
  const execute = (context, session, request) => {
    const result = api.execute(context, session, request);
    hostTrace.push([{ context, session, request }, result]);
    return result;
  };
  race(execute);
  const reference = await scenarios(api, execute);
  const endpoints = multiplicities(api.execute, cwd);
  const all = [...reference, ...hostTrace, ...endpoints];
  const lines = execFileSync(
    'python3',
    ['tools/workbench/native.py', 'compare'],
    {
      input: all.map(([v]) => JSON.stringify(v)).join('\n') + '\n',
      encoding: 'utf8',
      maxBuffer: 8 * 1024 * 1024,
    },
  )
    .trim()
    .split('\n');
  assert.deepEqual(
    lines.map((s) => JSON.parse(s)),
    all.map(([, r]) => r),
  );
  console.log(
    hostTarget(),
    all.length,
    'Rust and installed Node results matched, including host and competing commits',
  );

  assert.throws(() => web.runtime(), /await init/);
  const fetch = globalThis.fetch;
  let count = 0;
  try {
    globalThis.fetch = async (url) => {
      assert.equal(
        url.href,
        pathToFileURL(join(root, 'wasm/backend_bg.wasm')).href,
      );
      if (++count === 1) return new Response(null, { status: 503 });
      return new Response(readFileSync(url), {
        headers: { 'Content-Type': 'application/wasm' },
      });
    };
    await assert.rejects(web.init(), /503/);
    await Promise.all([web.init(), web.init()]);
    assert.equal(count, 2);
  } finally {
    globalThis.fetch = fetch;
  }
  checkRuntime(web);
  assert.deepEqual(multiplicities(web.execute, cwd), endpoints);
  console.log(
    endpoints.length,
    'endpoint multiplicity traces matched across Rust, Node and WASM',
  );
  assert.deepEqual(await scenarios(web, api.execute), reference);
  console.log(reference.length, 'installed WASM results matched in Node');
  if (process.argv.includes('--safari')) {
    const report = await safari(
      root,
      connected(api.execute),
      endpoints.map(([input]) => input),
    );
    assert.deepEqual(
      report.endpoints,
      endpoints.map(([, result]) => result),
    );
    console.log(endpoints.length, 'endpoint projections matched in Safari');
    assert.deepEqual(report.runtime, pins);
    assert.deepEqual(report.traces, reference);
    console.log(
      report.agent,
      reference.length,
      'browser results matched over HTTP',
    );
  }
} finally {
  rmSync(cwd, { recursive: true, force: true });
}
