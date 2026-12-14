import { execFileSync } from 'node:child_process';

// The aggregate schedules private node-build targets. Until both owners exist,
// build only the adapters that have no Nx project yet.
const { graph } = JSON.parse(
  execFileSync('yarn', ['nx', 'graph', '--file=stdout'], { encoding: 'utf8' }),
);
for (const capability of ['core', 'metamodel']) {
  const name = 'modeling-' + capability + '-node';
  const owner = graph.nodes[name];
  if (owner) {
    if (!owner.data.targets['node-build'])
      throw new Error(name + ' must provide node-build');
    continue;
  }
  execFileSync(process.execPath, ['bindings/node/build.mjs', capability], {
    stdio: 'inherit',
  });
}
