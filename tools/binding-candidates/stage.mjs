import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { stagePackage } from '../publishing/prepare.mjs';

// Validate the producer's CPU and ABI independently of the filename and receipt.
export function assertNativePayload(platform, binary) {
  if (platform.startsWith('darwin-')) {
    assert.equal(binary.readUInt32LE(0), 0xfeedfacf);
    assert.equal(
      binary.readUInt32LE(4),
      platform === 'darwin-x64' ? 0x01000007 : 0x0100000c,
    );
  } else {
    assert.equal(binary.subarray(0, 6).toString('hex'), '7f454c460201');
    assert.equal(
      binary.readUInt16LE(18),
      platform === 'linux-arm64-gnu' ? 183 : 62,
    );
    assert.ok(
      binary.includes(
        Buffer.from(
          platform.endsWith('musl') ? 'libc.musl-x86_64.so.1\0' : 'libc.so.6\0',
        ),
      ),
    );
  }
  assert.ok(binary.includes(Buffer.from('napi_register_module_v1\0')));
}

export function stageBindingPackage(
  stage,
  name,
  manifest,
  coreVersion,
  sourceRevision,
  payloadPaths,
) {
  const prepared = stagePackage(
    stage,
    name,
    manifest,
    manifest.version,
    coreVersion,
    sourceRevision,
    { declarationsOnly: true },
  );
  const native = { types: './dist/index.d.ts', import: './native/index.mjs' };
  const wasm = { types: './wasm/index.d.ts', import: './wasm/index.mjs' };
  prepared.main = prepared.module = native.import;
  prepared.browser = wasm.import;
  prepared.exports = {
    ...prepared.exports,
    '.': { node: native, default: wasm },
    './native': native,
    './wasm': wasm,
  };
  prepared.files.push(...payloadPaths, 'THIRD-PARTY-NOTICES.txt');
  writeFileSync(
    join(stage, 'package.json'),
    JSON.stringify(prepared, null, 2) + '\n',
  );
  return prepared;
}
