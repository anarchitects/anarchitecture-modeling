import type { ComposedModelingProfile, ExtensionEnvelope } from './contracts.js';
export type ExtensionSupport = {
    readonly status: 'supported' | 'unsupported';
    readonly semanticValidation: 'not-performed';
    readonly envelope: ExtensionEnvelope;
};
/** Registration support only. The opaque payload is never read, changed or executed. */
export declare function inspectExtensionSupport(envelope: ExtensionEnvelope, composition: ComposedModelingProfile): ExtensionSupport;
