// Runs unchanged in Node and Safari; no imports from the workspace or host runtime.
const hex = (bytes) =>
  Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
async function hash(value) {
  const bytes = new TextEncoder().encode(JSON.stringify(value));
  return hex(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)));
}
// Compare dictionary prototypes and data values. Encoded byte strings preserve
// observable key ordering; arbitrary record enumeration is not a codec oracle.
function observation(value) {
  if (value === undefined) return ['undefined'];
  if (
    typeof value === 'number' &&
    (!Number.isFinite(value) || Object.is(value, -0))
  )
    return ['number', Object.is(value, -0) ? '-0' : String(value)];
  if (value instanceof Uint8Array)
    return ['bytes', value.byteOffset, hex(value)];
  if (Array.isArray(value)) return ['array', value.map(observation)];
  if (value && typeof value === 'object') {
    const proto = Object.getPrototypeOf(value);
    return [
      proto === null ? 'null-prototype' : proto.constructor.name,
      Object.keys(value)
        .sort()
        .map((k) => [k, observation(value[k])]),
    ];
  }
  return value;
}
function outcome(fn, args) {
  try {
    return { value: fn(...args) };
  } catch (e) {
    return { error: { name: e.name, message: e.message } };
  }
}

export async function replay(
  core,
  meta,
  { calls, data: d, control },
  expected,
) {
  const rows = [],
    envelopes = {},
    covered = new Set();
  async function record(suite, id, pkg, name, args, invoke) {
    const before = await hash(observation(args));
    const value = invoke();
    const result = await hash(observation(value));
    const summary = value?.error ?? value?.value?.status ?? typeof value?.value;
    const row = {
      suite,
      id,
      package: pkg,
      operation: name,
      input: before,
      result,
      summary,
    };
    if ((await hash(observation(args))) !== before)
      row.diagnostic = 'input mutated';
    if (expected) {
      const oracle = expected.rows[rows.length];
      if (
        !oracle ||
        ['suite', 'id', 'package', 'operation'].some(
          (k) => oracle[k] !== row[k],
        )
      )
        row.diagnostic = 'unexpected case or operation';
      else if (oracle.input !== before)
        row.diagnostic = 'prior operation produced different input';
      else if (oracle.result !== result)
        row.diagnostic = 'result differs on identical input';
      if (row.diagnostic && oracle)
        row.reference = {
          input: oracle.input,
          result: oracle.result,
          summary: oracle.summary,
        };
    }
    row.status =
      row.diagnostic === 'prior operation produced different input'
        ? 'different-input'
        : row.diagnostic
          ? 'semantic-mismatch'
          : 'passed';
    if (value?.unsupported) {
      row.status = 'unsupported';
      row.diagnostic = value.unsupported;
    }
    rows.push(row);
    return value;
  }
  async function operation(suite, id, name, args) {
    const isCore = Object.hasOwn(core, name);
    const api = isCore ? core : meta,
      pkg = isCore ? 'modeling-core' : 'modeling-metamodel';
    covered.add(name);
    return record(suite, id, pkg, name, args, () =>
      typeof api[name] === 'function'
        ? outcome(api[name], args)
        : { unsupported: 'Missing function ' + name },
    );
  }
  for (const { suite, id, name, args } of calls) {
    const input = structuredClone(args);
    if (name === 'decodeDocument')
      input[0] = Uint8Array.from(input[0].match(/../g) ?? [], (x) =>
        parseInt(x, 16),
      );
    await operation(suite, id, name, input);
  }
  const actual = core[control.op](...control.args);
  const negativeControl = {
    id: control.id,
    actual,
    expected: control.expect[''],
    detected: actual === '001' && actual !== control.expect[''],
  };
  const session = meta.openDocumentSession(d.checkpoint);
  const prepared = await operation(
    'recovery',
    'prepare',
    'prepareSessionCommand',
    [session, d.command, d.context],
  );
  const next = prepared.value?.candidate;
  const draft = (
    await operation('recovery', 'admit-incomplete', 'prepareAuthoringImport', [
      d.incomplete,
      d.importCommand,
      d.authoring,
    ])
  ).value?.candidate;
  for (const [kind, cp, context, encode, decode] of [
    ['strict', next?.checkpoint, d.context, 'encodeDocument', 'decodeDocument'],
    [
      'authoring',
      draft?.checkpoint,
      d.authoring,
      'encodeAuthoringDocument',
      'decodeAuthoringDocument',
    ],
  ]) {
    const encoded = (
      await operation('recovery', kind + '-encode', encode, [cp, context])
    ).value;
    if (encoded?.status !== 'encoded') continue;
    envelopes[kind] = hex(encoded.bytes);
    const fixedHex = expected?.envelopes[kind] ?? envelopes[kind];
    const fixedBytes = Uint8Array.from(fixedHex.match(/../g), (b) =>
      parseInt(b, 16),
    );
    const buffer = new Uint8Array(fixedBytes.length + 7);
    buffer.set(fixedBytes, 3);
    const fixedView = buffer.subarray(3, -4);
    const fixed = (
      await operation('recovery', kind + '-reference-bytes', decode, [
        fixedView,
        context,
      ])
    ).value;
    await record(
      'recovery',
      kind + '-reference-view',
      'modeling-metamodel',
      decode,
      [fixedView],
      () => fixed?.source === fixedView && fixed.status === 'decoded',
    );
    const padded = new Uint8Array(encoded.bytes.length + 7);
    padded.set(encoded.bytes, 3);
    const view = padded.subarray(3, -4);
    const decoded = (
      await operation('recovery', kind + '-decode-offset', decode, [
        view,
        context,
      ])
    ).value;
    await record(
      'recovery',
      kind + '-view-identity',
      'modeling-metamodel',
      decode,
      [view],
      () => decoded?.source === view,
    );
    if (kind === 'strict' && decoded?.status === 'decoded') {
      await operation(
        'recovery',
        'replay-after-reopen',
        'prepareSessionCommand',
        [meta.openDocumentSession(decoded.checkpoint), d.command, d.context],
      );
    }
    if (kind === 'authoring') {
      const refused = (
        await operation(
          'recovery',
          'strict-reader-keeps-draft',
          'decodeDocument',
          [view, d.context],
        )
      ).value;
      await record(
        'recovery',
        'refusal-view-identity',
        'modeling-metamodel',
        'decodeDocument',
        [view],
        () =>
          refused?.source === view && refused.reason === 'unsupported-format',
      );
    }
  }
  const validation = {
    profile: d.profile,
    registry: d.context.packs,
    rules: [],
  };
  const change = { validation, defaultRules: [] };
  const plan = {
    id: 'p',
    modelId: d.model.id,
    expectedRevision: '0',
    nextRevision: 'next',
    source: d.command.source,
    rules: [],
    operations: [],
    baselineUpdates: [],
  };
  const notation = {
    model: d.model,
    view: {
      id: 'v',
      modelId: d.model.id,
      name: 'sample',
      elements: [],
      connectors: [],
    },
    occurrence: { kind: 'element-occurrence', id: 'missing' },
    notation: { id: 'test:missing', version: '1', pack: d.pin },
    composition: meta.composeModelingProfile(d.profile, d.context.packs).value,
    registry: [],
    theme: d.context.theme,
  };
  const extra = {
    createModel: [d.model.id, 'sample', d.profileId],
    validateModelReference: [
      d.model,
      d.target,
      { modelId: d.model.id, path: [] },
    ],
    validateModelStructure: [{ ...d.model, id: ' ' }],
    validateModelValue: [
      d.model,
      { kind: 'scalar', value: Infinity },
      { modelId: d.model.id, path: [] },
    ],
    validateViews: [d.model, []],
    applyChangePlan: [d.snapshot, plan, change],
    assessAuthoringCheckpoint: [draft?.checkpoint, d.authoring],
    externalReferenceProperty: ['test:reference', true],
    generatedMemberIdentity: ['m', '\ud800', 'p', 'r', 'o'],
    historyDiagnostics: [
      { ...session, history: { undo: ['missing'], redo: [] } },
    ],
    inspectDocumentDeletion: [d.snapshot, d.renameEdit],
    inspectDocumentReversal: [session, 'undo', 'missing'],
    packReference: [d.pack],
    prepareAuthoringCommand: [
      draft,
      { command: d.command, binding: draft.checkpoint.binding },
      d.authoring,
    ],
    prepareSemanticCommand: [d.checkpoint, d.command, d.context],
    prepareViewCommand: [d.checkpoint, d.command, d.context],
    proposeDefaultPlan: [
      {
        state: d.snapshot,
        context: change,
        subject: d.target,
        planId: 'p',
        nextRevision: 'next',
        source: d.command.source,
        rules: [],
      },
    ],
    pruneDocumentHistory: [session, 0],
    resolveModelingPack: [[d.pack], d.pin],
    resolveOccurrenceNotation: [notation],
    reviewDeletion: [d.snapshot, [], [{ operationIndex: -1, dependents: [] }]],
    validateModel: [{ model: d.model, ...validation }],
    validateOccurrenceNotation: [notation],
  };
  for (const [pkg, api] of [
    ['modeling-core', core],
    ['modeling-metamodel', meta],
  ]) {
    const keys = Object.keys(api)
      .filter((k) => k !== 'init')
      .sort();
    // The frozen TypeScript oracle predates registry validation. Probe this
    // addition separately and still compare every original export exactly.
    if (api === meta && keys.includes('validateNotationRegistry')) {
      const result = meta.validateNotationRegistry({
        composition: notation.composition,
      });
      if (result.ok !== true)
        throw new Error('Expected an optional notation registry');
      keys.splice(keys.indexOf('validateNotationRegistry'), 1);
    }
    await record('exports', pkg, pkg, 'exports', [], () => keys);
    for (const key of keys) {
      if (typeof api[key] !== 'function') {
        await record('exports', key, pkg, key, [], () => api[key]);
      } else if (!covered.has(key)) {
        const args =
          extra[key] ??
          (pkg === 'modeling-core' && key.startsWith('create')
            ? ['001']
            : undefined);
        if (!args) throw new Error('Missing public function probe: ' + key);
        await operation('exports', key, key, args);
      }
    }
  }
  // TypeScript callers can also reach the APIs with malformed JavaScript data.
  await operation(
    'malformed',
    'missing-authoring-binding',
    'prepareAuthoringCommand',
    [draft, { command: d.command }, d.authoring],
  );
  const extraPlan = {
    ...d.command,
    rules: [],
    operations: [],
    baselineUpdates: [],
  };
  const applied = (
    await operation('malformed', 'extra-plan-fields', 'applyChangePlan', [
      d.snapshot,
      extraPlan,
      change,
    ])
  ).value;
  // Check replay identity independently of the original 112 comparison rows.
  let extraPlanRetry = false;
  if (applied?.ok) {
    const retry = outcome(meta.applyChangePlan, [
      applied.state,
      extraPlan,
      change,
    ]).value;
    extraPlan.actor += '-changed';
    const conflict = outcome(meta.applyChangePlan, [
      applied.state,
      extraPlan,
      change,
    ]).value;
    extraPlanRetry =
      retry?.status === 'replayed' &&
      retry.state === applied.state &&
      retry.record === applied.record &&
      applied.record.plan.actor === d.command.actor &&
      conflict?.diagnostics?.some(
        (d) => d.code === 'plan.identity-conflict',
      ) === true;
  }
  const malformedNotation = {
    ...notation,
    view: { id: 'v', elements: [], connectors: [] },
    composition: {},
    occurrence: { kind: 'element', id: 'missing' },
    notation: { id: 'missing', version: '1' },
  };
  for (const name of [
    'resolveOccurrenceNotation',
    'validateOccurrenceNotation',
  ])
    await operation('malformed', 'incomplete-' + name, name, [
      malformedNotation,
    ]);
  for (const number of [-0, Infinity, Number.MAX_SAFE_INTEGER + 1])
    await operation(
      'numeric',
      'codec-' + (Object.is(number, -0) ? '-0' : number),
      'encodeDocument',
      [{ ...d.checkpoint, extra: number }, d.context],
    );
  return { rows, negativeControl, envelopes, extraPlanRetry };
}
