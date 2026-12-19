import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

export const nativeTargets = Object.freeze({
  'darwin-arm64': 'aarch64-apple-darwin',
  'darwin-x64': 'x86_64-apple-darwin',
  'linux-arm64-gnu': 'aarch64-unknown-linux-gnu',
  'linux-x64-gnu': 'x86_64-unknown-linux-gnu',
  'linux-x64-musl': 'x86_64-unknown-linux-musl',
});

const linuxLoaders = {
  x64: {
    musl: /\/(?:ld-musl|libc\.musl)-x86_64\.so\.1(?:\s|$)/m,
    glibc: /\/ld-linux-x86-64\.so\.2(?:\s|$)/m,
  },
  arm64: {
    musl: /\/(?:ld-musl|libc\.musl)-aarch64\.so\.1(?:\s|$)/m,
    glibc: /\/ld-linux-aarch64\.so\.1(?:\s|$)/m,
  },
};

export function selectTarget(platform, arch, napi, linuxMaps) {
  let target = `${platform}-${arch}`;
  if (platform === 'linux' && Object.hasOwn(linuxLoaders, arch)) {
    // Match the loader mapped by this process, never the host's installed packages.
    const musl = linuxLoaders[arch].musl.test(linuxMaps);
    const glibc = linuxLoaders[arch].glibc.test(linuxMaps);
    target += musl === glibc ? '-unknown' : musl ? '-musl' : '-gnu';
  }
  if (!(Number(napi) >= 10) || !Object.hasOwn(nativeTargets, target)) {
    throw new Error(
      `Unsupported modeling addon target ${target} (Node-API ${napi ?? 'unknown'}). Supported: ${Object.keys(nativeTargets).join(', ')}, Node-API 10 or later.`,
    );
  }
  return target;
}

export function hostTarget() {
  let maps = '';
  if (
    process.platform === 'linux' &&
    Object.hasOwn(linuxLoaders, process.arch)
  ) {
    try {
      maps = readFileSync('/proc/self/maps', 'utf8');
    } catch (error) {
      if (!['ENOENT', 'EACCES', 'EPERM'].includes(error.code)) throw error;
    }
  }
  return selectTarget(
    process.platform,
    process.arch,
    process.versions.napi,
    maps,
  );
}

export function loadBackend(packageName) {
  const target = hostTarget();
  const path = fileURLToPath(
    new URL(`./${packageName}-${target}.node`, import.meta.url),
  );
  try {
    return createRequire(import.meta.url)(path);
  } catch (cause) {
    throw new Error(
      `Cannot load ${packageName} addon for ${target} from ${path}: ${cause.message}`,
      { cause },
    );
  }
}
