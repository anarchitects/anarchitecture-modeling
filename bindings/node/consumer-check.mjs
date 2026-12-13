import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import {
  cpSync,
  mkdtempSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { hostTarget } from './loader.mjs';
import { join, resolve } from 'node:path';

const cwd = resolve('dist/node-bindings/consumer');
const run = (program, args) =>
  execFileSync(program, args, { cwd, stdio: 'inherit' });
const code = [];
for (const name of ['modeling-core', 'modeling-metamodel']) {
  const pkg = '@anarchitects/' + name;
  const alias = name.replace('-', '_');
  code.push(
    `import * as root_${alias} from '${pkg}';`,
    `import * as native_${alias} from '${pkg}/native';`,
    `import metadata_${alias} from '${pkg}/package.json' with {type:'json'};`,
    `assert.equal(metadata_${alias}.name, '${pkg}');`,
    `assert.deepEqual(Object.keys(root_${alias}),Object.keys(native_${alias}));`,
    `assert.ok(process.report.getReport().sharedObjects.some(file=>file.endsWith('/${name}-${hostTarget()}.node')));`,
  );
}
run(process.execPath, [
  '--input-type=module',
  '-e',
  "import assert from 'node:assert/strict';\n" + code.join('\n'),
]);
const types = `
import * as core from '@anarchitects/modeling-core';
import * as nativeCore from '@anarchitects/modeling-core/native';
import * as meta from '@anarchitects/modeling-metamodel';
import * as nativeMeta from '@anarchitects/modeling-metamodel/native';
const checkCore: typeof core = nativeCore;
const checkMeta: typeof meta = nativeMeta;
const model: core.ModelDocument = checkCore.createModel('m','example',{id:'p',version:'1'});
checkCore.validateModelStructure(model);
checkMeta.validateModel({model,profile:{id:'p',version:'1',selections:[]},registry:[]});
`;
writeFileSync(resolve(cwd, 'consumer.mts'), types);
for (const module of ['Node16', 'NodeNext'])
  run(process.execPath, [
    resolve('node_modules/typescript/bin/tsc'),
    '--ignoreConfig',
    '--noEmit',
    '--strict',
    '--target',
    'ES2022',
    '--module',
    module,
    '--moduleResolution',
    module,
    'consumer.mts',
  ]);
for (const name of ['modeling-core', 'modeling-metamodel']) {
  const manifest = JSON.parse(
    readFileSync(
      resolve(cwd, 'node_modules/@anarchitects', name, 'package.json'),
    ),
  );
  assert.equal(manifest.exports['./native'].types, manifest.exports['.'].types);
}

const isolated = mkdtempSync(join(tmpdir(), 'modeling-core-addon-'));
try {
  const pkg = 'node_modules/@anarchitects/modeling-core';
  const dest = join(isolated, pkg);
  cpSync(join(cwd, pkg), dest, { recursive: true });
  const isolatedRun = (code) =>
    execFileSync(
      process.execPath,
      [
        '--input-type=module',
        '-e',
        "import assert from 'node:assert/strict';" + code,
      ],
      { cwd: isolated, stdio: 'inherit' },
    );
  isolatedRun(
    "import {createModelId} from '@anarchitects/modeling-core/native';assert.equal(createModelId('01'),'01');",
  );
  const binary = join(
    dest,
    'native',
    'modeling-core-' + hostTarget() + '.node',
  );
  renameSync(binary, binary + '.absent');
  isolatedRun(
    "import {createModelId} from '@anarchitects/modeling-core';assert.equal(createModelId('01'),'01');await assert.rejects(import('@anarchitects/modeling-core/native'),err=>err.cause?.code==='MODULE_NOT_FOUND');",
  );
} finally {
  rmSync(isolated, { recursive: true, force: true });
}
