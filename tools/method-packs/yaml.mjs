// Build-only YAML subset. Check the syntax tree before JS coercion or alias expansion.
import { readFileSync } from 'node:fs';
import { isAlias, isMap, isPair, isScalar, parseDocument, visit } from 'yaml';

function compile(bytes) {
  if (bytes.length > 4 * 1024 * 1024) throw new Error('source exceeds 4 MiB');
  const doc = parseDocument(
    new TextDecoder('utf-8', { fatal: true }).decode(bytes),
    {
      version: '1.2',
      schema: 'core',
      merge: false,
      prettyErrors: false,
      strict: true,
      uniqueKeys: true,
    },
  );
  const [problem] = [...doc.errors, ...doc.warnings];
  if (problem) throw problem;
  if (
    !isMap(doc.contents) ||
    doc.directives.yaml.explicit ||
    Object.keys(doc.directives.tags).some((k) => k !== '!!')
  )
    throw new Error('expected one mapping without directives');

  visit(doc, (_, node, path) => {
    if (path.length > 128) throw new Error('excessive nesting');
    if (!node || isAlias(node) || node.anchor || node.tag)
      throw new Error(
        'aliases, anchors, tags and implicit empty values are forbidden',
      );
    if (
      isPair(node) &&
      (!isScalar(node.key) ||
        typeof node.key.value !== 'string' ||
        node.key.value === '<<')
    )
      throw new Error('expected string keys without merge keys');
    if (!isScalar(node)) return;
    const value = node.value;
    if (value === null && node.source === '')
      throw new Error('write null explicitly');
    if (typeof value === 'string' && !value.isWellFormed())
      throw new Error('invalid Unicode');
    if (
      typeof value === 'number' &&
      (!Number.isFinite(value) ||
        Math.abs(value) > Number.MAX_SAFE_INTEGER ||
        node.source !== JSON.stringify(value))
    )
      throw new Error('expected a lossless canonical JSON number');
  });
  return JSON.stringify(doc.toJS({ maxAliasCount: 0 }), null, 2) + '\n';
}

try {
  process.stdout.write(compile(readFileSync(0)));
} catch (error) {
  console.error('Invalid Method Pack YAML:', error.message);
  process.exitCode = 1;
}
