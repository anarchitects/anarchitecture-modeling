import {
  execute,
  runtime,
  type Context,
  type Projection,
} from '@anarchitects/modeling-workbench';
import { init, execute as web } from '@anarchitects/modeling-workbench/wasm';
import type { DocumentSession } from '@anarchitects/modeling-metamodel';

export async function project(
  context: Context,
  session: DocumentSession,
  browser: boolean,
): Promise<Projection> {
  if (browser) await init();
  const result = (browser ? web : execute)(context, session, {
    kind: 'project',
  });
  if (!result.ok) throw Error(result.error.code);
  for (const { source, target } of result.value.multiplicities) {
    for (const end of [source, target]) {
      if (end.max.provenance !== 'unspecified') {
        const maximum: 1 | 'unbounded' = end.max.value;
        void maximum;
      }
    }
  }
  return result.value;
}
const version: 1 = runtime().contract;
void version;
const metamodel: '0.1.4' = runtime().metamodel;
void metamodel;
const workbench: '0.0.2' = runtime().workbench;
void workbench;
