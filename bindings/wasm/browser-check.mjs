// Run the built browser entries over loopback HTTP in a real Safari session.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { once } from 'node:events';
import {
  createReadStream,
  existsSync,
  realpathSync,
  readFileSync,
  writeFileSync,
} from 'node:fs';
import { createServer } from 'node:http';
import { extname, resolve, sep } from 'node:path';
import { randomUUID } from 'node:crypto';
import {
  fixtureCalls,
  fixtureInputs,
  referenceEntries,
} from '../../tools/conformance/typescript.mjs';
import { pathToFileURL } from 'node:url';

import { parseArgs } from 'node:util';
import { publishedReference } from '../../tools/conformance/published-reference.mjs';
import { stageCandidates } from './stage.mjs';

const {
  values: { reference, root, installed, parity, report: reportFile },
  positionals: captures,
} = parseArgs({
  options: {
    reference: { type: 'string' },
    root: { type: 'string' },
    installed: { type: 'string' },
    parity: { type: 'string' },
    report: { type: 'string' },
  },
  allowPositionals: true,
});
// Historical opt-in archives carry their own TypeScript roots. New candidates
// and standalone adapters need the independent published pair by default.
const entries = installed && installedEntries(installed);
const external = reference && reference !== 'workspace';
assert.ok(
  external ? ['source', 'registry'].includes(reference) && root : !root,
  'Supply the pinned source or registry reference and its root together',
);
using standalone =
  !external && (!entries || entries.rustRoots) ? publishedReference() : null;
const kind = standalone ? 'registry' : external && reference;
const referenceRoot = standalone?.root ?? (root && realpathSync(root));
const selected = kind && (await referenceEntries(kind, referenceRoot));
const {
  imports,
  roots,
  rustRoots = false,
} = entries || stageCandidates(referenceRoot);
function installedEntries(app) {
  const imports = {},
    roots = new Map();
  const contracts = new Set();
  for (const name of ['modeling-core', 'modeling-metamodel']) {
    const dir = resolve(app, 'node_modules/@anarchitects', name);
    const pkg = JSON.parse(readFileSync(resolve(dir, 'package.json')));
    const rootEntry = pkg.exports['.'];
    contracts.add(Boolean(rootEntry.node));
    const browserEntry = rootEntry.default?.import ?? rootEntry.import;
    imports[pkg.name] = '/' + name + '/' + browserEntry.slice(2);
    imports[pkg.name + '/wasm'] =
      '/' + name + '/' + pkg.exports['./wasm'].import.slice(2);
    roots.set('/' + name + '/wasm/', resolve(dir, 'wasm'));
    if (!rootEntry.node) roots.set('/' + name + '/dist/', resolve(dir, 'dist'));
  }
  assert.equal(
    contracts.size,
    1,
    'Expected one root contract for the installed pair',
  );
  return { imports, roots, rustRoots: contracts.has(true) };
}
assert.ok(
  !rustRoots || selected,
  'Rust-backed Safari checks need an independent pinned reference',
);
const scopes = {};
const referenceModules = [];
for (const name of ['modeling-core', 'modeling-metamodel']) {
  const prefix = selected ? '/reference/' + name + '/' : '/' + name + '/dist/';
  if (selected)
    roots.set(
      prefix,
      resolve(referenceRoot, 'node_modules/@anarchitects', name, 'dist'),
    );
  imports['reference/' + name] = prefix + 'index.js';
  if (selected)
    scopes[prefix] = {
      '@anarchitects/modeling-core': '/reference/modeling-core/index.js',
    };
  if (!selected)
    referenceModules.push(
      await import(pathToFileURL(resolve(roots.get(prefix), 'index.js'))),
    );
}
const [core, meta] = selected
  ? [selected.core, selected.meta]
  : referenceModules;
// Exercise the ER companion in both runtimes without opening the example model.
async function notationCases() {
  const entry = installed
    ? resolve(
        installed,
        'node_modules/@anarchitects/modeling-metamodel/native/index.mjs',
      )
    : resolve('packages/modeling-metamodel/dist/index.js');
  const native = await import(pathToFileURL(entry));
  // Historical installed pairs predate this additive API.
  if (installed && !Object.hasOwn(native, 'validateNotationRegistry'))
    return {};
  const pack = JSON.parse(readFileSync('packages/method-pack/er/pack.json'));
  const {
    presentation: { profile },
    notations,
  } = JSON.parse(readFileSync('packages/method-pack/er/workbench.json'));
  const composed = native.composeModelingProfile(profile, [pack]);
  assert.equal(composed.ok, true);
  const theme = { id: 'paper', tokens: { paper: '#ffffff', ink: '#18273c' } };
  const broken = structuredClone(notations);
  const connector = broken.find((d) => d.type.kind === 'relationship');
  connector.defaults = {
    shape: 'line',
    fillToken: 'paper',
    strokeToken: 'ink',
    textToken: 'ink',
  };
  const unused = {
    ...connector,
    reference: { ...connector.reference, id: 'er:unused' },
  };
  const cases = [
    [{}, []],
    [{ registry: notations, theme }, []],
    [{ registry: broken, theme }, Array(3).fill('notation.invalid-definition')],
    [
      { registry: [...notations, unused] },
      Array(3).fill('notation.invalid-definition'),
    ],
    [
      {
        registry: notations,
        theme: { id: 'paper', tokens: { ink: '#18273c' } },
      },
      ['notation.missing-theme-token'],
    ],
  ].map(([options, codes]) => {
    const expected = native.validateNotationRegistry({
      composition: composed.value,
      ...options,
    });
    assert.equal(expected.ok, codes.length === 0);
    if (!expected.ok)
      assert.deepEqual(
        expected.diagnostics.map((d) => d.code),
        codes,
      );
    return { options, expected };
  });
  return { profile, pack, cases };
}
const fixtures = JSON.stringify({
  notation: await notationCases(),
  calls: fixtureCalls(core, meta),
  data: fixtureInputs(),
  captures: captures.length,
  rustRoots,
  ...(parity && {
    oracle: JSON.parse(readFileSync(parity)),
    control: JSON.parse(
      readFileSync('fixtures/conformance/v1/wrong-expectation.json'),
    )[0],
  }),
});

