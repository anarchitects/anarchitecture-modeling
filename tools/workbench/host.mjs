import { isDeepStrictEqual } from 'node:util';
import { fixture } from './fixture.mjs';

// A single in-memory authority. Permissions and failure injection are test
// doubles configured by the host, never fields on the submitted request.
export function host(
  method,
  execute,
  { actor = 'alice', allow = () => true, fail = () => false } = {},
) {
  const { context, session } = fixture(method);
  let current = session;
  const snapshot = () => structuredClone(current);
  function stage({ pins, command }) {
    if (
      !isDeepStrictEqual(pins, context) ||
      !isDeepStrictEqual(command?.source, { id: 'demo', revision: '1' })
    )
      return { status: 'incompatible' };
    if (command.actor !== actor || !allow(command)) return { status: 'denied' };
    const result = execute(context, current, { kind: 'prepare', command });
    if (!result.ok) return { status: 'refused', error: result.error };
    const prepared = result.value;
    if (prepared.status === 'rejected') return prepared;
    if (prepared.status === 'replayed')
      return { ...prepared, canonical: snapshot() };

    // Synchronous compare-and-swap. No intervening await or externally
    // supplied candidate. A real store needs a transaction here.
    return () => {
      if (
        current.checkpoint.snapshot.model.revision !== prepared.expectedRevision
      )
        return { status: 'conflict' };
      if (fail(command)) return { status: 'failed' };
      current = prepared.candidate;
      const canonical = snapshot();
      return {
        status: 'committed',
        receipt: canonical.checkpoint.commands.at(-1),
        canonical,
      };
    };
  }
  return {
    snapshot,
    stage,
    submit(message) {
      const commit = stage(structuredClone(message));
      return typeof commit === 'function' ? commit() : commit;
    },
  };
}
