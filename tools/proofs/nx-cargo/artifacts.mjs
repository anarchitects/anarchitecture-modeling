import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { semanticCrates } from '../../../bindings/cargo-workspace.mjs';

// Resolve the same six staged files for historical and current Cargo layouts.
export function nativeArtifacts(cwd, metadataFile, coreRoot, metaRoot) {
  const sha = (file) =>
    createHash('sha256')
      .update(readFileSync(join(cwd, file)))
      .digest('hex');
  const metadata = JSON.parse(readFileSync(metadataFile));
  const crates = semanticCrates(
    metadata.packages
      .filter((p) => metadata.workspace_members.includes(p.id))
      .map((p) => p.name),
  );
  const library = (name) => 'lib' + crates[name].replaceAll('-', '_') + '.rlib';
  const example =
    process.platform === 'win32' ? 'binding_probe.exe' : 'binding_probe';
  const probePath = (profile) =>
    metaRoot + '/dist/native/' + profile + '/' + example;
  const outputs = ['dev', 'release'].flatMap((profile) => [
    coreRoot + '/dist/native/' + profile + '/' + library('modeling-core'),
    metaRoot + '/dist/native/' + profile + '/' + library('modeling-metamodel'),
    probePath(profile),
  ]);
  const digests = () => Object.fromEntries(outputs.map((f) => [f, sha(f)]));
  return { crates, outputs, digests, sha, probePath };
}
