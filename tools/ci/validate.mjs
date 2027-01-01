import { appendFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';

export const targets = ['lint', 'test', 'build', 'typecheck'];

// Only reviewed, unshipped prose can omit the paired npm snapshot. Package
// READMEs, consumer guides, examples and nested proof fixtures stay covered.
function prose(file) {
  return (
    file === 'README.md' ||
    file === 'CONTRIBUTING.md' ||
    /^docs\/(?:adr\/|proofs\/)?[a-zA-Z0-9-]+\.md$/.test(file)
  );
}

export function impact(files) {
  if (!files.length) return 'full';
  if (files.every(prose)) return 'prose';
  // Data-only packs have their own Nx builds and consumer tests. Standalone
  // tests run in main. Neither supplies a native binary or assembly input.
  return files.every(
    (file) =>
      prose(file) ||
      file.startsWith('packages/method-pack/') ||
      file.startsWith('tools/method-packs/') ||
      /^tools\/(ci|release)\/[^/]+\.test\.mjs$/.test(file),
  )
    ? 'nonbinding'
    : 'full';
}

export function workbenchImpact(files) {
  // The unreleased proof consumes the published dependency versions. Keep
  // release preparation for the existing pair independent of this rehearsal.
  return files.some(
    (file) =>
      file.startsWith('packages/modeling-workbench/') ||
      /^packages\/modeling-(core|metamodel)\/rust\/src\//.test(file) ||
      file.startsWith('bindings/') ||
      file.startsWith('tools/workbench/') ||
      file === '.github/workflows/node-bindings.yml',
  );
}

// Only successful, complete, ancestor comparisons may narrow verification.
// Never pass refs or arbitrary input to a shell.
export function selectComparison({
  status,
  base,
  head,
  cwd = process.cwd(),
  prHead = false,
}) {
  const all = (reason) => ({ mode: 'all', impact: 'full', reason });
  if (status !== 'success') return all('SHA lookup unavailable or failed');
  if (![base, head].every((sha) => /^[a-f0-9]{40}$/.test(sha ?? ''))) {
    return all('missing or malformed commit SHA');
  }
  const git = (...args) =>
    spawnSync('git', args, {
      cwd,
      encoding: 'utf8',
      env: { ...process.env, GIT_TERMINAL_PROMPT: '0' },
    });
  if (git('rev-parse', '--is-shallow-repository').stdout?.trim() !== 'false') {
    return all('incomplete Git history');
  }
  if (git('rev-parse', 'HEAD').stdout?.trim() !== head) {
    return all('comparison head differs from checkout');
  }
  if (
    [base, head].some(
      (sha) => git('cat-file', '-e', `${sha}^{commit}`).status !== 0,
    )
  ) {
    return all('commit unavailable');
  }
  // The binding jobs test the PR head, not GitHub's synthetic merge commit.
  if (prHead) {
    const common = git('merge-base', '--all', base, head);
    if (common.status !== 0 || !/^[a-f0-9]{40}$/.test(common.stdout.trim()))
      return all('missing or ambiguous merge base');
    base = common.stdout.trim();
  }
  if (
    base === head ||
    git('merge-base', '--is-ancestor', base, head).status !== 0
  ) {
    return all('comparison does not span an ancestor and checkout');
  }
  // Inspect both sides of moves. A truncated or empty diff cannot prove a skip.
  const diff = git(
    'diff',
    '--name-only',
    '--no-renames',
    '--relative',
    '-z',
    base,
    head,
    '--',
  );
  if (diff.status !== 0 || diff.error) {
    return all('comparison trees or diff unavailable');
  }
  if (!diff.stdout.endsWith('\0')) return all('empty or incomplete comparison');
  const files = diff.stdout.slice(0, -1).split('\0');
  return {
    mode: 'affected',
    base,
    head,
    impact: impact(files),
    workbench: workbenchImpact(files),
    reason: 'verified ancestor comparison',
  };
}

export function nxArguments(selection) {
  return selection.mode === 'affected'
    ? [
        'nx',
        'affected',
        '-t',
        ...targets,
        `--base=${selection.base}`,
        `--head=${selection.head}`,
      ]
    : ['nx', 'run-many', '-t', ...targets];
}

export function runValidation(
  selection,
  { run = spawnSync, env = process.env } = {},
) {
  // Do not inherit an unverified comparison, including on the broad fallback.
  const { NX_BASE, NX_HEAD, ...taskEnv } = env;
  const result = run('yarn', nxArguments(selection), {
    stdio: 'inherit',
    env: taskEnv,
  });
  // Signals/spawn errors are failures, never a successful empty run.
  return Number.isInteger(result.status) ? result.status : 1;
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  const bindings = process.argv[2] === '--bindings';
  const selection = selectComparison({
    prHead: bindings,
    status: bindings ? 'success' : process.env.COMPARISON_STATUS,
    base: process.env.COMPARISON_BASE,
    head: process.env.COMPARISON_HEAD,
  });
  const note = `${bindings ? 'Binding' : 'Nx'} selection: ${JSON.stringify(selection)}`;
  console.log(note);
  if (process.env.GITHUB_STEP_SUMMARY) {
    appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${note}\n\n`);
  }
  if (!bindings) process.exitCode = runValidation(selection);
  if (process.env.GITHUB_OUTPUT && !process.exitCode) {
    const output = bindings
      ? `skip=${selection.impact !== 'full'}\nworkbench=${selection.workbench ?? true}`
      : `impact=${selection.impact}`;
    appendFileSync(process.env.GITHUB_OUTPUT, output + '\n');
  }
}
