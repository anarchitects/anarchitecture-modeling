/** These are explicit contract-1 classifications, not heuristic array sorting. */
type Shape = 'atom' | {
    fields: Record<string, Shape>;
} | {
    items: Shape;
    unordered: boolean;
} | {
    dictionary: Shape;
} | {
    tag: string;
    variants: Record<string, Shape>;
} | (() => Shape);
export declare const comparisonShapes: {
    profile: Shape;
    pack: Shape;
    rules: Shape;
    model: Shape;
    constraints: Shape;
};
export declare function compareText(a: string, b: string): number;
/** Code-unit ordering; no locale, clock, hashing or normalization of string values. */
export declare function dataKey(value: unknown): string;
export declare function ordered<T>(values: readonly T[]): T[];
/** Trusted typed input only; unknown fields/discriminants cannot silently compare equal. */
export declare function normalizeComparisonData<T>(input: T, shape: Shape, unsupported: (path: readonly (string | number)[]) => void, path?: readonly (string | number)[]): T;
export {};
