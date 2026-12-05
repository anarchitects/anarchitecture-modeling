// Run the packed candidate's example, then give its exact bytes to a separately installed older reader.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const [examplePath, olderConsumerRoot] = process.argv.slice(2);
assert.ok(
  examplePath && olderConsumerRoot,
  'Supply the packed consumer example path and older consumer directory.',
);
const { readerFixtures } = await import(
  pathToFileURL(resolve(examplePath)).href
);
const older = createRequire(resolve(olderConsumerRoot, 'package.json'));
const api = await import(
  pathToFileURL(older.resolve('@anarchitects/modeling-metamodel')).href
);
for (const [fixture, classification] of [
  ['legacy', 'valid'],
  ['external', 'unsupported'],
]) {
  const { bytes, context, checkpoint } = readerFixtures[fixture];
  const result = api.decodeDocument(bytes, context);
  assert.equal(result.status, 'decoded');
  assert.equal(result.classification, classification);
  assert.equal(result.source, bytes);
  // Decoding may use null-prototype records. Compare the entire JSON payload.
  assert.deepEqual(JSON.parse(JSON.stringify(result.checkpoint)), checkpoint);
  if (fixture === 'external') {
    assert.ok(
      result.assessment.semantics.diagnostics.some(
        (d) => d.code === 'profile.incompatible-contract',
      ),
    );
    const edit = api.prepareSemanticCommand(
      result.checkpoint,
      readerFixtures.rename,
      context,
    );
    assert.equal(edit.status, 'rejected');
    assert.ok(edit.diagnostics.some((d) => d.code === 'command.not-editable'));
  }
  console.log(
    fixture,
    classification,
    createHash('sha256').update(bytes).digest('hex'),
  );
}
