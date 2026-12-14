import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  writeFileSync,
} from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const [phase, sharedPath] = process.argv.slice(2);
assert.ok(['baseline', 'candidate', 'rollback'].includes(phase) && sharedPath);
const shared = realpathSync(sharedPath);
assert.ok(
  !existsSync(join(shared, phase + '.json')),
  'Use a fresh phase result',
);
const sha = execFileSync('git', ['rev-parse', 'HEAD'], {
  encoding: 'utf8',
}).trim();
assert.equal(sha, 'bc07f26ab5742a8d93e5d331d1c1b0545ad0bd45');
const fromConsumer = createRequire(resolve('package.json'));
const { build } = fromConsumer('esbuild');
const expected = phase === 'candidate' ? '0.0.4' : '0.0.3';
for (const name of ['modeling-core', 'modeling-metamodel']) {
  assert.equal(
    fromConsumer('@anarchitects/' + name + '/package.json').version,
    expected,
  );
}
const root = mkdtempSync(join(realpathSync(tmpdir()), 'modeling155-host-'));
const extensions = join(root, 'extensions');
const companion = join(root, 'probe');
mkdirSync(companion);
writeFileSync(
  join(companion, 'package.json'),
  JSON.stringify({
    name: 'modeling-consumer-proof',
    publisher: 'local',
    version: '0.0.0',
    engines: { vscode: '^1.147.0' },
  }),
);
const tests = join(companion, 'tests.cjs');
const buildResult = await build({
  stdin: {
    contents: readFileSync(new URL('./host.mjs', import.meta.url), 'utf8'),
    resolveDir: process.cwd(),
  },
  bundle: true,
  platform: 'node',
  format: 'cjs',
  conditions: ['@archimatrix/source'],
  target: 'node24',
  external: ['vscode'],
  outfile: tests,
  metafile: true,
});
for (const name of ['modeling-core', 'modeling-metamodel']) {
  assert.ok(
    Object.keys(buildResult.metafile.inputs).some((path) =>
      path.startsWith('node_modules/@anarchitects/' + name + '/dist/'),
    ),
  );
}
const bundle = createHash('sha256')
  .update(readFileSync('apps/archimate-vscode/dist/extension.cjs'))
  .digest('hex');
const config = join(root, 'probe.json');
writeFileSync(config, JSON.stringify({ phase, shared, extensions, bundle }));
const env = { ...process.env, MODELING_CONSUMER_RUN: config };
for (const key of Object.keys(env)) {
  if (
    key.startsWith('VSCODE_') ||
    key === 'ELECTRON_RUN_AS_NODE' ||
    key === 'NODE_OPTIONS'
  )
    delete env[key];
}
const cli = process.env.ARCHIMATRIX_VSCODE_CLI || 'code';
const profile = join(root, 'profile');
mkdirSync(join(profile, 'User'), { recursive: true });
writeFileSync(
  join(profile, 'User/settings.json'),
  JSON.stringify({
    'telemetry.telemetryLevel': 'off',
    'update.mode': 'none',
    'extensions.autoUpdate': false,
    'extensions.autoCheckUpdates': false,
    'workbench.startupEditor': 'none',
  }),
);
const args = ['--user-data-dir', profile, '--extensions-dir', extensions];
execFileSync(
  cli,
  [...args, '--install-extension', resolve('dist/archimatrix.vsix')],
  { env, stdio: 'inherit', timeout: 90000 },
);
execFileSync(
  cli,
  [
    ...args,
    '--wait',
    '--new-window',
    '--skip-welcome',
    '--disable-updates',
    '--extensionDevelopmentPath=' + companion,
    '--extensionTestsPath=' + tests,
  ],
  { env, stdio: 'inherit', timeout: 120000 },
);
assert.equal(
  JSON.parse(readFileSync(join(shared, phase + '.json'))).phase,
  phase,
);