const requests = {};
const nonce = randomUUID();
const { promise, resolve: finish, reject: fail } = Promise.withResolvers();
const server = createServer(async (req, res) => {
  const path = new URL(req.url, 'http://localhost').pathname;
  res.setHeader('Cache-Control', 'no-store');
  if (path === '/' + nonce) {
    res.setHeader('Content-Type', 'text/html');
    return res.end(`<!doctype html><meta charset="utf-8"><title>Modeling Foundation WASM proof</title><script type="importmap">${JSON.stringify({ imports, scopes })}</script><body>Running the browser proof…<script type="module">
    let report;
    try {const suite=await import('/suite.mjs'); report=await suite.run();}
    catch(error) {report={error:String(error),stack:error.stack};}
    report.userAgent=navigator.userAgent;
    await fetch('/result/${nonce}',{method:'POST',body:JSON.stringify(report)});
    document.body.textContent=report.error ?? 'Modeling Foundation WASM proof passed. You can close this tab.';
    </script>`);
  }
  if (path === '/result/' + nonce && req.method === 'POST') {
    try {
      let body = '';
      for await (const chunk of req) {
        body += chunk;
        if (body.length > (parity ? 256000 : 16000))
          throw new Error('Invalid result size');
      }
      finish(JSON.parse(body));
    } catch (error) {
      fail(error);
    }
    return res.end();
  }
  if (path === '/fixtures') return res.end(fixtures);
  let file;
  if (path === '/suite.mjs') file = resolve('bindings/wasm/browser-suite.mjs');
  if (path === '/parity.mjs' && parity)
    file = resolve('tools/binding-parity/replay.mjs');
  const capture = /^\/captures\/(\d+)$/.exec(path);
  if (capture) file = captures[Number(capture[1])];
  for (const [prefix, root] of roots) {
    if (!path.startsWith(prefix)) continue;
    const candidate = resolve(root, path.slice(prefix.length));
    if (candidate.startsWith(root + sep)) file = candidate;
  }
  if (!file || !existsSync(file)) {
    res.writeHead(404);
    return res.end();
  }
  if (extname(file) === '.wasm') {
    requests[path] = (requests[path] ?? 0) + 1;
    if (path.includes('metamodel') && requests[path] <= 2) {
      res.writeHead(requests[path] === 1 ? 503 : 200, {
        'Content-Type': 'application/wasm',
      });
      return res.end('invalid module');
    }
  }
  res.setHeader(
    'Content-Type',
    {
      '.mjs': 'text/javascript',
      '.js': 'text/javascript',
      '.wasm': 'application/wasm',
    }[extname(file)] ?? 'text/plain',
  );
  createReadStream(file)
    .on('error', () => res.destroy())
    .pipe(res);
});
const listen = async (s) => {
  s.listen(0, '127.0.0.1');
  await once(s, 'listening');
  return s.address().port;
};
const port = await listen(server);
const timeout = setTimeout(
  () =>
    fail(
      new Error('Safari did not return its proof result within four minutes.'),
    ),
  240000,
);
try {
  assert.equal(process.platform, 'darwin');
  assert.equal(process.arch, 'arm64');
  const os = execFileSync('sw_vers', ['-productVersion'], {
    encoding: 'utf8',
  }).trim();
  assert.equal(os, '27.2.1');
  execFileSync('open', [
    '-b',
    'com.apple.Safari',
    'http://127.0.0.1:' + port + '/' + nonce,
  ]);
  const result = await promise;
  assert.ok(!result.error, result.error + '\n' + result.stack);
  assert.match(result.userAgent, /Version\/27\.2(?:\s|\.)[^]*Safari\//);
  assert.deepEqual(requests, {
    '/modeling-core/wasm/backend_bg.wasm': 1,
    '/modeling-metamodel/wasm/backend_bg.wasm': 3,
  });
  const report = {
    reference: kind || 'installed',
    os,
    arch: process.arch,
    ...result,
    requests,
  };
  writeFileSync(
    reportFile ?? `dist/wasm-bindings/safari-proof-${kind || 'installed'}.json`,
    JSON.stringify(report, null, 2) + '\n',
  );
  if (parity) console.log('Safari parity receipt written');
  else console.log(report);
} finally {
  clearTimeout(timeout);
  server.close();
  server.closeAllConnections();
}
