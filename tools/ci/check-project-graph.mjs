import { appendFileSync, readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

export const packages = {
  'modeling-core': { root: 'packages/modeling-core', type: 'core' },
  'modeling-metamodel': {
    root: 'packages/modeling-metamodel',
    type: 'metamodel',
    dependencies: ['modeling-core'],
  },
};

// Admit only explicitly configured release projects. The grouping directory
// remains outside the graph, and packs have no workspace runtime dependencies.
const { release, targetDefaults } = JSON.parse(
  readFileSync(new URL('../../nx.json', import.meta.url)),
);
const releaseProjects = { ...packages };
for (const name of release.projects) {
  const match = /^method-pack-([a-z0-9]+(?:-[a-z0-9]+)*)$/.exec(name);
  if (match)
    releaseProjects[name] = {
      root: 'packages/method-pack/' + match[1],
      type: 'method-pack',
      targets: ['build', 'test', 'npm-stage', 'binding-check'],
    };
}

const cargoBuilds = ['cargo-build', 'cargo-build-release'];
const cargoTargets = [...cargoBuilds, 'cargo-test'];
const cargoQuality = ['cargo-check', 'cargo-lint', 'cargo-format'];
// The plugin selects the execution mode. Keep the reviewed expectation here
// so a lost cache hit or caching an unqualified host both fail verification.
export const nativeCacheHosts = new Set([
  'aarch64-apple-darwin',
  'x86_64-unknown-linux-gnu',
  'x86_64-pc-windows-msvc',
]);
const projects = {
  ...releaseProjects,
  'modeling-core-rust': {
    root: 'packages/modeling-core/rust',
    type: 'core',
    targets: cargoTargets,
  },
  'modeling-metamodel-rust': {
    root: 'packages/modeling-metamodel/rust',
    type: 'metamodel',
    dependencies: ['modeling-core-rust'],
    targets: cargoTargets,
  },
  'modeling-workbench-rust': {
    root: 'packages/modeling-workbench/rust',
    type: 'workbench',
    dependencies: ['modeling-core-rust', 'modeling-metamodel-rust'],
    targets: ['test'],
  },
  'modeling-core-node': {
    root: 'packages/modeling-core/bindings/napi',
    type: 'node-binding',
    dependencies: ['modeling-core-rust'],
    targets: ['node-build'],
  },
  'modeling-metamodel-node': {
    root: 'packages/modeling-metamodel/bindings/napi',
    type: 'node-binding',
    dependencies: ['modeling-core-rust', 'modeling-metamodel-rust'],
    targets: ['node-build'],
  },
  'modeling-core-wasm': {
    root: 'packages/modeling-core/bindings/wasm',
    type: 'wasm-binding',
    dependencies: ['modeling-core-rust'],
    targets: ['wasm-build'],
  },
  'modeling-metamodel-wasm': {
    root: 'packages/modeling-metamodel/bindings/wasm',
    type: 'wasm-binding',
    dependencies: ['modeling-core-rust', 'modeling-metamodel-rust'],
    targets: ['wasm-build'],
  },
  'modeling-workbench-node': {
    root: 'packages/modeling-workbench/bindings/napi',
    type: 'node-binding',
    dependencies: [
      'modeling-core-rust',
      'modeling-metamodel-rust',
      'modeling-workbench-rust',
    ],
    targets: ['node-build'],
  },
  'modeling-workbench-wasm': {
    root: 'packages/modeling-workbench/bindings/wasm',
    type: 'wasm-binding',
    dependencies: [
      'modeling-core-rust',
      'modeling-metamodel-rust',
      'modeling-workbench-rust',
    ],
    targets: ['wasm-build'],
  },
  'modeling-workbench': {
    root: 'packages/modeling-workbench',
    type: 'workbench',
    dependencies: [
      'modeling-core',
      'modeling-metamodel',
      'modeling-workbench-node',
      'modeling-workbench-wasm',
    ],
    targets: [
      'typecheck',
      'workbench-check',
      'workbench-pack',
      'browser-check',
    ],
  },
  'node-binding-reference': {
    root: 'fixtures/node-binding-reference',
    type: 'binding-fixture',
    dependencies: ['modeling-metamodel-rust', 'modeling-metamodel'],
    targets: ['binding-check'],
  },
};

// The historical #299 comparison also calls checkProjectGraph on the explicit
// baseline. Check the installed plugin separately on the current CI graph.
export function checkRustIntegration(graph) {
  for (const [name, { targets }] of Object.entries(projects)) {
    if (name.startsWith('modeling-workbench-') && !graph.nodes[name]) continue;
    const binding =
      targets?.includes('node-build') || targets?.includes('wasm-build');
    // Historical adoption proofs predate the Workbench.
    const workbench = name === 'modeling-workbench-rust' && graph.nodes[name];
    if (!binding && !workbench && !targets?.includes('cargo-build')) continue;
    const data = graph.nodes[name]?.data;
    if (data?.metadata?.nxRust?.project !== name)
      throw new Error(`${name}: missing nx-rust discovery`);
    for (const target of workbench ? [...cargoQuality, 'test'] : cargoQuality) {
      const task = data.targets?.[target];
      if (
        task?.executor !== '@anarchitects/nx-rust:cargo' ||
        task.cache !== false ||
        task.outputs?.length
      )
        throw new Error(
          `${name}:${target}: expected fresh nx-rust check without outputs`,
        );
    }
    if (binding && cargoTargets.some((target) => data.targets[target]))
      throw new Error(
        `${name}: unexpected native build or test on a private binding`,
      );
  }
}

// Check the resolved graph, including plugin-inferred targets. Missing packages
// are allowed during extraction; a present but incomplete package must fail.
export function checkProjectGraph(graph) {
  if (!graph?.nodes || !graph?.dependencies)
    throw new Error('Invalid Nx project graph');
  const errors = [];
  for (const [name, node] of Object.entries(graph.nodes)) {
    const expected = projects[name];
    if (!expected) {
      errors.push(
        `Unexpected project ${name}: review its boundary before admission`,
      );
      continue;
    }
    const data = node.data;
    if (data.root !== expected.root)
      errors.push(`${name}: expected root ${expected.root}`);
    for (const tag of ['scope:foundation', `type:${expected.type}`]) {
      if (!data.tags?.includes(tag)) errors.push(`${name}: missing ${tag}`);
    }
    const lifecycle =
      data.tags?.filter((tag) => tag.startsWith('lifecycle:')) ?? [];
    if (
      lifecycle.length !== 1 ||
      !['lifecycle:unreleased', 'lifecycle:released'].includes(lifecycle[0])
    ) {
      errors.push(`${name}: expected one reviewed lifecycle tag`);
    }
    for (const target of expected.targets ?? [
      'build',
      'test',
      'lint',
      'typecheck',
    ]) {
      const resolved = data.targets?.[target];
      if (!resolved) errors.push(`${name}: missing resolved ${target} target`);
      else if (
        [
          'binding-check',
          'workbench-check',
          'workbench-pack',
          'browser-check',
        ].includes(target)
      ) {
        if (resolved.cache !== false)
          errors.push(`${name}: run the consumer probe fresh`);
      } else if (
        cargoBuilds.includes(target) &&
        resolved.executor === '@anarchitects/nx-rust:stage'
      ) {
        // Historical comparisons use cached explicit builds. With staging,
        // only compilation may hit the cache, never verification or delivery.
        const check = data.targets[target + '-check'];
        const compile = data.targets[target + '-compile'];
        const host = data.metadata?.nxRust?.staged?.[target + '-compile']?.host;
        const profile = target === 'cargo-build' ? 'dev' : 'release';
        const output = `{workspaceRoot}/${data.root}/dist/native/${profile}`;
        if (
          resolved.cache !== false ||
          resolved.outputs?.[0] !== output ||
          check?.executor !== resolved.executor ||
          check.cache !== false ||
          check.outputs?.[0] !== output + '-inputs' ||
          compile?.executor !== '@anarchitects/nx-rust:cargo' ||
          !host ||
          compile.cache !== nativeCacheHosts.has(host) ||
          !['NX_NO_CLOUD', 'NX_DISABLE_REMOTE_CACHE', 'NX_DAEMON'].every(
            (key) => compile.inputs?.some((input) => input.env === key),
          ) ||
          !compile.inputs?.some((input) => input.dependentTasksOutputFiles) ||
          compile.outputs?.[0] !== output + '-compiled' ||
          !compile.dependsOn?.includes(target + '-check') ||
          !resolved.dependsOn?.includes(target + '-compile')
        )
          errors.push(
            `${name}:${target}: expected fresh checks and staging around host-qualified local compilation`,
          );
      } else if (name === 'modeling-workbench-rust') {
        if (
          resolved.cache !== false ||
          resolved.executor !== '@anarchitects/nx-rust:cargo'
        )
          errors.push(`${name}: run native authoring tests fresh`);
      } else if (target === 'node-build' || target === 'wasm-build') {
        if (resolved.cache !== false || !resolved.inputs?.length)
          errors.push(`${name}: declare inputs and build the binding fresh`);
      } else if (resolved.cache !== true || !resolved.inputs?.length) {
        errors.push(`${name}:${target}: declare cache eligibility and inputs`);
      }
      if (expected.type === 'method-pack' && resolved) {
        const shared = targetDefaults[target].find((t) =>
          t.filter?.projects.includes('method-pack-*'),
        );
        if (
          resolved.executor !== shared.executor ||
          resolved.options?.command !==
            shared.options.command.replace('{projectRoot}', expected.root) ||
          shared.outputs?.some(
            (output) => !resolved.outputs?.includes(output),
          ) ||
          !shared.dependsOn.every((dep) => resolved.dependsOn?.includes(dep)) ||
          (target === 'build' && resolved.dependsOn?.length)
        ) {
          errors.push(
            name + ': use the shared portable build and consumer checks',
          );
        }
      }
      if (
        ['build', 'cargo-build', 'cargo-build-release'].includes(target) &&
        !resolved?.outputs?.length
      )
        errors.push(`${name}:${target}: build needs restorable outputs`);
    }
    const required = [...(expected.dependencies ?? [])];
    if (Object.hasOwn(packages, name) && data.targets?.['binding-candidate'])
      required.push(name + '-rust');
    const actual = (graph.dependencies[name] ?? []).map((edge) => edge.target);
    for (const target of required) {
      if (!graph.nodes[target] || !actual.includes(target))
        errors.push(`${name}: missing workspace dependency on ${target}`);
    }
    for (const target of actual) {
      if (graph.nodes[target] && !required.includes(target))
        errors.push(`Forbidden dependency ${name} -> ${target}`);
    }
  }
  if (errors.length) throw new Error(errors.join('\n'));
  return Object.keys(graph.nodes);
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  const { graph } = JSON.parse(readFileSync(process.argv[2], 'utf8'));
  const projects = checkProjectGraph(graph);
  checkRustIntegration(graph);
  for (const name of projects.filter((name) =>
    Object.hasOwn(releaseProjects, name),
  )) {
    const manifest = JSON.parse(
      readFileSync(`${graph.nodes[name].data.root}/package.json`, 'utf8'),
    );
    if (manifest.name !== `@anarchitects/${name}`) {
      throw new Error(`${name}: preserve npm and Nx identities`);
    }
  }
  const note = projects.length
    ? `Resolved Foundation projects: ${projects.join(', ')}. Graph policy passed; runtime boundary and cache proofs remain separate.`
    : 'Bootstrap graph: zero packages and zero package tasks. No library behavior or cache restoration verified.';
  console.log(note);
  if (process.env.GITHUB_STEP_SUMMARY)
    appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${note}\n\n`);
}
