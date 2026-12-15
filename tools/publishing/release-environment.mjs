import assert from 'node:assert/strict';

export function verifyReleaseEnvironment(environment, branchPolicies, ownerId) {
  const reviewerRule = environment.protection_rules?.find(
    (r) => r.type === 'required_reviewers',
  );
  assert.deepEqual(
    reviewerRule?.reviewers?.map((r) => ({
      type: r.type,
      id: r.reviewer?.id,
    })),
    [{ type: 'User', id: ownerId }],
    'Exact owner environment reviewer required',
  );
  assert.equal(
    reviewerRule.prevent_self_review,
    false,
    'Owner must be able to approve their own release',
  );
  assert.equal(
    environment.can_admins_bypass,
    false,
    'Environment bypass must be disabled',
  );
  assert.equal(
    environment.deployment_branch_policy?.custom_branch_policies,
    true,
  );
  assert.equal(environment.deployment_branch_policy?.protected_branches, false);
  assert.deepEqual(
    branchPolicies.map((p) => ({ name: p.name, type: p.type })),
    [{ name: 'main', type: 'branch' }],
  );
}
