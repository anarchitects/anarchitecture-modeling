import { writeFileSync } from 'node:fs';
import { replay } from './replay.mjs';
import * as core from '@anarchitects/modeling-core/native';
import * as meta from '@anarchitects/modeling-metamodel/native';
import cases from './cases.json' with { type: 'json' };
import oracle from './oracle.json' with { type: 'json' };
writeFileSync(
  'node-parity.json',
  JSON.stringify(await replay(core, meta, cases, oracle)),
);
