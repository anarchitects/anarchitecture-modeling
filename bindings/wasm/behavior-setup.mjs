// Vitest uses Node, whose fetch cannot load file URLs. Supply only the two
// built WASM responses during init. The Safari proof exercises the HTTP path.
import { readFileSync } from 'node:fs';
import { init as core } from '../../dist/wasm-bindings/modeling-core/index.mjs';
import { init as metamodel } from '../../dist/wasm-bindings/modeling-metamodel/index.mjs';
const assets = new Set(
  ['modeling-core', 'modeling-metamodel'].map(
    (name) =>
      new URL(
        `../../dist/wasm-bindings/${name}/backend_bg.wasm`,
        import.meta.url,
      ).href,
  ),
);
const original = globalThis.fetch;
try {
  globalThis.fetch = (url, options) =>
    assets.has(url.href)
      ? Promise.resolve(
          new Response(readFileSync(url), {
            headers: { 'Content-Type': 'application/wasm' },
          }),
        )
      : original(url, options);
  await Promise.all([core(), metamodel()]);
} finally {
  globalThis.fetch = original;
}
