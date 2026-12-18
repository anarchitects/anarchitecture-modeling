import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import {
  mkdtempSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { resolve, join } from 'node:path';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { fixtureInputs } from '../conformance/typescript.mjs';
import readers from './readers.json' with { type: 'json' };
import oracle from './oracle.json' with { type: 'json' };
import support from '../binding-candidates/inputs.json' with { type: 'json' };
import { pin, corrected } from './pin.mjs';

const [directory, output, ...receipts] = process.argv.slice(2);
assert.ok(
  directory && output && receipts.length,
  'Supply reader archive directory, output file and producer receipts',
);
const data = fixtureInputs();
const encodings = {};
for (const file of receipts) {
  const r = JSON.parse(readFileSync(file));
  assert.equal(r.sourceRevision ?? r.source, pin.source);
  if (r.baseline) {
    for (const [name, id] of Object.entries(pin.packages))
      assert.equal(r.archives[id.cargoName ?? name].sha256, id.cargo);
    encodings.rust = r.envelopes;
    if (corrected) {
      assert.deepEqual(r.envelopes, oracle.envelopes);
      assert.ok(r.typedEnvelopes);
      encodings['rust-typed'] = r.typedEnvelopes;
    }
  } else {
    for (const [name, id] of Object.entries(pin.packages))
      assert.equal(r.archives['@anarchitects/' + name], id.npm);
    encodings[r.lane] = r.parity.envelopes;
    if (r.browser) encodings.safari = r.browser.parity.envelopes;
  }
}
function archive(path, expected) {
  const bytes = readFileSync(path);
  assert.equal(
    'sha512-' + createHash('sha512').update(bytes).digest('base64'),
    expected,
    path,
  );
  return resolve(path);
}
const temp = mkdtempSync(join(tmpdir(), 'modeling-rollback-'));
const results = [];
try {
  for (const [version, packages] of Object.entries(readers)) {
    const app = join(temp, version);
    mkdirSync(app);
    writeFileSync(
      join(app, 'package.json'),
      '{"private":true,"type":"module"}',
    );
    const files = Object.entries(packages).map(([name, sri]) =>
      archive(
        join(
          directory,
          name.replace('@', '').replace('/', '-') + '-' + version + '.tgz',
        ),
        sri,
      ),
    );
    files.push(
      archive(
        join('dist/binding-inputs/support', support.support.tslib.filename),
        support.support.tslib.integrity,
      ),
    );
    execFileSync(
      'npm',
      [
        'install',
        '--offline',
        '--ignore-scripts',
        '--no-fund',
        '--no-audit',
        ...files,
      ],
      {
        cwd: app,
        env: {
          PATH: process.env.PATH,
          HOME: temp,
          npm_config_cache: join(app, 'cache'),
        },
      },
    );
    const req = createRequire(join(app, 'package.json'));
    const reader = await import(
      pathToFileURL(req.resolve('@anarchitects/modeling-metamodel'))
    );
    for (const [producer, envelopes] of Object.entries(encodings)) {
      for (const [envelope, encoded] of Object.entries(envelopes)) {
        const bytes = Buffer.from(encoded, 'hex');
        const padded = new Uint8Array(bytes.length + 7);
        padded.set(bytes, 3);
        const view = padded.subarray(3, -4);
        const r = reader.decodeDocument(view, data.context);
        assert.equal(r.source, view);
        assert.deepEqual(Buffer.from(view), bytes);
        if (envelope === 'strict') {
          assert.equal(r.status, 'decoded');
          const replay = reader.prepareSessionCommand(
            reader.openDocumentSession(r.checkpoint),
            data.command,
            data.context,
          );
          assert.equal(replay.status, 'replayed');
        } else {
          assert.equal(r.status, 'not-decoded');
          assert.equal(r.reason, 'unsupported-format');
        }
        results.push({
          producer,
          reader: version,
          entry: 'decodeDocument',
          envelope,
          sha256: createHash('sha256').update(bytes).digest('hex'),
          byteOffset: view.byteOffset,
          status: r.status,
          reason: r.reason,
          sourceRetained: true,
        });
        if (envelope === 'authoring' && version === '0.0.3') {
          const restored = reader.decodeAuthoringDocument(view, data.authoring);
          const reference = reader.decodeAuthoringDocument(
            Uint8Array.from(Buffer.from(oracle.envelopes.authoring, 'hex')),
            data.authoring,
          );
          assert.deepEqual(
            [
              restored.status,
              restored.reason,
              restored.assessment?.admission,
              restored.diagnostics,
            ],
            [
              reference.status,
              reference.reason,
              reference.assessment?.admission,
              reference.diagnostics,
            ],
          );
          assert.equal(restored.source, view);
          assert.deepEqual(Buffer.from(view), bytes);
          results.push({
            ...results.at(-1),
            entry: 'decodeAuthoringDocument',
            status: restored.status,
            admission: restored.assessment?.admission,
            reason: restored.reason,
            diagnostics: restored.diagnostics,
            referenceStatus: reference.status,
          });
        }
      }
    }
  }
  writeFileSync(
    output,
    JSON.stringify({ source: pin.source, readers, results }, null, 2) + '\n',
  );
  console.log(results.length + ' rollback reads verified');
} finally {
  rmSync(temp, { recursive: true, force: true });
}
