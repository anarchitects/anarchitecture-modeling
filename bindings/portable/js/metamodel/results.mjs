// serde objects arrive as ordinary JavaScript objects. Restore the dictionary
// and reference boundaries of each public result on freshly returned data.
function dictionary(value) {
  if (value && typeof value === 'object' && !ArrayBuffer.isView(value)) {
    if (!Array.isArray(value)) Object.setPrototypeOf(value, null);
    for (const item of Object.values(value)) dictionary(item);
  }
  return value;
}

// A typed Rust struct has declaration order, while a JS checkpoint retains the
// caller's insertion order. Recover that order for copied records before encoding.
function orderLike(value, template) {
  if (
    !value ||
    !template ||
    typeof value !== 'object' ||
    typeof template !== 'object'
  )
    return value;
  if (Array.isArray(value)) {
    if (Array.isArray(template))
      for (const [i, item] of value.entries()) {
        const match =
          item && typeof item.id === 'string'
            ? template.find((v) => v?.id === item.id)
            : template[i];
        value[i] = orderLike(item, match);
      }
    return value;
  }
  const out = Object.create(Object.getPrototypeOf(value));
  for (const key of new Set([
    ...Object.keys(template),
    ...Object.keys(value),
  ])) {
    if (!Object.hasOwn(value, key)) continue;
    const source = Object.getOwnPropertyDescriptor(template, key);
    Object.defineProperty(out, key, {
      enumerable: true,
      configurable: true,
      writable: true,
      value: orderLike(value[key], source?.value),
    });
  }
  return out;
}

export function comparison(result) {
  for (const side of [result.before, result.after]) {
    dictionary(side.profile);
    dictionary(side.packs);
    dictionary(side.rules);
  }
  for (const diff of result.differences) {
    for (const value of [diff.before, diff.after]) {
      if (diff.location.section !== 'constraints') dictionary(value);
      else
        for (const binding of value ?? []) {
          dictionary(binding.subject);
          dictionary(binding.instance.definition);
          dictionary(binding.instance.parameters);
          for (const { group } of binding.instance.roles)
            dictionary(group.members);
        }
    }
  }
  return result;
}

export function notation(result, pin, occurrence) {
  if (result.ok) {
    result.value.notation = pin;
    dictionary(result.value.tokenValues);
  } else
    for (const diagnostic of result.diagnostics) {
      diagnostic.notation = pin;
      if (diagnostic.semanticTarget && occurrence)
        diagnostic.semanticTarget = occurrence.target;
    }
  return result;
}

function viewOccurrence(view, kind, id) {
  return view?.[kind === 'element-occurrence' ? 'elements' : 'connectors'].find(
    (o) => o.id === id,
  );
}

export function assessment(result, snapshot, copied = false) {
  if (!result) return result;
  if (result.deficiencies) {
    for (const item of result.deficiencies) {
      dictionary(item.entity);
      dictionary(item.type);
    }
    assessment(result.assessment, snapshot, copied);
    return result;
  }
  for (const entry of result.notation) {
    const { view, occurrence } = entry.binding;
    const binding = snapshot?.notationBindings.find(
      (b) =>
        b.view.id === view.id &&
        b.occurrence.kind === occurrence.kind &&
        b.occurrence.id === occurrence.id,
    );
    entry.binding =
      binding ?? (copied ? dictionary(entry.binding) : entry.binding);
    const target = viewOccurrence(
      snapshot?.views.find((v) => v.id === view.id),
      occurrence.kind,
      occurrence.id,
    );
    notation(entry.result, entry.binding.notation, target);
    if (copied && !target)
      for (const d of entry.result.diagnostics ?? [])
        dictionary(d.semanticTarget);
  }
  for (const d of result.views) {
    if (!d.semanticTarget) continue;
    const view = snapshot?.views[d.location.viewIndex];
    const occurrence = [
      ...(view?.elements ?? []),
      ...(view?.connectors ?? []),
    ].find((o) => o.id === d.location.occurrenceId);
    if (occurrence) d.semanticTarget = occurrence.target;
    else if (copied) dictionary(d.semanticTarget);
  }
  for (const [index, support] of result.semantics.extensions.entries()) {
    if (snapshot?.extensions[index])
      support.envelope = snapshot.extensions[index];
  }
  for (const d of result.semantics.diagnostics) {
    const path = d.location.path;
    if (path[0] === 'extensions' && snapshot?.extensions[path[1]])
      d.provenance.pack = snapshot.extensions[path[1]].pack;
    if (path[0] !== 'constraints') continue;
    const constraint = snapshot?.constraints[path[1]];
    if (d.location.entity && constraint) d.location.entity = constraint.subject;
    else if (copied) dictionary(d.location.entity);
    const pin = constraint?.instance.definition;
    if (d.provenance?.constraint && pin) d.provenance.constraint = pin;
    else if (copied) dictionary(d.provenance?.constraint);
    if (d.provenance?.pack && pin) d.provenance.pack = pin.pack;
    else if (copied) dictionary(d.provenance?.pack);
  }
  return result;
}

