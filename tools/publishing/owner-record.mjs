import assert from 'node:assert/strict';
import config from './config.json' with { type: 'json' };

export function ownerRecord(
  comment,
  issue,
  marker,
  now = Date.now(),
  policy = config,
) {
  assert.equal(
    comment.user?.id,
    policy.ownerId,
    'Review must be authored by the accountable owner',
  );
  assert.equal(comment.user?.login, policy.owner);
  assert.equal(
    comment.issue_url,
    `https://api.github.com/repos/${policy.repository}/issues/${issue}`,
  );
  assert.ok(
    Number.isFinite(Date.parse(comment.updated_at)),
    'Review timestamp required',
  );
  const age = now - Date.parse(comment.updated_at);
  assert.ok(
    age >= 0 && age <= 86400000,
    'Review must be current (at most 24 hours)',
  );
  const match = new RegExp('```' + marker + '\\s*\\n([\\s\\S]*?)\\n```', 'g');
  const blocks = [...comment.body.matchAll(match)];
  assert.equal(blocks.length, 1, 'Expected one exact review record');
  return JSON.parse(blocks[0][1]);
}
