import type { ModelDocument, ModelChange } from '@anarchitects/modeling-core';
import type { ChangeSnapshot, ChangeTarget } from './change-contracts.js';
/** Plain typed data only. Pair tracking also makes malformed cyclic comparisons terminate. */
export declare function equalData(a: unknown, b: unknown, pairs?: Map<object, Set<object>>): boolean;
export declare function copyData<T>(value: T, seen?: Map<object, unknown>): T;
export declare function targetKey(target: ChangeTarget): string;
export declare function changeTarget(change: ModelChange): ChangeTarget;
export declare function currentSnapshot(model: ModelDocument, target: ChangeTarget): ChangeSnapshot;
