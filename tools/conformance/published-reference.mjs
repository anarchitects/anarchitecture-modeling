// Standalone binding checks use an isolated copy of the last TypeScript release.
// Installed-candidate CI supplies its own offline reference from the rollback lock.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempDisposableSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import manifest from '../../fixtures/conformance/v1/manifest.json' with { type: 'json' };
import support from '../binding-candidates/inputs.json' with { type: 'json' };

const pins = { ...manifest.references.registry, tslib: support.support.tslib };

export function verifyPublishedLock(lock) {
  const { packages } = JSON.parse(lock);
  for (const [name, pin] of Object.entries(pins)) {
    const entry = packages['node_modules/' + name];
    assert.equal(entry?.version, pin.version, name);
    assert.equal(entry.integrity, pin.integrity, name);
  }
}

export function publishedReference() {
  const temp = mkdtempDisposableSync(join(tmpdir(), 'modeling-reference-'));
  try {
    const root = realpathSync(temp.path);
    const archives = Object.entries(pins).map(([name, { version }]) =>
      resolve(
        name === 'tslib'
          ? 'dist/binding-inputs/support'
          : 'dist/binding-parity/readers',
        name.replace('@', '').replace('/', '-') + '-' + version + '.tgz',
      ),
    );
    const offline = archives.every((file) => existsSync(file));
    writeFileSync(
      join(root, 'package.json'),
      '{"private":true,"type":"module"}',
    );
    execFileSync(
      'npm',
      [
        'install',
        '--ignore-scripts',
        '--no-audit',
        '--no-fund',
        ...(offline
          ? ['--offline', ...archives]
          : [
              '--registry=https://registry.npmjs.org',
              ...Object.entries(pins).map(
                ([name, pin]) => name + '@' + pin.version,
              ),
            ]),
      ],
      {
        cwd: root,
        env: {
          PATH: process.env.PATH,
          HOME: root,
          npm_config_cache: join(root, 'cache'),
          npm_config_userconfig: join(root, 'user.npmrc'),
          npm_config_globalconfig: join(root, 'global.npmrc'),
        },
      },
    );
    verifyPublishedLock(readFileSync(join(root, 'package-lock.json')));
    return { root, [Symbol.dispose]: () => temp.remove() };
  } catch (error) {
    temp.remove();
    throw error;
  }
}

// The staged opt-in checks compare published runtime JS but compile consumers
// against the declarations being developed. The installed proof uses the tarball.
export function stageReferenceDist(reference, name, destination) {
  // A removed declaration must also disappear on repeated staging.
  rmSync(destination, { recursive: true, force: true });
  for (const [source, suffix] of [
    [join(reference, 'node_modules/@anarchitects', name, 'dist'), '.js'],
    [join('packages', name, 'dist'), '.d.ts'],
  ]) {
    const files = readdirSync(source, { recursive: true }).filter((file) =>
      file.endsWith(suffix),
    );
    assert.ok(
      files.includes('index' + suffix),
      name + ': missing entry in ' + source,
    );
    for (const file of files) {
      const target = join(destination, file);
      mkdirSync(dirname(target), { recursive: true });
      copyFileSync(join(source, file), target);
    }
  }
}
