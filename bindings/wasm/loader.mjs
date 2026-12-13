import initialize from './backend.mjs';
import { backend } from './adapter.mjs';

let initializing;
let ready = false;
export function init() {
  initializing ??= fetch(new URL('./backend_bg.wasm', import.meta.url))
    .then((response) => {
      if (!response.ok)
        throw new Error('WASM fetch failed with HTTP ' + response.status + '.');
      return initialize({ module_or_path: response });
    })
    .then(() => {
      ready = true;
    })
    .catch((cause) => {
      initializing = undefined;
      throw cause;
    });
  return initializing;
}

export function synchronous(call) {
  return (...args) => {
    if (!ready)
      throw new Error('Call and await init() before using this WASM entry.');
    return call(...args);
  };
}
export function loadBackend() {
  return backend;
}
