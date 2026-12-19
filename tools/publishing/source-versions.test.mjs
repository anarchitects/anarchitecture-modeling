import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import {
  cpSync,
  existsSync,
  readdirSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { hostTarget } from '../../bindings/node/loader.mjs';
import { digest } from '../boundaries/policy.mjs';
import {
  assertNativePayload,
  stageBindingPackage,
} from '../binding-candidates/stage.mjs';
import { packStage } from './prepare.mjs';

const source = fileURLToPath(new URL('../../', import.meta.url));

// The synthetic repository exercises release policy. Only the current host
// binary executes here. Other payloads are markers for archive identity checks.
function createBindingFixture(workspace, temporary, revision) {
  const pair = join(workspace, 'dist/binding-candidates');
  const pin = { source: revision, run: 1, packages: {} };
  const manifest = (name) =>
    JSON.parse(readFileSync(join(workspace, 'packages', name, 'package.json')));
  for (const name of ['modeling-core', 'modeling-metamodel']) {
    const stage = join(temporary, name);
    const destination = join(pair, name);
    mkdirSync(destination, { recursive: true });
    const native = join(workspace, 'packages', name, 'dist/native');
    const files = Object.fromEntries(
      readdirSync(native).map((file) => [
        'native/' + file,
        readFileSync(join(native, file)),
      ]),
    );
    const payloads = {};
    const currentHost = hostTarget();
    const addon = files['native/' + name + '-' + currentHost + '.node'];
    assertNativePayload(currentHost, addon);
    for (const host of [
      'darwin-arm64',
      'darwin-x64',
      'linux-arm64-gnu',
      'linux-x64-gnu',
      'linux-x64-musl',
      'wasm',
    ]) {
      const file =
        host === 'wasm'
          ? 'wasm/backend_bg.wasm'
          : 'native/' + name + '-' + host + '.node';
      if (host !== currentHost) {
        if (host !== 'wasm')
          assert.throws(
            () => assertNativePayload(host, addon),
            assert.AssertionError,
          );
        files[file] = Buffer.from('release-policy fixture ' + host);
      }
      payloads[host] = digest(files[file]);
    }
    files['wasm/index.mjs'] = Buffer.from('export {};');
    files['wasm/index.d.ts'] = Buffer.from('export {};');
    const prepared = stageBindingPackage(
      stage,
      name,
      manifest(name),
      manifest('modeling-core').version,
      revision,
      Object.keys(files),
    );
    for (const [file, bytes] of Object.entries(files)) {
      mkdirSync(dirname(join(stage, file)), { recursive: true });
      writeFileSync(join(stage, file), bytes);
    }
    writeFileSync(
      join(stage, 'THIRD-PARTY-NOTICES.txt'),
      'Release-policy fixture',
    );
    const artifact = packStage(stage, destination, prepared);
    pin.packages[name] = {
      npm: artifact.sha256,
      npmVersion: prepared.version,
      payloads,
    };
    writeFileSync(
      join(destination, 'assembly.json'),
      JSON.stringify({
        source: revision,
        assembly: 'ci',
        nativeRun:
          'https://github.com/anarchitects/anarchitecture-modeling/actions/runs/1',
        artifact,
      }),
    );
  }
  writeFileSync(join(pair, 'pin.json'), JSON.stringify(pin));
  return pair;
}

test(
  'versioned source is required for release archives; unchanged core stays a non-published companion',
  { timeout: 120000 },
  () => {
    const temporary = realpathSync(
      mkdtempSync(join(tmpdir(), 'foundation-source-release-')),
    );
    const workspace = join(temporary, 'workspace');
    mkdirSync(workspace);
    const env = {
      ...process.env,
      NX_WORKSPACE_ROOT_PATH: workspace,
      NX_DAEMON: 'false',
      NX_ISOLATE_PLUGINS: 'false',
      NX_NO_CLOUD: 'true',
      NX_INTERACTIVE: 'false',
      NX_WORKSPACE_DATA_DIRECTORY: join(workspace, '.nx/workspace-data'),
      npm_config_cache: join(temporary, 'npm-cache'),
    };
    for (const key of Object.keys(env))
      if (/TOKEN|SECRET|PASSWORD|PRIVATE_KEY/.test(key)) delete env[key];
    const run = (cmd, args) =>
      execFileSync(cmd, args, {
        cwd: workspace,
        env,
        encoding: 'utf8',
        stdio: 'pipe',
        timeout: 90000,
      });
    const git = (...args) => run('git', args).trim();
    const json = (path) => JSON.parse(readFileSync(path, 'utf8'));
    try {
      // Documentation-only CI may have selected no builds. This proof needs the
      // real outputs, so resolve them through Nx (including its normal cache).
      execFileSync('yarn', ['nx', 'run-many', '-t', 'build'], {
        cwd: source,
        env: {
          ...env,
          NX_WORKSPACE_ROOT_PATH: source,
          NX_WORKSPACE_DATA_DIRECTORY: join(temporary, 'source-graph'),
        },
        stdio: 'pipe',
        timeout: 90000,
      });
      const files = execFileSync(
        'git',
        ['ls-files', '--cached', '--others', '--exclude-standard', '-z'],
        { cwd: source, encoding: 'utf8' },
      )
        .split('\0')
        .filter((file) => file && existsSync(join(source, file)));
      for (const file of files.filter(
        (file) =>
          /^(bindings\/|tools\/|packages\/|docs\/|\.github\/workflows\/)/.test(
            file,
          ) || !file.includes('/'),
      )) {
        const destination = join(workspace, file);
        mkdirSync(dirname(destination), { recursive: true });
        cpSync(join(source, file), destination);
      }
      // Copy only the validated runtime output needed by archive preparation.
      for (const name of ['modeling-core', 'modeling-metamodel']) {
        cpSync(
          join(source, 'packages', name, 'dist'),
          join(workspace, 'packages', name, 'dist'),
          { recursive: true },
        );
        const receipt = join(
          'dist/node-bindings',
          name,
          'build-' + hostTarget() + '.json',
        );
        mkdirSync(dirname(join(workspace, receipt)), { recursive: true });
        cpSync(join(source, receipt), join(workspace, receipt));
        const path = join(workspace, 'packages', name, 'package.json');
        writeFileSync(
          path,
          JSON.stringify({ ...json(path), version: '0.0.1' }, null, 2) + '\n',
        );
      }
      symlinkSync(
        join(source, 'node_modules'),
        join(workspace, 'node_modules'),
        'dir',
      );
      git('init', '--quiet');
      git('config', 'user.name', 'Release fixture');
      git('config', 'user.email', 'fixture@example.invalid');
      git('config', 'commit.gpgsign', 'false');
      git('config', 'tag.gpgsign', 'false');
      git('add', '.');
      git('commit', '--quiet', '-m', 'chore: synthetic published baseline');
      for (const name of ['modeling-core', 'modeling-metamodel'])
        git('tag', `${name}@0.0.1`);
      writeFileSync(
        join(workspace, 'packages/modeling-metamodel/release-fixture.txt'),
        'synthetic feature\n',
      );
      git('add', '.');
      git(
        'commit',
        '--quiet',
        '-m',
        'feat(modeling-metamodel): synthetic change',
      );
      const stale = spawnSync(
        process.execPath,
        ['tools/publishing/prepare.mjs', join(temporary, 'stale'), 'next'],
        { cwd: workspace, env, encoding: 'utf8' },
      );
      assert.notEqual(stale.status, 0);
      assert.match(stale.stderr, /apply Nx versions and commit/);
      run(process.execPath, [
        'tools/publishing/prepare.mjs',
        join(temporary, 'snapshot'),
        'snapshot',
      ]);
      assert.equal(
        json(join(temporary, 'snapshot/candidate.json')).mode,
        'snapshot',
      );
      if (process.env.RELEASE_TEST_CONSUMER === 'true')
        run(process.execPath, [
          'tools/consumer/check.mjs',
          join(temporary, 'snapshot-consumer'),
          join(temporary, 'snapshot'),
        ]);
      run(process.execPath, ['tools/release/version.mjs', 'next']);
      assert.equal(
        json(join(workspace, 'packages/modeling-metamodel/package.json'))
          .version,
        '0.0.2',
      );
      assert.equal(
        json(join(workspace, 'packages/modeling-core/package.json')).version,
        '0.0.1',
      );
      assert.ok(
        readFileSync(
          join(workspace, 'packages/modeling-metamodel/CHANGELOG.md'),
          'utf8',
        ).includes('0.0.2'),
      );
      git('add', '.');
      git('commit', '--quiet', '-m', 'chore: prepare package release');
      const revision = git('rev-parse', 'HEAD');
      const pair = createBindingFixture(workspace, temporary, revision);
      const pinPath = join(pair, 'pin.json');
      const correct = json(pinPath);
      const mismatch = structuredClone(correct);
      mismatch.packages['modeling-metamodel'].npm = '0'.repeat(64);
      writeFileSync(pinPath, JSON.stringify(mismatch));
      assert.throws(
        () =>
          run(process.execPath, [
            'tools/publishing/prepare.mjs',
            join(temporary, 'mismatch'),
            'next',
          ]),
        /archive digest/,
      );
      for (const host of ['linux-arm64-gnu', 'darwin-x64']) {
        const incomplete = structuredClone(correct);
        delete incomplete.packages['modeling-core'].payloads[host];
        writeFileSync(pinPath, JSON.stringify(incomplete));
        assert.throws(
          () =>
            run(process.execPath, [
              'tools/publishing/prepare.mjs',
              join(temporary, 'missing-' + host),
              'next',
            ]),
          /binding payload set/,
        );
      }
      writeFileSync(pinPath, JSON.stringify(correct));
      const candidateDirectory = join(temporary, 'candidate');
      run(process.execPath, [
        'tools/publishing/prepare.mjs',
        candidateDirectory,
        'next',
      ]);
      const candidate = json(join(candidateDirectory, 'candidate.json'));
      // Exercise the protected publisher's archive checks without credentials.
      // Only metamodel advances here, so its pin must use the previous core.
      run(process.execPath, [
        'tools/publishing/nx-publish.mjs',
        candidateDirectory,
        join(temporary, 'repack'),
      ]);
      assert.deepEqual(
        json(join(candidateDirectory, 'nx-publication-check.json')).artifacts,
        { 'modeling-metamodel': correct.packages['modeling-metamodel'].npm },
      );
      // Even a matching report and tarball must fail if the public root
      // points back to the old JavaScript runtime.
      const invalid = join(temporary, 'invalid-exports');
      mkdirSync(invalid);
      const stage = join(temporary, 'modeling-metamodel');
      const manifest = json(join(stage, 'package.json'));
      manifest.exports = json(
        join(workspace, 'packages/modeling-metamodel/package.json'),
      ).exports;
      writeFileSync(join(stage, 'package.json'), JSON.stringify(manifest));
      writeFileSync(
        join(invalid, 'candidate.json'),
        JSON.stringify({
          ...candidate,
          artifacts: {
            'modeling-metamodel': packStage(stage, invalid, manifest),
          },
        }),
      );
      assert.throws(
        () =>
          run(process.execPath, [
            'tools/publishing/nx-publish.mjs',
            invalid,
            join(temporary, 'invalid-repack'),
          ]),
        /built public exports only/,
      );
      assert.equal(candidate.sourceSha, git('rev-parse', 'HEAD'));
      assert.deepEqual(Object.keys(candidate.artifacts), [
        'modeling-metamodel',
      ]);
      assert.deepEqual(Object.keys(candidate.supportArtifacts), [
        'modeling-core',
      ]);
      assert.equal(
        candidate.artifacts['modeling-metamodel'].manifest.version,
        '0.0.2',
      );
      assert.equal(
        candidate.artifacts['modeling-metamodel'].manifest.dependencies[
          '@anarchitects/modeling-core'
        ],
        '0.0.1',
      );
      assert.equal(
        candidate.supportArtifacts['modeling-core'].manifest.version,
        '0.0.1',
      );
      for (const [name, artifact] of Object.entries({
        ...candidate.artifacts,
        ...candidate.supportArtifacts,
      })) {
        assert.deepEqual(
          readFileSync(join(candidateDirectory, artifact.file)),
          readFileSync(join(pair, name, artifact.file)),
        );
      }
      if (process.env.RELEASE_TEST_CONSUMER === 'true')
        run(process.execPath, [
          'tools/consumer/check.mjs',
          join(temporary, 'consumer'),
          candidateDirectory,
        ]);
      git('tag', 'modeling-metamodel@0.0.2');
      const tagged = spawnSync(
        process.execPath,
        ['tools/publishing/prepare.mjs', join(temporary, 'tagged'), 'next'],
        { cwd: workspace, env, encoding: 'utf8' },
      );
      assert.notEqual(
        tagged.status,
        0,
        'After tagging reuse reviewed archives, never recalculate',
      );
      assert.match(tagged.stderr, /Nx proposed no release artifacts/);
      assert.equal(git('status', '--porcelain'), '');
    } finally {
      rmSync(temporary, { recursive: true, force: true });
    }
  },
);
