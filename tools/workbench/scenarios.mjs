import assert from 'node:assert/strict';
import { fixture } from './fixture.mjs';
import { host } from './host.mjs';
import { exercise } from './client.mjs';

export const methods = ['conceptual', 'logical'];
export function connected(execute) {
  const hosts = new Map(
    methods.map((method) => [
      method,
      host(method, execute, {
        allow: (command) =>
          command.kind !== 'edit' ||
          !command.edits.some(
            (edit) => edit.kind === 'rename' && edit.value === 'Restricted',
          ),
        fail: (command) => command.id === 'failed',
      }),
    ]),
  );
  return (method, message) => {
    const authority = hosts.get(method);
    if (message === null) return authority.snapshot();
    const response = authority.submit(message);
    // Drop the reply after a successful durable write.
    return response.status === 'committed' &&
      response.receipt.command.id === 'first'
      ? { status: 'lost' }
      : response;
  };
}

export async function scenarios(client, execute) {
  const exchange = connected(execute);
  const trace = [];
  for (const method of methods)
    trace.push(...(await exercise(client, method, exchange)));
  return trace;
}

export function race(execute) {
  const { context, session, subject } = fixture('logical');
  const authority = host('logical', execute);
  const stage = (id) => {
    const command = execute(context, session, {
      kind: 'command',
      id,
      actor: 'alice',
      source: { id: 'demo', revision: '1' },
      nextRevision: id,
      intent: {
        kind: 'edit',
        edits: [
          { kind: 'rename', target: subject, expected: 'First', value: id },
        ],
        deletionReviews: [],
      },
    }).value;
    return authority.stage({ pins: context, command });
  };
  const winner = stage('winner'),
    loser = stage('loser');
  assert.equal(winner().status, 'committed');
  assert.equal(loser().status, 'conflict');
  assert.equal(
    authority.snapshot().checkpoint.snapshot.model.revision,
    'winner',
  );
}
