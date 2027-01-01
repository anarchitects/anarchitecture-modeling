import { loadBackend } from './loader.mjs';

const backend = loadBackend('modeling-workbench');
export function runtime() {
  return JSON.parse(backend.run('"runtime"')).value;
}

// Do not let JSON.stringify silently remove a command field or invoke toJSON.
function check(value, seen = new Set()) {
  if (value === null || typeof value === 'boolean' || typeof value === 'string')
    return;
  if (
    typeof value === 'number' &&
    Number.isFinite(value) &&
    (!Number.isInteger(value) || Number.isSafeInteger(value))
  )
    return;
  if (typeof value !== 'object' || seen.has(value))
    throw new TypeError('Expected JSON data');
  const array = Array.isArray(value);
  const prototype = Object.getPrototypeOf(value);
  if (
    array
      ? prototype !== Array.prototype
      : prototype !== null && prototype !== Object.prototype
  )
    throw new TypeError('Expected plain JSON data');
  seen.add(value);
  const keys = Reflect.ownKeys(value);
  if (array && keys.length !== value.length + 1)
    throw new TypeError('Expected dense array');
  for (const key of keys) {
    if (array && key === 'length') continue;
    const field = Object.getOwnPropertyDescriptor(value, key);
    if (
      typeof key !== 'string' ||
      !field.enumerable ||
      !('value' in field) ||
      (array && (!/^(0|[1-9]\d*)$/.test(key) || Number(key) >= value.length))
    )
      throw new TypeError('Expected JSON fields');
    check(field.value, seen);
  }
  seen.delete(value);
}

export function execute(context, session, request) {
  const input = { context, session, request };
  check(input);
  return JSON.parse(backend.run(JSON.stringify(input)));
}
