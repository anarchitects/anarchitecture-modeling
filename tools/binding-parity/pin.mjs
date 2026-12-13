import { readFileSync } from 'node:fs';

// Historical replays default to #153. Corrective runs select an explicit
// producer pin so the original archive and payload identities remain usable.
export const corrected = Boolean(process.env.MODELING_PARITY_PIN);
export const pin = JSON.parse(
  readFileSync(
    process.env.MODELING_PARITY_PIN ??
      new URL('./candidate.json', import.meta.url),
  ),
);
