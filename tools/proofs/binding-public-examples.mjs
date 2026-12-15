// Run the archived consumer documentation from a fresh external npm installation.
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import {
  mkdtempSync,
  readFileSync,
  readdirSync,
  realpathSync,
  writeFileSync,
} from 'node:fs';
import { createServer } from 'node:http';
import { stripTypeScriptTypes } from 'node:module';
import { join, resolve } from 'node:path';
import { quickStart } from '../publishing/documentation.mjs';

const [appArg, pairArg, reportPath, pinFile, mode = 'safari'] =
  process.argv.slice(2);
assert.ok(['safari', 'node'].includes(mode));
assert.ok(
  appArg && pairArg && reportPath,
  'Supply installed app, candidate pair and new report path',
);
const app = realpathSync(appArg);
const pair = realpathSync(pairArg);
const pin = pinFile && JSON.parse(readFileSync(pinFile));
const ledger =
  !pin &&
  JSON.parse(
    readFileSync(
      new URL(
        '../../docs/proofs/corrected-binding-parity-ledger.json',
        import.meta.url,
      ),
    ),
  );
const lock = JSON.parse(readFileSync(join(app, 'package-lock.json')));
const hash = (bytes, algorithm, encoding) =>
  createHash(algorithm).update(bytes).digest(encoding);
const assets = new Map(),
  imports = {},
  examples = [];
