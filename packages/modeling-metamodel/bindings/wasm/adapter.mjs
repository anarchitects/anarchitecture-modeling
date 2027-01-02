import * as wasm from './backend.mjs';
import { projected } from './transport.mjs';
import { constants } from './constants.mjs';

function codeUnits(s) {
  const units = new Uint16Array(s.length);
  for (let i = 0; i < s.length; i++) units[i] = s.charCodeAt(i);
  return units;
}
// Local tokens retain exact JS string equality without lossy UTF-8 conversion.
function tokens() {
  const keys = new Map();
  return (key) => {
    if (!keys.has(key)) keys.set(key, keys.size);
    return keys.get(key);
  };
}
const encode = (call) => (args) => {
  const result = call(JSON.stringify(args));
  try {
    return {
      result: JSON.parse(result.metadata()),
      bytes: result.take_bytes(),
    };
  } finally {
    result.free();
  }
};
const decode = (call) => (context, limits, bytes) =>
  JSON.parse(call(JSON.stringify([context, limits]), bytes));

export const backend = {
  contracts: () => constants,
  packReference: ({ id, version, contractVersion }) => ({
    id,
    version,
    contractVersion,
  }),
  matchDescriptor(packs, profile) {
    const token = tokens();
    const pin = (p) => [token(p.id), token(p.version)];
    return projected(wasm.matchDescriptor)(packs.map(pin), pin(profile));
  },
  extensionRegistered(owner, extension, packs) {
    const token = tokens();
    const pin = (keys) => keys.map(token);
    return projected(wasm.extensionRegistered)(
      pin(owner),
      pin(extension),
      packs.map((p) => [pin(p.pin), p.extensions.map(pin)]),
    );
  },
  generatedMemberIdentity: (...parts) =>
    wasm.generatedMemberIdentity(...parts.map(codeUnits)),
  emptyHistory: () => JSON.parse(wasm.emptyHistory()),
  prunedUndoLength: wasm.prunedUndoLength,
  encodeDocument: encode(wasm.encodeDocument),
  encodeAuthoringDocument: encode(wasm.encodeAuthoringDocument),
  decodeDocument: decode(wasm.decodeDocument),
  decodeAuthoringDocument: decode(wasm.decodeAuthoringDocument),
  applyChangePlan: projected(wasm.applyChangePlan),
  assessAuthoringCheckpoint: projected(wasm.assessAuthoringCheckpoint),
  assessDocument: projected(wasm.assessDocument),
  compareDocumentSnapshots: projected(wasm.compareDocumentSnapshots),
  composeModelingProfile: projected(wasm.composeModelingProfile),
  externalReferenceProperty: projected(wasm.externalReferenceProperty),
  historyDiagnostics: projected(wasm.historyDiagnostics),
  inspectDocumentDeletion: projected(wasm.inspectDocumentDeletion),
  inspectDocumentReversal: projected(wasm.inspectDocumentReversal),
  notationRegistry: projected(wasm.notationRegistry),
  occurrenceNotation: projected(wasm.occurrenceNotation),
  prepareAuthoringCommand: projected(wasm.prepareAuthoringCommand),
  prepareAuthoringImport: projected(wasm.prepareAuthoringImport),
  prepareDocumentEdits: projected(wasm.prepareDocumentEdits),
  prepareSessionCommand: projected(wasm.prepareSessionCommand),
  proposeDefaultPlan: projected(wasm.proposeDefaultPlan),
  resolveTypeDefinition: projected(wasm.resolveTypeDefinition),
  reviewDeletion: projected(wasm.reviewDeletion),
  validateModel: projected(wasm.validateModel),
};