export function codec(result, checked) {
  if (result.status === 'decoded') {
    const cp = result.checkpoint ?? result.session.checkpoint.document;
    dictionary(cp);
    if (result.session) dictionary(result.session.checkpoint.binding);
    assessment(result.assessment, cp.snapshot, true);
  } else if (result.status === 'encoded') {
    assessment(result.assessment, (checked.document ?? checked).snapshot, true);
  }
  return result;
}

function modelCopies(model, plan) {
  for (const value of Object.values(model)) dictionary(value);
  // Property writes use a new entity and property map over copied member data.
  for (const { change } of plan?.operations ?? []) {
    if (change.kind !== 'set-property') continue;
    const collection =
      change.subject.kind === 'element' ? model.elements : model.members;
    const entity = collection.find((e) => e.id === change.subject.id);
    if (entity) {
      Object.setPrototypeOf(entity, Object.prototype);
      Object.setPrototypeOf(entity.properties, Object.prototype);
    }
  }
}

function planCopies(record) {
  dictionary(record.plan);
  dictionary(record.inverse);
}
export function defaultPlan(result) {
  dictionary(result.plan);
  dictionary(result.comparisons);
  return result;
}
export function applied(result, previous, plan) {
  if (!result.ok) return result;
  if (result.status === 'replayed') {
    result.state = previous;
    result.record = previous.applied.find((r) => r.plan.id === plan.id);
  } else {
    modelCopies(result.state.model, plan);
    planCopies(result.record);
    result.state.applied = [...previous.applied, result.record];
    result.state.baselines = result.state.baselines.map((b) =>
      plan.baselineUpdates.some((u) => sameTarget(u.next.target, b.target))
        ? dictionary(b)
        : (previous.baselines.find((p) => sameTarget(p.target, b.target)) ?? b),
    );
  }
  return result;
}
function sameTarget(a, b) {
  if (!a || !b || a.kind !== b.kind) return false;
  return a.kind === 'member'
    ? a.id === b.id
    : a.property === b.property &&
        a.subject.kind === b.subject.kind &&
        a.subject.id === b.subject.id &&
        a.subject.modelId === b.subject.modelId;
}

// A reversal copies the latest receipt's inverse, including nested key order.
function orderReversalExecution(execution, checkpoint, transactionId) {
  const receipt = checkpoint.commands.findLast(
    ({ command }) =>
      (command.kind === 'undo' || command.kind === 'redo'
        ? command.transactionId
        : command.id) === transactionId,
  );
  execution.edits = orderLike(execution.edits, receipt.inverse);
  const changes = receipt.execution?.baselines ?? [];
  for (const [i, change] of execution.baselines.entries()) {
    const source = changes[changes.length - 1 - i];
    change.target = orderLike(change.target, source.target);
    if (change.before) change.before = orderLike(change.before, source.after);
    if (change.after) change.after = orderLike(change.after, source.before);
  }
}

