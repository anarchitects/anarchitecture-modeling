// Plan by default. Only --attach may add missing files to an existing draft.
// Tag creation, making a draft public and registry publication remain separate.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { lstatSync, readFileSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import config from '../publishing/config.json' with { type: 'json' };
import { validateCandidate } from '../release/policy.mjs';
import { ownerRecord } from '../publishing/owner-record.mjs';
import { verifyPublishedArtifact } from '../publishing/registry.mjs';

const sha = (bytes) => createHash('sha256').update(bytes).digest('hex');

export function inventory(dir) {
  const read = (file) => {
    const path = resolve(dir, file);
    assert.ok(lstatSync(path).isFile());
    return readFileSync(path);
  };
  const data = JSON.parse(read('provenance.json'));
  const { id, version } = data.artifact;
  assert.match(id, /^method-pack-[a-z0-9]+(?:-[a-z0-9]+)*$/);
  assert.match(version, /^\d+\.\d+\.\d+$/);
  assert.equal(data.tag, id + '@' + version);
  assert.equal(data.source, 'https://github.com/' + config.repository);
  assert.match(data.revision, /^[a-f0-9]{40}$/);
  assert.equal(data.zip.file, id + '-' + version + '.zip');
  const files = [data.zip.file, 'provenance.json'];
  if (data.npm) {
    assert.equal(data.npm.name, '@anarchitects/' + id);
    assert.equal(data.npm.file, 'anarchitects-' + id + '-' + version + '.tgz');
    files.push(data.npm.file);
  }
  assert.deepEqual(readdirSync(dir).sort(), [...files, 'SHA256SUMS'].sort());
  const hashes = Object.fromEntries(
    files.sort().map((file) => [file, sha(read(file))]),
  );
  assert.equal(data.zip.sha256, hashes[data.zip.file]);
  const sums = read('SHA256SUMS');
  assert.equal(
    sums.toString(),
    files.map((file) => hashes[file] + '  ' + file + '\n').join(''),
  );
  hashes.SHA256SUMS = sha(sums);
  if (data.npm) {
    assert.equal(
      data.npm.integrity,
      'sha512-' +
        createHash('sha512').update(read(data.npm.file)).digest('base64'),
    );
  }
  const review = {
    sourceSha: data.revision,
    tag: data.tag,
    hashes,
    rightsAccepted: true,
    impact: data.distribution.impact,
    registryChecked: true,
    otherChannelsReviewed: true,
    publishGitHubRelease: true,
    npm: data.npm
      ? {
          name: data.npm.name,
          version,
          integrity: data.npm.integrity,
          registryReady: true,
        }
      : null,
  };
  return { data, review };
}

export function remaining(review, comment, issue, target, release, assets) {
  assert.deepEqual(
    ownerRecord(comment, issue, 'method-pack-release'),
    review,
    'wrong release authorization',
  );
  assert.equal(target, review.sourceSha, 'wrong tag target');
  assert.equal(release.tag_name, review.tag);
  const missing = new Set(Object.keys(review.hashes));
  for (const { name, bytes } of assets) {
    assert.ok(missing.delete(name), 'unexpected or duplicate asset');
    assert.equal(sha(bytes), review.hashes[name], 'published asset mismatch');
  }
  assert.ok(
    release.draft === true || missing.size === 0,
    'incomplete public release',
  );
  return [...missing];
}

// Apply the same compatibility and history policy as the runtime packages.
// The comment has already been authenticated and matched against this inventory.
export function checkHistory({ data, review }, comment, versions) {
  const { id, version } = data.artifact;
  const {
    sourceSha,
    tag,
    hashes,
    registryChecked,
    otherChannelsReviewed,
    impact,
  } = review;
  const reference = comment.html_url;
  return validateCandidate({
    sourceSha,
    projectsVersionData: { [id]: data.nx },
    history: {
      [id]: {
        sourceSha,
        registryChecked,
        tagsChecked: true,
        otherChannelsReviewed,
        checkedAt: comment.updated_at,
        reference,
        versions,
      },
    },
    impacts: { [id]: { level: impact, reference } },
    authorization: {
      owner: comment.user.login,
      sourceSha,
      reference,
      versions: { [id]: version },
      artifactHashes: { [id]: hashes[data.zip.file] },
    },
    artifacts: {
      [id]: {
        manifestVersion: version,
        artifactVersion: version,
        tag,
        sha256: data.zip.sha256,
      },
    },
  });
}

async function main() {
  const [dir, issue, commentId, action] = process.argv.slice(2);
  const { data, review } = inventory(dir);
  if (!issue && !commentId) {
    console.error(
      'Owner review template only. Confirm rights and history independently.',
    );
    return console.log(JSON.stringify(review, null, 2));
  }
  assert.match(issue, /^[1-9]\d*$/);
  assert.match(commentId, /^[1-9]\d*$/);
  assert.ok(!action || action === '--attach');
  const repo = config.repository;
  const gh = (...args) =>
    execFileSync('gh', args, { maxBuffer: 64 * 1024 * 1024 });
  const api = (path, ...flags) =>
    gh('api', 'repos/' + repo + '/' + path, ...flags);
  const list = (path) => JSON.parse(api(path, '--paginate', '--slurp')).flat();
  const comment = JSON.parse(api('issues/comments/' + commentId));
  const prefix = 'refs/tags/' + data.artifact.id + '@';
  const ref = 'refs/tags/' + review.tag;
  const tags = execFileSync(
    'git',
    ['ls-remote', '--tags', data.source + '.git', prefix + '*'],
    { encoding: 'utf8' },
  );
  const refs = new Map(
    tags
      .trim()
      .split('\n')
      .map((line) => line.split('\t').reverse()),
  );
  const target = refs.get(ref + '^{}') ?? refs.get(ref);
  const releases = list('releases').filter((r) => r.tag_name === review.tag);
  assert.equal(releases.length, 1, 'expected one existing release for the tag');
  const [release] = releases;
  const assets = list('releases/' + release.id + '/assets').map((asset) => ({
    name: asset.name,
    bytes: api(
      'releases/assets/' + asset.id,
      '-H',
      'Accept: application/octet-stream',
    ),
  }));
  const missing = remaining(review, comment, issue, target, release, assets);
  const versions = [...refs.keys()]
    .filter(
      (name) =>
        name.startsWith(prefix) && name !== ref && !name.endsWith('^{}'),
    )
    .map((name) => name.slice(prefix.length));
  checkHistory({ data, review }, comment, versions);
  if (data.npm) {
    const { id, version } = data.artifact;
    const response = await fetch(
      config.registry + '/@anarchitects%2f' + id + '/' + version,
      { redirect: 'error' },
    );
    if (response.status === 404)
      console.log('npm coordinate absent. Check registry rights separately.');
    else {
      assert.ok(response.ok, 'npm status unknown');
      await verifyPublishedArtifact(id, {
        artifactVersion: version,
        integrity: data.npm.integrity,
        sha256: review.hashes[data.npm.file],
      });
      console.log('npm already matches. Skip publication.');
    }
  }
  console.log(
    JSON.stringify({ tag: review.tag, draft: release.draft, missing }),
  );
  if (action === '--attach' && missing.length) {
    assert.deepEqual(inventory(dir).review, review);
    // No --clobber. A concurrent duplicate must stop the upload.
    gh(
      'release',
      'upload',
      review.tag,
      ...missing.map((file) => resolve(dir, file)),
      '--repo',
      repo,
    );
  }
}
if (import.meta.url === pathToFileURL(process.argv[1]).href) await main();
