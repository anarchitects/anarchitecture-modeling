import * as output from './results.mjs';
import { invokeData } from './arguments.mjs';
import { inspectEncoding } from './codec-input.mjs';
import { loadAddon } from './loader.mjs';

const addon = loadAddon('modeling-metamodel');
export const {
  defaultsOperator: DEFAULTS_OPERATOR,
  memberGroupOperator: MEMBER_GROUP_OPERATOR,
  metamodelContractVersion: METAMODEL_CONTRACT_VERSION,
  profileDimensions: PROFILE_DIMENSIONS,
  documentCodecLimits: DOCUMENT_CODEC_LIMITS,
  defaultDocumentHistoryPolicy: DEFAULT_DOCUMENT_HISTORY_POLICY,
  documentEnvelopeFormat: DOCUMENT_ENVELOPE_FORMAT,
  documentEnvelopeVersion: DOCUMENT_ENVELOPE_VERSION,
  semanticComparisonContractVersion: SEMANTIC_COMPARISON_CONTRACT_VERSION,
  authoringEnvelopeFormat: AUTHORING_ENVELOPE_FORMAT,
  authoringEnvelopeVersion: AUTHORING_ENVELOPE_VERSION,
  authoringPolicyContractVersion: AUTHORING_POLICY_CONTRACT_VERSION,
} = addon.contracts();

Object.freeze(DOCUMENT_CODEC_LIMITS);

export const { packReference } = addon;

export function resolveModelingPack(packs, profile) {
  const { count, index } = addon.matchDescriptor(packs, profile);
  if (count !== 1) {
    throw new Error(
      `Expected one modeling pack for ${profile.id}@${profile.version}; found ${count}.`,
    );
  }
  return { ...packs[index] };
}

export function composeModelingProfile(profile, registry) {
  const recursive = [];
  const active = new Set();
  function properties(items, at) {
    return items.map((p) => ({ ...p, value: value(p.value, `${at}.${p.id}`) }));
  }
  function value(v, at) {
    if (active.has(v)) {
      recursive.push(at);
      return { kind: 'record', fields: [] };
    }
    active.add(v);
    const out =
      v.kind === 'list'
        ? { ...v, items: value(v.items, at + '.items') }
        : v.kind === 'record'
          ? { ...v, fields: properties(v.fields, at + '.fields') }
          : v;
    active.delete(v);
    return out;
  }
  const packs = registry
    .filter((p) =>
      profile.selections.some(
        (s) => s.pack.id === p.id && s.pack.version === p.version,
      ),
    )
    .map((p) => {
      const at = `packs.${p.id}@${p.version}`;
      return {
        ...p,
        types: p.types.map((t) => ({
          ...t,
          properties: properties(
            t.properties,
            `${at}.types.${t.kind}.${t.id}.properties`,
          ),
        })),
        ...(p.additiveProfile && {
          additiveProfile: {
            ...p.additiveProfile,
            properties: properties(
              p.additiveProfile.properties,
              at + '.additiveProfile.properties',
            ),
          },
        }),
      };
    });
  const result = invokeData(addon.composeModelingProfile, [
    profile,
    packs,
    recursive,
  ]);
  if (result.ok) {
    const composed = result.value;
    composed.profile = {
      ...profile,
      selections: composed.profile.selections.map((s) =>
        profile.selections.find((input) => input.dimension === s.dimension),
      ),
    };
    const originals = composed.packs.map((p) =>
      registry.find(
        (input) => input.id === p.id && input.version === p.version,
      ),
    );
    if (originals.every((p) => !p.additiveProfile)) composed.packs = originals;
  }
  return result;
}
export function resolveTypeDefinition(composition, type) {
  const result = invokeData(addon.resolveTypeDefinition, [[composition, type]]);
  if (result.ok && composition.packs.every((p) => !p.additiveProfile)) {
    const owner = composition.packs.find(
      (p) =>
        p.id === type.pack.id &&
        p.version === type.pack.version &&
        p.contractVersion === type.pack.contractVersion,
    );
    result.value = owner.types.find(
      (t) => t.kind === type.kind && t.id === type.id,
    );
  }
  return result;
}
export function inspectExtensionSupport(envelope, composition) {
  const pin = (p) => [p.id, p.version, p.contractVersion];
  const version = (p) => [p.id, p.version];
  const owner = pin(envelope.pack);
  const supported = addon.extensionRegistered(
    owner,
    version(envelope.extension),
    composition.packs.map((p) => ({
      pin: pin(p),
      extensions: pin(p).every((v, i) => v === owner[i])
        ? p.extensions.map(version)
        : [],
    })),
  );
  return {
    status: supported ? 'supported' : 'unsupported',
    semanticValidation: 'not-performed',
    envelope,
  };
}
export function assessDocument(checkpoint, context) {
  return output.assessment(
    invokeData(addon.assessDocument, [[checkpoint, context]]),
    checkpoint.snapshot,
  );
}
export function openDocumentSession(checkpoint) {
  return { checkpoint, history: addon.emptyHistory() };
}
export function pruneDocumentHistory(session, keepUndo = 0) {
  if (!Number.isSafeInteger(keepUndo) || keepUndo < 0) {
    throw new RangeError('keepUndo must be a nonnegative safe integer.');
  }
  const keep = addon.prunedUndoLength(session.history.undo.length, keepUndo);
  return {
    checkpoint: session.checkpoint,
    history: { undo: keep ? session.history.undo.slice(-keep) : [], redo: [] },
  };
}
export function inspectDocumentReversal(session, direction, id) {
  return output.reversal(
    invokeData(addon.inspectDocumentReversal, [[session, direction, id]]),
  );
}
function optional(args, value) {
  return value === undefined ? args : [...args, value];
}
export function prepareSessionCommand(session, command, context, policy) {
  return output.prepared(
    invokeData(addon.prepareSessionCommand, [
      optional([session, command, context], policy),
    ]),
    session.checkpoint,
  );
}
export function compareDocumentSnapshots(...args) {
  return output.comparison(
    invokeData(addon.compareDocumentSnapshots, [args], { comparison: true }),
  );
}
export function prepareAuthoringImport(checkpoint, command, context, policy) {
  return output.prepared(
    invokeData(addon.prepareAuthoringImport, [
      optional([checkpoint, command, context], policy),
    ]),
    checkpoint,
  );
}
export function prepareAuthoringCommand(session, command, context, policy) {
  return output.prepared(
    invokeData(addon.prepareAuthoringCommand, [
      optional([session, command, context], policy),
    ]),
    session.checkpoint.document,
  );
}
export function assessAuthoringCheckpoint(checkpoint, context) {
  return output.assessment(
    invokeData(addon.assessAuthoringCheckpoint, [[checkpoint, context]]),
    checkpoint.document.snapshot,
  );
}
function encoding({ result, bytes }) {
  return bytes === undefined ? result : { ...result, bytes };
}
function codecBounds(overrides, status) {
  const limits = { ...DOCUMENT_CODEC_LIMITS, ...overrides };
  for (const [key, value] of Object.entries(limits)) {
    if (
      !Object.hasOwn(DOCUMENT_CODEC_LIMITS, key) ||
      !Number.isSafeInteger(value) ||
      value < 1 ||
      value > DOCUMENT_CODEC_LIMITS[key]
    ) {
      return {
        failure: {
          status,
          reason: 'resource-limit',
          diagnostics: [
            {
              code: 'codec.limit',
              path: [key],
              message:
                'Codec limits must be positive safe integers no larger than the documented hard caps.',
            },
          ],
        },
      };
    }
  }
  return { limits };
}
function encode(checkpoint, context, overrides, format, version, call) {
  const { limits, failure } = codecBounds(overrides, 'not-encoded');
  if (failure) return failure;
  const input = inspectEncoding(checkpoint, format, version, limits);
  return (
    input.failure ??
    output.codec(
      encoding(call([input.checkpoint, context, limits])),
      input.checkpoint,
    )
  );
}
export function encodeDocument(checkpoint, context, limits) {
  return encode(
    checkpoint,
    context,
    limits,
    DOCUMENT_ENVELOPE_FORMAT,
    DOCUMENT_ENVELOPE_VERSION,
    addon.encodeDocument,
  );
}
export function encodeAuthoringDocument(checkpoint, context, limits) {
  return encode(
    checkpoint,
    context,
    limits,
    AUTHORING_ENVELOPE_FORMAT,
    AUTHORING_ENVELOPE_VERSION,
    addon.encodeAuthoringDocument,
  );
}
function decode(source, context, overrides, call, oversized) {
  const { limits, failure } = codecBounds(overrides, 'not-decoded');
  if (failure) return { ...failure, source };
  if (source.byteLength > limits.maxBytes) {
    return {
      status: 'not-decoded',
      reason: 'resource-limit',
      diagnostics: [{ code: 'codec.limit', path: [], message: oversized }],
      source,
    };
  }
  return output.codec({ ...call(context, limits, source), source });
}
export function decodeDocument(source, context, limits) {
  return decode(
    source,
    context,
    limits,
    addon.decodeDocument,
    'Document byte length exceeds the configured limit.',
  );
}
export function decodeAuthoringDocument(source, context, limits) {
  return decode(
    source,
    context,
    limits,
    addon.decodeAuthoringDocument,
    'Authoring document exceeds the byte limit.',
  );
}

