import { execFileSync } from 'node:child_process';
import { cpSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { stageReferenceDist } from '../../tools/conformance/published-reference.mjs';
import { join, resolve } from 'node:path';

// Expose the candidate subpath through the existing npm identity. #152 owns
// combined tarball assembly with the approved Node binaries.
export function stageCandidates(referenceRoot) {
  const cwd = resolve('dist/wasm-bindings/consumer');
  const imports = {};
  const roots = new Map();
  const checks = [];
  for (const name of ['modeling-core', 'modeling-metamodel']) {
    const pkg = join('packages', name);
    const manifest = JSON.parse(readFileSync(join(pkg, 'package.json')));
    const binding = join('dist/wasm-bindings', name);
    const dir = join(cwd, 'node_modules', manifest.name);
    const artifacts = JSON.parse(
      readFileSync(join(binding, 'build.json')),
    ).artifacts;
    mkdirSync(join(dir, 'wasm'), { recursive: true });
    stageReferenceDist(referenceRoot, name, join(dir, 'dist'));
    for (const file of Object.keys(artifacts))
      cpSync(join(binding, file), join(dir, 'wasm', file));
    manifest.exports['./wasm'] = {
      types: './wasm/index.d.ts',
      import: './wasm/index.mjs',
    };
    manifest.files.push('wasm/*.mjs', 'wasm/*.wasm', 'wasm/*.d.ts');
    if (name === 'modeling-metamodel')
      manifest.dependencies['@anarchitects/modeling-core'] = JSON.parse(
        readFileSync('packages/modeling-core/package.json'),
      ).version;
    writeFileSync(
      join(dir, 'package.json'),
      JSON.stringify(manifest, null, 2) + '\n',
    );
    for (const [subpath, entry] of [
      ['', manifest.exports['.']],
      ['/wasm', manifest.exports['./wasm']],
    ])
      imports[manifest.name + subpath] =
        '/' + name + '/' + entry.import.slice(2);
    for (const subdir of ['dist', 'wasm'])
      roots.set('/' + name + '/' + subdir + '/', join(dir, subdir));
    const alias = name.split('-')[1];
    checks.push(
      `import * as ${alias} from '${manifest.name}';`,
      `import * as ${alias}Wasm from '${manifest.name}/wasm';`,
      `const ${alias}API: typeof ${alias} = ${alias}Wasm;`,
      `const ${alias}Init: Promise<void> = ${alias}Wasm.init();`,
    );
  }
  writeFileSync(join(cwd, 'consumer.mts'), checks.join('\n') + '\n');
  for (const [module, resolution] of [
    ['NodeNext', 'NodeNext'],
    ['ESNext', 'Bundler'],
  ]) {
    execFileSync(
      process.execPath,
      [
        resolve('node_modules/typescript/bin/tsc'),
        '--ignoreConfig',
        '--strict',
        '--noEmit',
        '--target',
        'ES2022',
        '--module',
        module,
        '--moduleResolution',
        resolution,
        'consumer.mts',
      ],
      { cwd, stdio: 'inherit' },
    );
  }
  return { imports, roots };
}