const archives = {};
const versions = [];
for (const name of [
  '@anarchitects/modeling-core',
  '@anarchitects/modeling-metamodel',
]) {
  const short = name.split('/')[1];
  const historical =
    ledger &&
    ledger.lanes['darwin-arm64'].packages.find(
      (entry) => entry.package === name,
    );
  const dir = join(app, 'node_modules', name);
  assert.equal(realpathSync(dir), dir);
  const pkg = JSON.parse(readFileSync(join(dir, 'package.json')));
  const archive = pin ? pin.packages[short].npm : historical.archive;
  const locked = lock.packages['node_modules/' + name];
  // Older pins identify the archive by digest and predate the npmVersion field.
  const expectedVersion =
    pin?.packages[short].npmVersion ?? historical?.version ?? locked.version;
  assert.equal(locked.version, expectedVersion);
  assert.equal(pkg.version, expectedVersion);
  versions.push(expectedVersion);
  const bytes = readFileSync(
    join(pair, short, 'anarchitects-' + short + '-' + pkg.version + '.tgz'),
  );
  assert.equal(hash(bytes, 'sha256', 'hex'), archive);
  assert.equal(locked.integrity, 'sha512-' + hash(bytes, 'sha512', 'base64'));
  archives[name] = archive;
  const readme = quickStart(readFileSync(join(dir, 'README.md'), 'utf8'));
  examples.push({
    name: short + '-readme',
    source: readme.source,
    expected: readme.output,
  });
  const prefix = '/' + short + '/';
  const wasmEntry = pkg.exports['./wasm'].import;
  const browserEntry = pkg.exports['.'].default?.import ?? wasmEntry;
  assert.equal(
    browserEntry,
    wasmEntry,
    'Browser examples use the installed WASM entry',
  );
  imports[name] = prefix + browserEntry.slice('./wasm/'.length);
  imports[name + '/wasm'] = prefix + wasmEntry.slice('./wasm/'.length);
  for (const file of readdirSync(join(dir, 'wasm'))) {
    if (file.endsWith('.mjs') || file.endsWith('.wasm'))
      assets.set(prefix + file, readFileSync(join(dir, 'wasm', file)));
  }
}
const shipped = join(
  app,
  'node_modules/@anarchitects/modeling-metamodel/docs/examples',
);
for (const file of readdirSync(shipped)
  .filter((name) => name.endsWith('.mts'))
  .sort()) {
  examples.push({
    name: file.slice(0, -4),
    source: stripTypeScriptTypes(readFileSync(join(shipped, file), 'utf8')),
  });
}
assert.equal(
  examples.length,
  7,
  'Expected two packed README quick starts and five shipped examples',
);
// Execute the same ordered checkpoints through each installed entry. The second
// input changes only the element name/type order at the first differing offset.
function offlineOrders({ bytes, context }, decode, encode) {
  const text = new TextDecoder().decode(bytes);
  const reordered = text.replace(
    /"name":"Item","type":("[^"]+")/,
    '"type":$1,"name":"Item"',
  );
  if (reordered === text)
    throw Error('Field-order control did not change the input');
  return [bytes, new TextEncoder().encode(reordered)].map((source) => {
    const read = decode(source, context);
    if (
      read.status !== 'decoded' ||
      read.source !== source ||
      read.classification !== 'unsupported'
    )
      throw Error('Offline decode or source retention failed');
    const written = encode(read.checkpoint, context);
    if (
      written.status !== 'encoded' ||
      written.classification !== 'unsupported' ||
      written.bytes.length !== source.length ||
      !written.bytes.every((v, i) => v === source[i])
    )
      throw Error('Offline re-encoding changed the ordered checkpoint');
    return {
      hex: Array.from(written.bytes, (v) =>
        v.toString(16).padStart(2, '0'),
      ).join(''),
      classification: read.classification,
      assessment: read.assessment,
    };
  });
}
if (pin) {
  const external = examples.find((e) => e.name === 'external-references');
  examples.push({
    name: 'offline-field-order',
    source:
      external.source +
      '\nconsole.log(JSON.stringify((' +
      offlineOrders.toString() +
      ')(readerFixtures.external, decodeDocument, encodeDocument)));',
  });
}
const guide = readFileSync(
  new URL('../../docs/consumer/binding-candidates.md', import.meta.url),
  'utf8',
);
const snippets = [...guide.matchAll(/^```js\n([\s\S]*?)\n```$/gm)].map(
  (match) => match[1],
);
assert.equal(
  snippets.length,
  3,
  'Expected root, native and browser guide snippets',
);
function guideExample(source, expected) {
  return { name: 'installation-guide', source, expected };
}
const scratch = mkdtempSync(join(app, 'public-examples-'));
const results = {};
for (const lane of ['root', 'native']) {
  results[lane] = {};
  const snippet =
    lane === 'root'
      ? guideExample(snippets[0], versions.join(' ') + ' 001\ncatalog')
      : guideExample(snippets[1], '001\ncatalog');
  for (const { name, source, expected } of [...examples, snippet]) {
    const file = join(scratch, name + '.mjs');
    const code =
      lane === 'root'
        ? source
        : source.replaceAll(
            /(['"])(@anarchitects\/modeling-(?:core|metamodel))\1/g,
            '$1$2/native$1',
          );
    writeFileSync(file, code);
    const child = spawnSync(process.execPath, [file], {
      cwd: app,
      encoding: 'utf8',
    });
    if (child.error) throw child.error;
    const output = child.stdout.trim();
    const error =
      child.stderr.match(/^Error: (.*)$/m)?.[1] ?? child.stderr.trim();
    results[lane][name] =
      child.status === 0 && (expected === undefined || output === expected)
        ? { ok: true, output }
        : { ok: false, error: error || 'Unexpected output: ' + output };
  }
}
async function runSafari() {
  const browserExamples = [
    ...examples,
    guideExample(snippets[2], '001\ncatalog'),
  ];
  for (const { name, source } of browserExamples)
    assets.set('/examples/' + name + '.mjs', source);
  const nonce = randomUUID();
  const { promise, resolve: done, reject: fail } = Promise.withResolvers();
  const page = `<!doctype html><meta charset="utf-8"><title>Modeling public examples</title>
<script type="importmap">${JSON.stringify({ imports })}</script>
<script type="module">
const results = {};
try {
  const core = await import('@anarchitects/modeling-core');
  const meta = await import('@anarchitects/modeling-metamodel');
  await Promise.all([core.init(),meta.init()]);
  for(const {name,expected} of ${JSON.stringify(browserExamples.map(({ name, expected }) => ({ name, expected })))}) {
    const log = console.log, lines = [];
    console.log = (...args) => lines.push(args.join(' '));
    try {
      await import('/examples/'+name+'.mjs');
      const output=lines.join('\\n');
      if(expected !== undefined && output !== expected) throw Error('Unexpected output: '+output);
      results[name] = {ok:true,output};
    } catch(e) { results[name]={ok:false,error:e.message}; }
    finally {console.log=log;}
  }
  await fetch('/${nonce}',{method:'POST',body:JSON.stringify({results,agent:navigator.userAgent})});
} catch(e) {await fetch('/${nonce}',{method:'POST',body:JSON.stringify({error:e.message})});}
</script>`;
  const server = createServer(async (req, res) => {
    if (req.url === '/' + nonce && req.method === 'POST') {
      try {
        let body = '';
        for await (const chunk of req) body += chunk;
        const reply = JSON.parse(body);
        res.end();
        done(reply);
      } catch (e) {
        res.writeHead(400).end();
        fail(e);
      }
    } else if (req.url === '/' + nonce) {
      res.setHeader('content-type', 'text/html; charset=utf-8');
      res.end(page);
    } else if (assets.has(req.url)) {
      res.setHeader(
        'content-type',
        req.url.endsWith('.wasm') ? 'application/wasm' : 'text/javascript',
      );
      res.end(assets.get(req.url));
    } else res.writeHead(404).end();
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const timeout = setTimeout(() => fail(Error('Safari timed out')), 90000);
  try {
    execFileSync('open', [
      '-b',
      'com.apple.Safari',
      'http://127.0.0.1:' + server.address().port + '/' + nonce,
    ]);
    const reply = await promise;
    assert.ok(!reply.error, reply.error);
    assert.match(reply.agent, /Version\/27\.2 Safari\//);
    assert.deepEqual(
      Object.keys(reply.results).sort(),
      browserExamples.map((e) => e.name).sort(),
    );
    results.safari = reply.results;
    return reply.agent;
  } finally {
    clearTimeout(timeout);
    server.close();
    server.closeAllConnections();
  }
}
const browser = mode === 'safari' ? await runSafari() : undefined;
if (pin) {
  const oracle = results.root['offline-field-order'];
  assert.ok(oracle.ok, oracle.error);
  const readOrders = (outcome) => JSON.parse(outcome.output.split('\n').at(-1));
  const reference = readOrders(oracle);
  const digests = reference.map(({ hex }) =>
    hash(Buffer.from(hex, 'hex'), 'sha256', 'hex'),
  );
  assert.deepEqual(digests, [
    '2b1b00801680eb7bad4966ed9ee92091254156c89bc5ec827fd13314ddc97ed0',
    '5240ff42863ef648b49d7be8bf2696ed06dc95981c32c1eec958b9dbcc6fa552',
  ]);
  for (const records of Object.values(results)) {
    const proof = records['offline-field-order'];
    if (proof.ok) {
      assert.deepEqual(readOrders(proof), reference);
      records['offline-field-order'] = { ok: true, sha256: digests };
    }
  }
}
writeFileSync(
  resolve(reportPath),
  JSON.stringify(
    {
      source: pin ? pin.source : ledger.source,
      archives,
      node: process.version,
      browser,
      results,
    },
    null,
    2,
  ) + '\n',
  { flag: 'wx' },
);
for (const [lane, records] of Object.entries(results)) {
  for (const [name, outcome] of Object.entries(records)) {
    if (!outcome.ok) {
      console.error(lane, name, outcome.error);
      process.exitCode = 1;
    }
  }
}
