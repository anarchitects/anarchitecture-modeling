import type { DocumentCodecFailure, DocumentCodecLimits } from './document-codec-contracts.js';
export type Json = null | boolean | number | string | Json[] | {
    [key: string]: Json;
};
export type Path = readonly (string | number)[];
export declare class CodecError extends Error {
    readonly reason: DocumentCodecFailure['reason'];
    readonly code: string;
    readonly path: Path;
    constructor(reason: DocumentCodecFailure['reason'], code: string, path: Path, message: string);
}
export declare function fail(code: string, path: Path, message: string): never;
export declare function limit(path: Path, message: string): never;
export declare function codecLimits(input: Partial<DocumentCodecLimits>): DocumentCodecLimits;
/** Strict UTF-8 without Node, browser APIs, replacement characters or BOM stripping. */
export declare function decodeUtf8(bytes: Uint8Array): string;
export declare function encodeUtf8(text: string): Uint8Array;
export declare function parseJson(text: string, bounds: DocumentCodecLimits): Json;
/** Copy only own enumerable data descriptors; JSON.stringify never sees caller objects or accessors. */
export declare function jsonData(input: unknown, bounds: DocumentCodecLimits): Json;