export function historyDiagnostics(session) {
  return invokeData(addon.historyDiagnostics, [session]);
}
export function externalReferenceProperty(id, required) {
  return { ...addon.externalReferenceProperty(id, required), id };
}
export const { generatedMemberIdentity } = addon;
export function validateOccurrenceNotation(input) {
  return renderNotation(input, false);
}
export function resolveOccurrenceNotation(input) {
  return renderNotation(input, true);
}
export function inspectDocumentDeletion(snapshot, edit) {
  return invokeData(addon.inspectDocumentDeletion, [snapshot, edit]);
}
export function reviewDeletion(snapshot, edits, reviews) {
  return invokeData(addon.reviewDeletion, [snapshot, edits, reviews]);
}
export function prepareSemanticCommand(checkpoint, command, context) {
  return output.prepared(
    invokeData(addon.prepareDocumentEdits, [
      checkpoint,
      command,
      context,
      false,
    ]),
    checkpoint,
  );
}
export function prepareViewCommand(checkpoint, command, context) {
  return output.prepared(
    invokeData(addon.prepareDocumentEdits, [
      checkpoint,
      command,
      context,
      true,
    ]),
    checkpoint,
  );
}

export function validateModel(input) {
  return invokeData(addon.validateModel, [input]);
}
export function proposeDefaultPlan(input) {
  return output.defaultPlan(invokeData(addon.proposeDefaultPlan, [input]));
}
export function applyChangePlan(state, plan, context) {
  const result = invokeData(addon.applyChangePlan, [state, plan, context]);
  return output.applied(result, state, plan);
}

function renderNotation(input, resolve) {
  const occurrence = input.view[
    input.occurrence.kind === 'element-occurrence' ? 'elements' : 'connectors'
  ].find((o) => o.id === input.occurrence.id);
  return output.notation(
    invokeData(addon.occurrenceNotation, [input, resolve]),
    input.notation,
    occurrence,
  );
}
