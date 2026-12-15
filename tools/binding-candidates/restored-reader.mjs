// Runs in a fresh process in the external consumer after restoring its lockfile.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import * as reader from '@anarchitects/modeling-metamodel';
import cases from './cases.json' with { type: 'json' };

for (const name of [
  '@anarchitects/modeling-core',
  '@anarchitects/modeling-metamodel',
]) {
  const pkg = JSON.parse(
    readFileSync(new URL(import.meta.resolve(name + '/package.json'))),
  );
  assert.equal(pkg.version, '0.0.4');
  assert.equal(
    import.meta.resolve(name),
    new URL('dist/index.js', import.meta.resolve(name + '/package.json')).href,
  );
}

const { data } = cases;

const results = [];
for (const producer of process.argv.slice(2)) {
  for (const kind of ['strict', 'authoring']) {
    const bytes = readFileSync(producer + '-' + kind + '.json');
    const padded = new Uint8Array(bytes.length + 7);
    padded.set(bytes, 3);
    const view = padded.subarray(3, -4);
    const strict = reader.decodeDocument(view, data.context);
    assert.equal(strict.source, view);
    let session, replay, encoded, admission;
    if (kind === 'strict') {
      assert.equal(strict.status, 'decoded');
      session = reader.openDocumentSession(strict.checkpoint);
      replay = reader.prepareSessionCommand(
        session,
        data.command,
        data.context,
      );
      assert.equal(replay.status, 'replayed');
      encoded = reader.encodeDocument(session.checkpoint, data.context);
    } else {
      assert.equal(strict.status, 'not-decoded');
      assert.equal(strict.reason, 'unsupported-format');
      assert.deepEqual(Buffer.from(view), bytes);
      const decoded = reader.decodeAuthoringDocument(view, data.authoring);
      assert.equal(decoded.source, view);
      assert.equal(decoded.status, 'decoded');
      admission = decoded.assessment.admission;
      assert.equal(admission, 'incomplete');
      session = decoded.session;
      replay = reader.prepareAuthoringCommand(
        session,
        { command: data.importCommand, binding: session.checkpoint.binding },
        data.authoring,
      );
      assert.equal(replay.status, 'authoring-replayed');
      encoded = reader.encodeAuthoringDocument(
        session.checkpoint,
        data.authoring,
      );
    }
    const document =
      kind === 'strict' ? session.checkpoint : session.checkpoint.document;
    assert.equal(document.snapshot.model.revision, 'next');
    assert.equal(document.commands.length, 1);
    assert.deepEqual(replay.receipt, document.commands[0]);
    assert.deepEqual(session.history, { undo: [], redo: [] });
    assert.equal(encoded.status, 'encoded');
    assert.deepEqual(Buffer.from(encoded.bytes), bytes);
    assert.deepEqual(Buffer.from(view), bytes);
    results.push({
      producer,
      kind,
      sha256: createHash('sha256').update(bytes).digest('hex'),
      revision: document.snapshot.model.revision,
      receipt: replay.receipt.command.id,
      replay: replay.status,
      strictReader: strict.reason ?? strict.status,
      admission,
    });
  }
}
console.log(JSON.stringify(results));