export function reversal(result, checkpoint) {
  if (result.status === 'ready')
    orderReversalExecution(result.execution, checkpoint, result.transactionId);
  dictionary(result.execution);
  return result;
}

export function prepared(result, previous) {
  if (result.receipt) {
    dictionary(result.receipt);
    dictionary(result.binding);
    return result;
  }
  if (!result.candidate) {
    const staged = result.diagnostics?.some(
      (d) => d.code === 'command.invalid-candidate',
    );
    assessment(
      result.assessment,
      staged ? undefined : previous.snapshot,
      staged,
    );
    return result;
  }
  dictionary(result.command);
  const session = result.candidate.checkpoint ?? result.candidate;
  const cp = session.document ?? session;
  const snapshot = (cp.snapshot = orderLike(cp.snapshot, previous.snapshot));
  dictionary(session.binding);
  const latest = cp.commands.at(-1);
  for (const receipt of cp.commands.slice(0, -1)) dictionary(receipt);
  dictionary(latest.command);
  dictionary(latest.inverse);
  if (latest.execution && latest.command.kind === 'edit')
    latest.execution.edits = orderLike(
      latest.execution.edits,
      latest.command.edits,
    );
  if (latest.command.kind === 'undo' || latest.command.kind === 'redo')
    orderReversalExecution(
      latest.execution,
      previous,
      latest.command.transactionId,
    );
  const forward = latest.execution?.edits ?? latest.command.edits ?? [];
  for (const [i, inverse] of (latest.inverse ?? []).entries()) {
    const edit = forward[forward.length - 1 - i];
    if (!edit) continue;
    if (inverse.kind === edit.kind)
      latest.inverse[i] = orderLike(inverse, {
        ...edit,
        expected: edit.value,
        value: edit.expected,
      });
    else
      for (const [key, source] of [
        ['expected', 'value'],
        ['value', 'expected'],
        ['view', 'view'],
      ]) {
        if (Object.hasOwn(inverse, key))
          inverse[key] = orderLike(inverse[key], edit[source]);
      }
  }
  dictionary(latest.execution);
  if (!result.candidate.checkpoint) latest.command = result.command;
  const plan = latest.command.plan;
  modelCopies(snapshot.model, plan);
  dictionary(snapshot.profile);
  if (plan) {
    for (const key of ['views', 'constraints', 'notationBindings'])
      snapshot[key] = previous.snapshot[key];
    planCopies(snapshot.applied.at(-1));
    snapshot.applied = [...previous.snapshot.applied, snapshot.applied.at(-1)];
  } else {
    dictionary(snapshot.views);
    // Added constraint slots are appended in execution order. On undo their
    // serialized layout comes from the guarded edit, not the previous snapshot.
    const added = forward.filter((edit) => edit.kind === 'add-constraint');
    const start = snapshot.constraints.length - added.length;
    for (const [i, edit] of added.entries())
      snapshot.constraints[start + i] = orderLike(
        snapshot.constraints[start + i],
        edit.value,
      );
    dictionary(snapshot.constraints);
    dictionary(snapshot.notationBindings);
    for (const edit of latest.execution?.edits ?? latest.command.edits ?? []) {
      const view = snapshot.views.find((v) => v.id === edit.view?.id);
      if (
        view &&
        (edit.kind === 'rename-view' || edit.kind.endsWith('-occurrence'))
      )
        Object.setPrototypeOf(view, Object.prototype);
    }
    snapshot.applied = previous.snapshot.applied;
  }
  const changed = latest.execution?.baselines ?? [];
  snapshot.baselines = snapshot.baselines.map((b) =>
    changed.some((c) => sameTarget(c.target, b.target))
      ? dictionary(b)
      : (previous.snapshot.baselines.find((p) =>
          sameTarget(p.target, b.target),
        ) ?? b),
  );
  snapshot.extensions = previous.snapshot.extensions;
  assessment(result.assessment, snapshot);
  return result;
}
