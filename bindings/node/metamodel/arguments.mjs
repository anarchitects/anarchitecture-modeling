// Adapt rich JS inputs before handing data to Node-API. Each call owns its
// reference table so envelopes never escape their originating invocation.
export function invokeData(operation, args, { comparison = false } = {}) {
  const envelopes = [];
  const active = new Set();
  function project(v, field, evidence = false) {
    evidence ||= field === 'externalEvidence';
    if (v === null || typeof v !== 'object') {
      if (
        (typeof v === 'number' && !Number.isFinite(v)) ||
        v === undefined ||
        typeof v === 'bigint'
      )
        return {};
      return v;
    }
    if (active.has(v))
      throw new TypeError('Cyclic input to a typed modeling operation.');
    if (Array.isArray(v) && field === 'extensions') {
      return v.map((item) => {
        if (
          item &&
          Object.hasOwn(item, 'pack') &&
          Object.hasOwn(item, 'extension')
        ) {
          const index = envelopes.push(item) - 1;
          return {
            pack: project(item.pack),
            extension: project(item.extension),
            payload: index,
          };
        }
        return project(item);
      });
    }
    active.add(v);
    let out;
    if (Array.isArray(v))
      out = Array.from(v, (item) => project(item, undefined, evidence));
    else {
      out = Object.create(null);
      for (const key of Object.keys(v)) {
        if (
          comparison &&
          field === 'snapshot' &&
          ['views', 'notationBindings', 'applied', 'baselines'].includes(key)
        )
          continue;
        const desc = Object.getOwnPropertyDescriptor(v, key);
        if (
          Object.hasOwn(desc, 'value') &&
          desc.value === undefined &&
          key !== 'value'
        )
          continue;
        if (!Object.hasOwn(desc, 'value') && (comparison || evidence))
          out[key] = null;
        else
          out[key] = project(
            Object.hasOwn(desc, 'value') ? desc.value : v[key],
            key,
            evidence,
          );
      }
    }
    active.delete(v);
    return out;
  }
  function restore(v) {
    if (!v || typeof v !== 'object') return;
    if (
      v.semanticValidation === 'not-performed' &&
      v.envelope &&
      Number.isInteger(v.envelope.payload)
    ) {
      v.envelope = envelopes[v.envelope.payload];
      return;
    }
    for (const item of Object.values(v)) restore(item);
  }
  const wire = operation(...args.map((a) => project(a)));
  const result = typeof wire === 'string' ? JSON.parse(wire) : wire;
  if (envelopes.length) restore(result);
  return result;
}
