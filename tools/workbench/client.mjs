import { fixture } from './fixture.mjs';

function check(value, message) {
  if (!value) throw new Error(message);
}
const revision = (session) => session.checkpoint.snapshot.model.revision;
const edit = (...edits) => ({ kind: 'edit', edits, deletionReviews: [] });
const identity = (id, intent) => ({
  kind: 'command',
  id,
  nextRevision: 'r-' + id,
  actor: 'alice',
  source: { id: 'demo', revision: '1' },
  intent,
});

export async function exercise(api, method, exchange) {
  const { context, presentation, subject, placement, bounds } = fixture(method);
  const session = await exchange(method, null);
  // A connected client starts from the host's immutable canonical copy.
  function freeze(value) {
    if (value && typeof value === 'object') {
      Object.freeze(value);
      Object.values(value).forEach(freeze);
    }
  }
  freeze(session);
  const trace = [];
  function run(current, request, settings = context) {
    const result = api.execute(settings, current, request);
    trace.push([{ context: settings, session: current, request }, result]);
    return result;
  }
  function value(current, request) {
    const result = run(current, request);
    check(result.ok, JSON.stringify(result));
    return result.value;
  }
  const scene = value(session, { kind: 'project', presentation });
  check(
    scene.palette[0].label === presentation.types[0].label &&
      scene.appearances.length === 1,
    'wrong profile',
  );
  check(!('tokenValues' in scene.appearances[0]), 'host theme leaked');
  if (method === 'logical') {
    check(
      scene.entities[2].links.owner.id === subject.id &&
        scene.entities[3].label === 'References second',
      'member or relationship projection',
    );
    check(
      scene.palette[2].action === 'connect' &&
        scene.entities[3].links.target.id === 'destination',
      'connection target',
    );
  }
  check(
    run(session, {
      kind: 'project',
      presentation: { ...presentation, contractVersion: 2 },
    }).error.code === 'unsupported-version',
    'future descriptor',
  );
  const rename = value(session, {
    kind: 'rename',
    target: subject,
    value: 'Revised',
  });
  const move = value(session, {
    kind: 'place',
    target: placement,
    bounds: { ...bounds, x: 50 },
  });
  const intent = edit(rename, move);
  if (method === 'logical')
    intent.edits.push(
      value(session, {
        kind: 'property',
        target: subject,
        property: 'sample:description',
        value: { present: true, value: { kind: 'scalar', value: 'Example' } },
      }),
    );
  const action = value(session, { kind: 'inspect', intent });
  check(
    action.available && action.required.semantic && action.required.views,
    'mixed requirements',
  );
  const command = value(session, identity('first', intent));
  const prepare = { kind: 'prepare', command };
  const preview = value(session, prepare);
  check(
    preview.status === 'prepared' && revision(session) === '0',
    'preview mutated base',
  );
  check(
    run(session, prepare, {
      ...context,
      capabilities: { semantic: true, views: false },
    }).error.code === 'unavailable',
    'missing capability',
  );
  check(
    run(session, { kind: 'reconcile', command }).error.code ===
      'receipt-missing',
    'absent receipt',
  );

  // Local host: explicitly adopt only the checked candidate. Viewport and
  // pointer motion are ephemeral, a completed placement is part of the edit.
  const local = preview.candidate;
  const projected = value(local, { kind: 'project', presentation });
  check(
    projected.entities[0].label === 'Revised' &&
      projected.views[0].elements[0].bounds.x === 50,
    'local edit',
  );
  const changed = { ...command, edits: [{ ...rename, value: 'Other' }] };
  check(
    value(local, { kind: 'prepare', command: changed }).status === 'rejected',
    'changed replay',
  );
  check(
    run(local, { kind: 'reconcile', command: changed }).error.code ===
      'receipt-conflict',
    'changed receipt',
  );
  check(
    run(session, { kind: 'prepare', command: { ...command, extra: true } })
      .error.code === 'invalid-input',
    'lossy command',
  );
  const unknown = value(
    session,
    identity(
      'bad-type',
      edit({
        kind: 'create-element',
        value: {
          ...session.checkpoint.snapshot.model.elements[0],
          id: 'two',
          type: 'sample:missing',
        },
      }),
    ),
  );
  const badType = value(session, { kind: 'prepare', command: unknown });
  check(
    badType.status === 'rejected' &&
      badType.assessment?.semantics.diagnostics.length > 0,
    'missing semantic diagnostics',
  );
  const invalid = value(
    session,
    identity('invalid', edit({ ...rename, expected: 'obsolete' })),
  );
  const rejected = value(session, { kind: 'prepare', command: invalid });
  check(
    rejected.status === 'rejected' && rejected.diagnostics.length > 0,
    'guard diagnostics',
  );

  const send = (cmd, pins = context, extra = {}) =>
    exchange(method, { pins, command: cmd, ...extra });
  for (const key of ['runtime', 'profile', 'method']) {
    const bad = structuredClone(context);
    if (key === 'runtime') bad.runtime.metamodel = '99';
    if (key === 'profile') bad.profile.version = '99';
    if (key === 'method') bad.packs[0].version = '99';
    check(
      !run(session, prepare, bad).ok &&
        (await send(command, bad)).status === 'incompatible',
      key + ' mismatch',
    );
  }
  check(
    (await send({ ...command, actor: 'mallory' })).status === 'denied',
    'spoofed actor',
  );
  const denied = value(
    session,
    identity('denied', edit({ ...rename, value: 'Restricted' })),
  );
  check(
    value(session, { kind: 'prepare', command: denied }).status === 'prepared',
    'client preview',
  );
  check(
    (await send(denied, context, { authorized: true })).status === 'denied',
    'permission override',
  );
  check(
    (await send({ ...command, source: { id: 'demo', revision: '2' } }))
      .status === 'incompatible',
    'source mismatch',
  );
  check((await send(unknown)).status === 'rejected', 'unknown type');
  check((await send(invalid)).status === 'rejected', 'invalid edit');
  check(
    (await send({ ...command, id: 'failed' })).status === 'failed',
    'failed commit',
  );
  check(
    revision(await exchange(method, null)) === '0',
    'rejection mutated authority',
  );
  const spoof = structuredClone(local);
  spoof.checkpoint.snapshot.model.name = 'forged';
  check(
    (await send(command, context, { candidate: spoof })).status === 'lost',
    'response loss',
  );
  const retry = await send(command);
  check(
    retry.status === 'replayed' &&
      retry.canonical.checkpoint.commands.length === 1 &&
      retry.canonical.checkpoint.snapshot.model.name === 'Notebook',
    'duplicate or untrusted candidate',
  );
  check((await send(changed)).status === 'rejected', 'reuse of ID');
  check(
    value(retry.canonical, { kind: 'reconcile', command }) === 'r-first',
    'lost response receipt',
  );
  const stale = value(session, identity('stale', edit(rename)));
  check((await send(stale)).status === 'rejected', 'automatic rebase');
  let current = retry.canonical;
  for (const direction of ['undo', 'redo']) {
    const reversal = value(
      current,
      identity(direction, {
        kind: direction,
        transactionId: current.history[direction].at(-1),
      }),
    );
    check(
      value(current, { kind: 'prepare', command: reversal }).status ===
        'prepared',
      'guarded reversal',
    );
    const result = await send(reversal);
    check(
      result.status === 'committed' && result.receipt.command.id === direction,
      'missing reversal receipt',
    );
    current = result.canonical;
    check(
      value(current, { kind: 'reconcile', command: reversal }) ===
        revision(current),
      'wrong revision',
    );
    check(
      current.checkpoint.snapshot.model.elements[0].name ===
        (direction === 'undo' ? 'First' : 'Revised'),
      'wrong reversal',
    );
  }
  const later = await send(command);
  check(
    later.status === 'replayed' &&
      later.receipt.afterRevision === 'r-first' &&
      value(later.canonical, { kind: 'reconcile', command }) === 'r-redo' &&
      later.canonical.checkpoint.commands.length === 3,
    'rolled back after reconnect',
  );
  return trace;
}
