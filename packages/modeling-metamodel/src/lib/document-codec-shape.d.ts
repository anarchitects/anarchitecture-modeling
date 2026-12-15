import type { Json, Path } from './codec-json.js';
import type { DocumentCheckpoint } from './document-session-contracts.js';
export declare function record(v: Json, p: Path): Record<string, Json>;
/** Every path consumed by typed validators is checked, including historical request/effect payloads. */
export declare function checkpointShape(value: Json, path: Path): DocumentCheckpoint;
