import type {
  ModelDiagnosticLocation,
  ModelValue,
} from '@anarchitects/modeling-core';
import type {
  NamespacedId,
  PackReference,
  PropertyDefinition,
} from './contracts.js';
import { equalData } from './change-data.js';

const encoding = 'foundation:external-reference/1';
const fields = [
  'encoding',
  'authority',
  'id',
  'kind',
  'type',
  'revision',
  'source',
] as const;
const targetFields = ['authority', 'id', 'kind', 'type', 'revision'] as const;
type Field = (typeof fields)[number];

export interface ExternalReferenceTarget {
  readonly authority: NamespacedId;
  readonly id: string;
  readonly kind?: NamespacedId;
  readonly type?: NamespacedId;
  readonly revision?: string;
}

export type ExternalReferenceObservation = {
  readonly authority: NamespacedId;
  readonly id: string;
  readonly issuer: string;
  readonly observedAt: number;
} & (
  | { readonly outcome: 'found'; readonly target: ExternalReferenceTarget }
  | { readonly outcome: 'offline' | 'inaccessible' | 'not-found' }
);

export interface ExternalEvidenceContext {
  readonly version: '1';
  readonly asOf: number;
  readonly policies: readonly {
    readonly authority: NamespacedId;
    readonly issuer: string;
    readonly maxAge: number;
  }[];
  readonly observations: readonly ExternalReferenceObservation[];
}

type UnavailableReason =
  | 'missing-context'
  | 'malformed-context'
  | 'unsupported-version'
  | 'missing-policy'
  | 'ambiguous-policy'
  | 'missing-observation'
  | 'untrusted-issuer'
  | 'ambiguous-observation'
  | 'future'
  | 'stale'
  | 'offline'
  | 'inaccessible'
  | 'not-found'
  | 'incomplete-target';

type Outcome =
  | { readonly status: 'malformed'; readonly field?: string }
  | { readonly status: 'unavailable'; readonly reason: UnavailableReason }
  | {
      readonly status: 'mismatched';
      readonly field: keyof ExternalReferenceTarget;
    }
  | {
      readonly status: 'verified';
      readonly observation: Extract<
        ExternalReferenceObservation,
        { outcome: 'found' }
      >;
    };

export type ExternalReferenceResult = Outcome & {
  readonly location: ModelDiagnosticLocation;
  readonly pack: PackReference;
};

function required(field: Field) {
  return field === 'encoding' || field === 'authority' || field === 'id';
}

/** The module declares the marker and the complete format-2 record schema together. */
export function externalReferenceProperty(
  id: NamespacedId,
  isRequired: boolean,
): PropertyDefinition {
  return {
    id,
    required: isRequired,
    externalReference: { version: '1' },
    value: {
      kind: 'record',
      fields: fields.map((field) => ({
        id: `ref:${field}`,
        required: required(field),
        value: {
          kind: 'scalar',
          valueType: 'string',
          ...(field === 'encoding' && { permittedValues: [encoding] }),
        },
      })),
    },
  };
}

export function validExternalDeclaration(
  property: PropertyDefinition,
): boolean {
  const shape = property.value;
  const expected = externalReferenceProperty(
    property.id,
    property.required,
  ).value;
  return (
    equalData(property.externalReference, { version: '1' }) &&
    !Object.hasOwn(property, 'defaultValue') &&
    shape.kind === 'record' &&
    Object.keys(shape).length === 2 &&
    expected.kind === 'record' &&
    Array.isArray(shape.fields) &&
    shape.fields.length === fields.length &&
    expected.fields.every((field) =>
      shape.fields.some((candidate) => equalData(field, candidate)),
    )
  );
}

function clean(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    value.length > 0 &&
    value.trim() === value &&
    !/\p{Cc}/u.test(value)
  );
}

export function namespacedId(value: unknown): value is NamespacedId {
  return (
    clean(value) &&
    /^[A-Za-z][A-Za-z0-9_.-]*:[A-Za-z0-9][A-Za-z0-9_.:/-]*$/.test(value)
  );
}

function validField(field: Field, value: unknown): value is string {
  if (field === 'encoding') return value === encoding;
  return field === 'id' || field === 'revision'
    ? clean(value)
    : namespacedId(value);
}

function readTarget(
  value: ModelValue,
): ExternalReferenceTarget | Extract<Outcome, { status: 'malformed' }> {
  if (value.kind !== 'record') return { status: 'malformed' };
  const values: Partial<Record<Field, string>> = Object.create(null);
  for (const field of fields) {
    const key = `ref:${field}`;
    if (!Object.hasOwn(value.fields, key)) {
      if (required(field)) return { status: 'malformed', field: key };
      continue;
    }
    const tagged = value.fields[key];
    if (tagged?.kind !== 'scalar' || !validField(field, tagged.value))
      return { status: 'malformed', field: key };
    values[field] = tagged.value;
  }
  const extra = Object.keys(value.fields)
    .sort()
    .find((key) => !fields.some((field) => key === `ref:${field}`));
  if (extra !== undefined) return { status: 'malformed', field: extra };
  // Every required field and each present optional field was checked above.
  return values as ExternalReferenceTarget;
}

