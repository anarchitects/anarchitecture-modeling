import * as wasm from './backend.mjs';
import { projected } from './transport.mjs';

const identity = (validate) => (value) => {
  validate(value);
  return value; // Preserve exact JS code units, including unpaired surrogates.
};
export const backend = {
  createModelId: identity(wasm.createModelId),
  createModelRevision: identity(wasm.createModelRevision),
  createElementId: identity(wasm.createElementId),
  createMemberId: identity(wasm.createMemberId),
  createRelationshipId: identity(wasm.createRelationshipId),
  createViewId: identity(wasm.createViewId),
  createElementOccurrenceId: identity(wasm.createElementOccurrenceId),
  createConnectorOccurrenceId: identity(wasm.createConnectorOccurrenceId),
  emptyModel: (...args) => JSON.parse(wasm.emptyModel(...args)),
  inspectValues: projected(wasm.inspectValues),
  inspectReference: projected(wasm.inspectReference),
  validateViews: projected(wasm.validateViews),
  validateModelStructure: projected(wasm.validateModelStructure),
};
