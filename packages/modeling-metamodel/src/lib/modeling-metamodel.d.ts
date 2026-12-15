import type { ModelProfile } from '@anarchitects/modeling-core';
/** A descriptor is not evidence of a complete metamodel or standards conformance. */
export interface ModelingPack extends ModelProfile {
    readonly displayName: string;
    readonly implementation: 'scaffold' | 'complete';
}
export declare function resolveModelingPack(packs: readonly ModelingPack[], profile: ModelProfile): ModelingPack;