function record(
  value: unknown,
  requiredKeys: readonly string[],
  optional: readonly string[] = [],
): value is Record<string, unknown> {
  if (
    value === null ||
    typeof value !== 'object' ||
    (Object.getPrototypeOf(value) !== Object.prototype &&
      Object.getPrototypeOf(value) !== null)
  )
    return false;
  return (
    requiredKeys.every((key) => Object.hasOwn(value, key)) &&
    Reflect.ownKeys(value).every((key) => {
      const descriptor = Object.getOwnPropertyDescriptor(value, key);
      return (
        typeof key === 'string' &&
        (requiredKeys.includes(key) || optional.includes(key)) &&
        descriptor?.enumerable &&
        Object.hasOwn(descriptor, 'value')
      );
    })
  );
}

function dataArray<T>(
  input: unknown,
  valid: (entry: unknown) => entry is T,
): input is T[] {
  if (
    !Array.isArray(input) ||
    Object.getPrototypeOf(input) !== Array.prototype ||
    Reflect.ownKeys(input).length !== input.length + 1
  )
    return false;
  for (let i = 0; i < input.length; i++) {
    const descriptor = Object.getOwnPropertyDescriptor(input, i);
    if (
      !descriptor ||
      !Object.hasOwn(descriptor, 'value') ||
      !valid(descriptor.value)
    )
      return false;
  }
  return true;
}

function instant(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
}
function validPolicy(
  value: unknown,
): value is ExternalEvidenceContext['policies'][number] {
  return (
    record(value, ['authority', 'issuer', 'maxAge']) &&
    namespacedId(value.authority) &&
    clean(value.issuer) &&
    instant(value.maxAge)
  );
}
function validObservation(
  value: unknown,
): value is ExternalReferenceObservation {
  if (
    !record(
      value,
      ['authority', 'id', 'issuer', 'observedAt', 'outcome'],
      ['target'],
    ) ||
    !namespacedId(value.authority) ||
    !clean(value.id) ||
    !clean(value.issuer) ||
    !instant(value.observedAt)
  )
    return false;
  if (value.outcome !== 'found')
    return (
      !Object.hasOwn(value, 'target') &&
      (value.outcome === 'offline' ||
        value.outcome === 'inaccessible' ||
        value.outcome === 'not-found')
    );
  if (!Object.hasOwn(value, 'target')) return false;
  const target = value.target;
  return (
    record(target, ['authority', 'id'], ['kind', 'type', 'revision']) &&
    targetFields.every(
      (field) =>
        !Object.hasOwn(target, field) || validField(field, target[field]),
    )
  );
}

function unavailable(reason: UnavailableReason): Outcome {
  return { status: 'unavailable', reason };
}

function evidenceLookup(
  context: unknown,
): (target: ExternalReferenceTarget) => Outcome {
  if (context === undefined) return () => unavailable('missing-context');
  if (!record(context, ['version', 'asOf', 'policies', 'observations']))
    return () => unavailable('malformed-context');
  if (context.version !== '1') return () => unavailable('unsupported-version');
  const { asOf, policies, observations } = context;
  if (
    !instant(asOf) ||
    !dataArray(policies, validPolicy) ||
    !dataArray(observations, validObservation)
  )
    return () => unavailable('malformed-context');

  return (target) => {
    const matches = policies.filter((p) => p.authority === target.authority);
    if (!matches.length) return unavailable('missing-policy');
    if (matches.length > 1) return unavailable('ambiguous-policy');
    const [policy] = matches;
    const candidates = observations.filter(
      (o) => o.authority === target.authority && o.id === target.id,
    );
    const trusted = candidates.filter((o) => o.issuer === policy.issuer);
    if (!trusted.length)
      return unavailable(
        candidates.length ? 'untrusted-issuer' : 'missing-observation',
      );
    if (trusted.length > 1) return unavailable('ambiguous-observation');
    const [observation] = trusted;
    if (observation.observedAt > asOf) return unavailable('future');
    if (asOf - observation.observedAt > policy.maxAge)
      return unavailable('stale');
    if (observation.outcome !== 'found')
      return unavailable(observation.outcome);
    let incomplete = false;
    for (const field of targetFields) {
      if (target[field] === undefined) continue;
      if (!Object.hasOwn(observation.target, field)) incomplete = true;
      else if (target[field] !== observation.target[field])
        return { status: 'mismatched', field };
    }
    return incomplete
      ? unavailable('incomplete-target')
      : { status: 'verified', observation };
  };
}

export function externalReferenceValidator(
  context: ExternalEvidenceContext | undefined,
) {
  let lookup: ReturnType<typeof evidenceLookup> | undefined;
  return (value: ModelValue): Outcome => {
    const target = readTarget(value);
    if ('status' in target) return target;
    lookup ??= evidenceLookup(context);
    return lookup(target);
  };
}
