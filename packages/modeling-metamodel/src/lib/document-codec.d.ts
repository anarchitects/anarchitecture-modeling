import type { DocumentCodecLimits, DocumentDecodeResult, DocumentEncodeResult } from './document-codec-contracts.js';
import type { DocumentContext } from './document-session-contracts.js';
/** Decode untrusted UTF-8 JSON bytes; no registries, themes, callbacks or live undo stacks come from the file. */
export declare function decodeDocument(source: Uint8Array, context: DocumentContext, overrides?: Partial<DocumentCodecLimits>): DocumentDecodeResult;
/** Serialize representable data only; invalid/unsupported meaning may be preserved without granting edit permission. */
export declare function encodeDocument(checkpoint: unknown, context: DocumentContext, overrides?: Partial<DocumentCodecLimits>): DocumentEncodeResult;
