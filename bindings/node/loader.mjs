import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const targets = 'darwin-arm64, linux-x64-gnu, linux-x64-musl';

export function selectTarget(platform, arch, napi, linuxMaps) {
  let target = `${platform}-${arch}`;
  if (platform === 'linux' && arch === 'x64') {
    // Identify the loader in this process, even on systems with two libcs installed.
    const musl =
      /\/ld-musl-x86_64\.so\.1(?:\s|$)|\/libc\.musl-x86_64\.so\.1(?:\s|$)/m.test(
        linuxMaps,
      );
    const glibc = /\/ld-linux-x86-64\.so\.2(?:\s|$)/m.test(linuxMaps);
    target += musl === glibc ? '-unknown' : musl ? '-musl' : '-gnu';
  }
  if (!(Number(napi) >= 10) || !targets.split(', ').includes(target)) {
    throw new Error(
      `Unsupported modeling addon target ${target} (Node-API ${napi ?? 'unknown'}). Supported: ${targets}, Node-API 10 or later.`,
    );
  }
  return target;
}

export function hostTarget() {
  let maps = '';
  if (process.platform === 'linux' && process.arch === 'x64') {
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
