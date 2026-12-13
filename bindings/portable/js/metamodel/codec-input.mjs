const utf8 = new TextEncoder();

// JS descriptors, UTF-16 and the sign of zero must be inspected before the
// host value conversion. Rust checks the resulting envelope and its schema.
class Unrepresentable {
  constructor(reason, code, path, message) {
    this.failure = {
      status: 'not-encoded',
      reason,
      diagnostics: [{ code, path, message }],
    };
  }
}

export function inspectEncoding(checkpoint, format, envelopeVersion, bounds) {
  let nodes = 0;
  let remaining = bounds.maxBytes;
  const active = new Set();
  function invalid(code, path, message) {
    throw new Unrepresentable('corrupt', code, path, message);
  }
  function limit(path, message) {
    throw new Unrepresentable('resource-limit', 'codec.limit', path, message);
  }
  function budget(cost, path) {
    remaining -= cost;
    if (remaining < 0)
      limit(path, 'Encoded JSON exceeds the configured byte limit.');
  }
  function string(text, path) {
    if (text.length > bounds.maxStringLength)
      limit(path, 'String exceeds the configured UTF-16 length limit.');
    if (!text.isWellFormed())
      invalid(
        'codec.unicode',
        path,
        'Unpaired UTF-16 surrogates are not representable UTF-8 text.',
      );
    budget(utf8.encode(JSON.stringify(text)).length, path);
  }
  function copy(value, path) {
    if (++nodes > bounds.maxNodes || path.length > bounds.maxDepth)
      limit(path, 'JSON node/depth budget exceeded.');
    if (typeof value === 'string') {
      string(value, path);
      return value;
    }
    if (
      value === null ||
      typeof value === 'boolean' ||
      typeof value === 'number'
    ) {
      if (
        typeof value === 'number' &&
        (!Number.isFinite(value) ||
          Object.is(value, -0) ||
          (Number.isInteger(value) && !Number.isSafeInteger(value)))
      ) {
        invalid(
          'codec.number',
          path,
          'Use finite JSON numbers, safe integers and positive zero; lossy numbers are not normalized.',
        );
      }
      budget(String(value).length, path);
      return value;
    }
    if (typeof value !== 'object')
      invalid(
        'codec.non-json',
        path,
        'Undefined, symbols, bigint and executable values are not JSON data.',
      );
    if (active.has(value))
      invalid(
        'codec.cycle',
        path,
        'Cyclic objects cannot be represented as JSON.',
      );
    const array = Array.isArray(value);
    const proto = Object.getPrototypeOf(value);
    if (
      array
        ? proto !== Array.prototype
        : proto !== null && proto !== Object.prototype
    ) {
      invalid(
        'codec.non-json',
        path,
        'Use plain JSON objects and arrays, not class instances or custom prototypes.',
      );
    }
    if (array && value.length > bounds.maxCollection)
      limit(path, 'Array length exceeds the configured limit.');
    const keys = Reflect.ownKeys(value);
    if (keys.some((key) => typeof key === 'symbol'))
      invalid(
        'codec.non-json',
        path,
        'Symbol keys cannot be preserved in JSON.',
      );
    const entries = array ? keys.filter((k) => k !== 'length') : keys;
    if (entries.length > bounds.maxCollection)
      limit(path, 'Object property count exceeds the configured limit.');
    if (
      array &&
      (entries.length !== value.length ||
        entries.some((k, i) => k !== String(i)))
    ) {
      invalid(
        'codec.non-json',
        path,
        'Sparse arrays and extra array properties are not supported.',
      );
    }
    budget(2 + Math.max(0, entries.length - 1), path);
    active.add(value);
    const out = array ? [] : Object.create(null);
    for (const key of entries) {
      const next = [...path, array ? Number(key) : key];
      const desc = Object.getOwnPropertyDescriptor(value, key);
      if (!desc.enumerable || !Object.hasOwn(desc, 'value'))
        invalid(
          'codec.non-json',
          next,
          'Accessors and non-enumerable data cannot be serialized safely.',
        );
      if (!array) {
        if (['__proto__', 'prototype', 'constructor'].includes(key))
          invalid(
            'codec.unsafe-key',
            next,
            'Prototype-sensitive keys are forbidden, including in opaque payloads.',
          );
        if (++nodes > bounds.maxNodes)
          limit(next, 'JSON node/key budget exceeded.');
        string(key, next);
        budget(1, next);
      }
      out[key] = copy(desc.value, next);
    }
    active.delete(value);
    return out;
  }
  try {
    return {
      checkpoint: copy({ format, envelopeVersion, checkpoint }, []).checkpoint,
    };
  } catch (e) {
    if (!(e instanceof Unrepresentable)) throw e;
    return { failure: e.failure };
  }
}
