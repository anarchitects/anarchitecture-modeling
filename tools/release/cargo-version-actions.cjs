const assert = require('node:assert/strict');
const { relative } = require('node:path');
const { VersionActions } = require('nx/release');

// Limit writes to the declared fields in the Modeling manifests. Any
// change in declaration shape needs review before release preparation.
function field(tree, path, section, pattern, replacement) {
  const text = tree.read(path, 'utf8');
  const sections = text.split(/(?=^\[)/m);
  const index = sections.findIndex((part) =>
    part.startsWith('[' + section + ']\n'),
  );
  assert.ok(index >= 0, 'Missing ' + section + ' in ' + path);
  const matches = [...sections[index].matchAll(pattern)];
  assert.equal(matches.length, 1, 'Expected one ' + pattern + ' in ' + path);
  if (replacement !== undefined) {
    sections[index] = sections[index].replace(pattern, () => replacement);
    tree.write(path, sections.join(''));
  }
  return matches[0];
}

const core = 'modeling-core-rust';
const metamodel = 'modeling-metamodel-rust';
const versionField =
  /^version(?:\.workspace = true| = "([0-9]+\.[0-9]+\.[0-9]+)")$/gm;
const coreField =
  /^((?:anarchitects-)?modeling-core)(?:\.workspace = true| = \{ path = "[^"]+", version = "=(\d+\.\d+\.\d+)" \})$/gm;

module.exports = class ModelingCargoVersions extends VersionActions {
  validManifestFilenames = ['Cargo.toml'];
  excludeManifestsFromFormatting = true;

  get manifest() {
    return this.manifestsToUpdate[0].manifestPath;
  }

  async readCurrentVersionFromSourceManifest(tree) {
    const currentVersion =
      field(tree, this.manifest, 'package', versionField)[1] ??
      field(tree, 'Cargo.toml', 'workspace.package', versionField)[1];
    return { currentVersion, manifestPath: this.manifest };
  }

  async readCurrentVersionFromRegistry() {
    throw new Error('Use reviewed tag history or the explicit first release');
  }

  async readDependencies(tree, graph) {
    if (this.projectGraphNode.name === core) return [];
    if (this.projectGraphNode.name === 'modeling-workbench-rust') {
      // The first Workbench distribution pins published dependencies in staging.
      // Neither existing crate is part of this release group.
      for (const name of [core, metamodel]) {
        assert.ok(
          graph.dependencies[this.projectGraphNode.name].some(
            (edge) => edge.target === name,
          ),
        );
      }
      return [];
    }
    assert.equal(this.projectGraphNode.name, metamodel);
    field(tree, this.manifest, 'dependencies', coreField);
    // Nx models this Cargo path dependency as implicit in the project graph.
    // Release needs the actual manifest edge to select a dependent patch.
    const edge = graph.dependencies[metamodel].find(
      (item) => item.target === core,
    );
    assert.ok(edge, 'Missing metamodel-to-core project dependency');
    return [{ ...edge, type: 'static' }];
  }

  async readCurrentVersionOfDependency(tree, graph, dependency) {
    if (this.projectGraphNode.name !== metamodel || dependency !== core)
      return { currentVersion: null, dependencyCollection: null };
    const exact = field(tree, this.manifest, 'dependencies', coreField)[2];
    const currentVersion =
      exact ??
      field(
        tree,
        graph.nodes[core].data.root + '/Cargo.toml',
        'package',
        versionField,
      )[1] ??
      field(tree, 'Cargo.toml', 'workspace.package', versionField)[1];
    return {
      currentVersion: '=' + currentVersion,
      dependencyCollection: 'dependencies',
    };
  }

  async updateProjectVersion(tree, version) {
    field(
      tree,
      this.manifest,
      'package',
      versionField,
      'version = "' + version + '"',
    );
    return ['Applying ' + version + ' to ' + this.manifest];
  }

  async updateProjectDependencies(tree, graph, updates) {
    if (this.projectGraphNode.name !== metamodel) return [];
    const existing = await this.readCurrentVersionOfDependency(
      tree,
      graph,
      core,
    );
    const version = updates[core] ?? existing.currentVersion;
    if (version === '=0.0.0')
      throw new Error(
        'Prepare the first core release before or together with metamodel',
      );
    const path = relative(
      this.projectGraphNode.data.root,
      graph.nodes[core].data.root,
    );
    assert.match(version, /^=\d+\.\d+\.\d+$/);
    const key = field(tree, this.manifest, 'dependencies', coreField)[1];
    field(
      tree,
      this.manifest,
      'dependencies',
      coreField,
      key + ' = { path = "' + path + '", version = "' + version + '" }',
    );
    return ['Pinning ' + key + ' to ' + version + ' in ' + this.manifest];
  }
};
