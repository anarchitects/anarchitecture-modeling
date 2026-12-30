// Run existing synthetic fixtures with the published bindings in a clean npm app.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import {
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import lock from '../method-packs/consumer/npm-lock.json' with { type: 'json' };

const suites = [
  'dimensional-proof',
  'relational-proof',
  'endpoint-member-groups',
  'semantic-comparison',
  'document-codec',
];
const entries = ['native', 'wasm'];
const app = realpathSync(mkdtempSync(join(tmpdir(), 'pack-contracts-')));
const write = (file, data) => writeFileSync(join(app, file), data);

try {
  write('package.json', JSON.stringify(lock.packages['']));
  write('package-lock.json', JSON.stringify(lock));
  execFileSync(
    'npm',
    [
      'ci',
      '--ignore-scripts',
      '--omit=dev',
      '--no-audit',
      '--no-fund',
      '--prefer-offline',
    ],
    {
      cwd: app,
      stdio: 'inherit',
    },
  );

  // Node has no file: fetch. Serve only the two installed WASM binaries.
  write(
    'init.mjs',
    `
    import { readFileSync } from 'node:fs';
    import { init as core } from '@anarchitects/modeling-core/wasm';
    import { init as meta } from '@anarchitects/modeling-metamodel/wasm';
    const allowed = ['core', 'metamodel'].map(name =>
      new URL('./node_modules/@anarchitects/modeling-' + name + '/wasm/backend_bg.wasm', import.meta.url).href
    );
    const saved = globalThis.fetch;
    try {
      globalThis.fetch = async url => {
        if (!allowed.includes(url.href))
          throw new Error('Unexpected WASM resource');
        return new Response(readFileSync(url), {
          headers: { 'Content-Type': 'application/wasm' },
        });
      };
      await Promise.all([core(), meta()]);
    } finally {
      globalThis.fetch = saved;
    }
  `,
  );

  for (const suite of suites) {
    const file = suite + '.spec.ts';
    const source = readFileSync(
      join('packages/modeling-metamodel/src/lib', file),
      'utf8',
    );
    for (const entry of entries) {
      // Only redirect import sources. Keep the fixture data and assertions intact.
      const body = source
        .replaceAll(
          "from '../index.js'",
          `from '@anarchitects/modeling-metamodel/${entry}'`,
        )
        .replaceAll(
          "from '@anarchitects/modeling-core'",
          `from '@anarchitects/modeling-core/${entry}'`,
        );
      for (const name of ['core', 'metamodel'])
        assert.ok(
          body.includes(`from '@anarchitects/modeling-${name}/${entry}'`),
          file,
        );
      write(
        entry + '-' + file,
        (entry === 'wasm' ? "import './init.mjs';\n" : '') + body,
      );
    }
  }
  const report = join(app, 'results.json');
  execFileSync(
    'yarn',
    [
      'vitest',
      'run',
      '--root',
      app,
      '--globals',
      '--reporter=default',
      '--reporter=json',
      '--outputFile.json=' + report,
    ],
    {
      stdio: 'inherit',
    },
  );
  const result = JSON.parse(readFileSync(report));
  assert.equal(result.testResults.length, suites.length * entries.length);
  for (const suite of result.testResults) {
    assert.ok(suite.assertionResults.length > 0, suite.name);
    assert.ok(
      suite.assertionResults.every((test) => test.status === 'passed'),
      suite.name,
    );
  }
} finally {
  rmSync(app, { recursive: true, force: true });
}
