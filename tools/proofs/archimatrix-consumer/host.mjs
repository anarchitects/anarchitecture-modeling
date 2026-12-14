import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile, realpath, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import * as vscode from 'vscode';
// Bundle these imports from the pinned, disposable consumer checkout.
import { fixture } from './apps/archimate-vscode/src/persistence/fixture.spec-helper.ts';
import { ManagedDocument } from './apps/archimate-vscode/src/persistence/managed-document.ts';
import { LocalDocumentStorage } from './apps/archimate-vscode/src/persistence/local-document-storage.ts';
import { newModelBytes } from './apps/archimate-vscode/src/model-context.ts';

const digest = (bytes) => createHash('sha256').update(bytes).digest('hex');

export async function run() {
  const { phase, shared, extensions, bundle } = JSON.parse(
    await readFile(process.env.MODELING_CONSUMER_RUN, 'utf8'),
  );
  const extension = vscode.extensions.getExtension('anarchitects.archimatrix');
  assert.ok(extension);
  assert.equal(
    await realpath(dirname(extension.extensionPath)),
    await realpath(extensions),
  );
  const installed = await readFile(
    join(extension.extensionPath, extension.packageJSON.main),
  );
  assert.equal(digest(installed), bundle);
  const api = await extension.activate();
  assert.equal(typeof api.inspect, 'function');
  assert.ok(
    (await vscode.commands.getCommands()).includes('archimatrix.validate'),
  );
  const productDocument = join(shared, 'product.archimatrix');
  if (phase === 'baseline') {
    await writeFile(
      productDocument,
      newModelBytes('transition-product', 'Transition proof'),
      { flag: 'wx' },
    );
  }
  const text = await vscode.workspace.openTextDocument({
    language: 'json',
    content: await readFile(productDocument, 'utf8'),
  });
  await vscode.commands.executeCommand(
    'vscode.openWith',
    text.uri,
    'archimatrix.model',
  );
  const state = api.inspect(text.uri);
  assert.equal(
    state?.session.checkpoint.snapshot.model.id,
    'transition-product',
  );
  assert.equal(state.classification, 'unsupported');

  const { checkpoint, context } = fixture();
  const storage = new LocalDocumentStorage({ fileSystem: 'local-posix' });
  const path = join(shared, 'working.archimatrix');
  const uri = pathToFileURL(path).href;
  const opened =
    phase === 'baseline'
      ? await ManagedDocument.create(uri, checkpoint, storage, context)
      : await ManagedDocument.open(uri, storage, context);
  assert.equal(opened.status, 'opened');
  const doc = opened.document;
  const events = ['installed-custom-editor-open'];
  if (phase !== 'baseline') {
    const previous = phase === 'candidate' ? 'baseline' : 'candidate';
    const receipt = JSON.parse(
      await readFile(join(shared, previous + '.json'), 'utf8'),
    );
    assert.equal(digest(await readFile(path)), receipt.disk);
    assert.deepEqual(doc.session.checkpoint, receipt.checkpoint);
    assert.deepEqual(doc.session.history, { undo: [], redo: [] });
    assert.equal(doc.commit(receipt.command).status, 'replayed');
    assert.deepEqual(doc.session.checkpoint, receipt.checkpoint);
    events.push('reopen-and-exact-retry');
  }
  let command;
  if (phase !== 'rollback') {
    const model = doc.session.checkpoint.snapshot.model;
    const element = model.elements[0];
    command = {
      id: 'transition-' + phase,
      actor: 'proof',
      source: { id: 'proof', revision: '1' },
      modelId: model.id,
      kind: 'edit',
      expectedRevision: doc.revision,
      nextRevision: 'revision-' + phase,
      deletionReviews: [],
      edits: [
        {
          kind: 'rename',
          target: { kind: 'element', modelId: model.id, id: element.id },
          expected: element.name,
          value: phase + ' edit',
        },
      ],
    };
    assert.equal(doc.commit(command).status, 'committed');
    assert.equal((await doc.save(doc.revision)).status, 'saved');
    assert.equal(doc.revision, command.nextRevision);
    events.push('edit-and-durable-save');
  }

  const future = join(shared, 'unsupported.archimatrix');
  const original = Buffer.from(
    ' { "format": "archimatrix-document", "envelopeVersion": 99 }\n',
  );
  if (phase === 'baseline') await writeFile(future, original, { flag: 'wx' });
  const rejected = await ManagedDocument.open(
    pathToFileURL(future).href,
    storage,
    context,
  );
  assert.equal(rejected.status, 'not-opened');
  assert.equal(rejected.reason.reason, 'unsupported-format');
  assert.deepEqual(Buffer.from(rejected.reason.source), original);
  assert.deepEqual(await readFile(future), original);
  events.push('future-format-retained');
  assert.equal(
    doc.session.checkpoint.commands.length,
    phase === 'baseline' ? 1 : 2,
  );
  const result = {
    phase,
    vscode: vscode.version,
    node: process.versions.node,
    electron: process.versions.electron,
    napi: process.versions.napi,
    arch: process.arch,
    bundle,
    disk: digest(await readFile(path)),
    revision: doc.revision,
    receipts: doc.session.checkpoint.commands.length,
    unsupported: digest(original),
    events,
  };
  await writeFile(
    join(shared, phase + '.json'),
    JSON.stringify({ ...result, command, checkpoint: doc.session.checkpoint }),
    { flag: 'wx' },
  );
  console.log('ARCHIMATRIX_CONSUMER_PROOF', JSON.stringify(result));
}
