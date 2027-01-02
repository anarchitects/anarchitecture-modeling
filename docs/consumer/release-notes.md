# Release notes

Version numbers below identify releases and compatibility changes. For normal
installation, follow the [consumer guide](README.md#installation-and-compatibility)
and keep your dependency lockfile.

## Metamodel 0.2.4

Node-API and browser WASM use Rust Metamodel 0.1.4. Packs can now
declare [fixed source and target types](api.md#validate-a-fixed-pair-of-member-types)
for ordered member groups. The npm Core pin remains 0.1.1.
See the [upgrade and rollback steps](migration.md#upgrading-to-metamodel-024).

## Metamodel 0.2.3

Node-API and browser WASM expose `validateNotationRegistry` from Rust
Metamodel 0.1.3. Check all definitions in a composed profile before opening
a model, including optional theme coverage. Diagnostics identify the exact
notation and field. Core stays pinned at npm 0.1.1 and Rust 0.0.2.
See the [upgrade and rollback steps](migration.md#upgrading-to-metamodel-023).

## Metamodel 0.2.2

Node-API and WASM use Rust metamodel 0.1.2 and retain the exact npm core
0.1.1 dependency. [Batch deletion inspection](api.md#match-proposed-edits-to-deletion-dependencies)
reports the proposed edits that could resolve each dependency. Hosts still
choose the edits and prepare the guarded command. Single-edit calls remain
compatible. See the [upgrade and rollback instructions](migration.md#upgrading-to-metamodel-022).

## Metamodel 0.2.1

Node-API and WASM use Rust metamodel 0.1.1 and retain the exact npm core
0.1.1 dependency. Packs can opt into [ordered target validation](api.md#matching-an-ordered-target-group)
to match a whole group on the referenced element and check corresponding
member types. Existing endpoint checks remain available. See the
[upgrade and rollback instructions](migration.md#upgrading-to-metamodel-021).

## Metamodel 0.2.0

The Node-API and WASM bindings use Rust metamodel 0.1.0 and require
`@anarchitects/modeling-core` 0.1.1. A pack can now require that a
relationship reference point to a link whose named role contains the
referring member. This distinguishes links with the same endpoints.

The new TypeScript `memberReference` field is optional. Existing packs
keep their behavior. The Rust source change affects callers constructing
`ConstraintDefinition` directly. See the [rule example](api.md#member-references-to-relationship-roles)
and [upgrade instructions](migration.md#upgrading-to-metamodel-020).

## Metamodel 0.1.2

This update pairs `@anarchitects/modeling-metamodel` 0.1.2 with
`@anarchitects/modeling-core` 0.1.1. The bindings use the Rust metamodel
0.0.3 sources. The new byte loader is a Rust API. Node and WASM continue
to compose [portable Method Packs](api.md#portable-method-packs) from
parsed definitions, including JSON generated from YAML at build time.

Existing applications need no changes to imports, documents or pack pins.
See [installation and rollback](migration.md#upgrading-to-metamodel-012).

## 0.1.1 — 19 December 2026

[Core 0.1.1](https://www.npmjs.com/package/@anarchitects/modeling-core/v/0.1.1)
and [metamodel 0.1.1](https://www.npmjs.com/package/@anarchitects/modeling-metamodel/v/0.1.1)
are available on npm. See the [installation and recovery evidence](https://github.com/anarchitects/anarchitecture-modeling/issues/252).

- Both packages add prebuilt Node-API addons for Linux ARM64 with glibc
  and Intel macOS. Existing imports stay the same. Linux ARM64 with musl
  remains unsupported. Check [availability and tested hosts](README.md#installation-and-compatibility)
  before installing. Metamodel 0.1.1 requires core 0.1.1.
- Metamodel adds an optional [ordered relationship member rule](api.md#ordered-relationship-member-groups).
  It checks that each member belongs to its endpoint and that the two
  ordered lists have the same length. Existing packs need no migration.
- Save a working build before upgrading. The 0.1.0 pair cannot run on
  either new Node host. See [upgrade and recovery](migration.md#upgrading-to-011).

## 0.1.0 — 16 December 2026

[Core 0.1.0](https://www.npmjs.com/package/@anarchitects/modeling-core/v/0.1.0)
and [metamodel 0.1.0](https://www.npmjs.com/package/@anarchitects/modeling-metamodel/v/0.1.0)
move runtime operations to Rust. Metamodel requires exactly core 0.1.0.

- **Breaking runtime change.** Existing package names, named imports and
  TypeScript declarations remain. Node 24 loads a native addon on supported
  hosts. The browser entry requires WASM assets and asynchronous initialization.
  The TypeScript implementation has been retired.
- Use the [verified host matrix and examples](README.md#installation-and-compatibility).
  Earlier guidance inside the published archives can still describe a
  JavaScript root under `dist/` or omit browser support. In 0.1.0 that directory
  holds declarations. Runtime imports use the public package roots.
- No document or profile migration is required for this change. Save the
  previous build and lock before upgrading. The [rollback procedure](migration.md#restore-the-004-application)
  uses 0.0.4, the last TypeScript runtime pair.

## 0.0.4

- Contract `1.1` additive profiles can attach properties and constraints to
  explicitly bound types in other modules.
- Contract `1.2` modules can declare external reference properties with
  `externalReferenceProperty`. Validation distinguishes malformed,
  unavailable, mismatched and verified references under host-supplied evidence.
- Both features are opt-in. Existing contract-1 documents keep their local
  reference semantics, model format 2 and envelope 1.
  See the [migration guide](migration.md#adopting-additive-profiles-and-external-references)
  before enabling either pin.
- Metamodel 0.0.4 depends on core 0.0.4. Core has no runtime API changes in this version.

## 0.0.3

- Metamodel adds opt-in incremental authoring for explicitly selected missing
  required scalar properties. Existing strict APIs keep their behavior.
- Authoring uses a separate document envelope. Older readers reject that format
  and retain its original bytes. Adoption is explicit; no automatic migration or
  downgrade is provided. See the [authoring guide](authoring.md).
- Package documentation now includes useful model examples and simpler installation.
- Core's runtime API is unchanged. Metamodel declares an exact dependency on the
  core release selected by Nx; update both packages together.

## 0.0.2 — 26 November 2026

- Metamodel adds `compareDocumentSnapshots` for semantic comparison by stable
  identity, with explicit differences and assessment coverage. See the
  [comparison guide](comparison.md).
- Core's runtime API and existing model/document formats are unchanged. Existing
  documents need no migration.
- The comparator is absent from earlier package versions. Applications using it
  must install a release that includes that export.
- The published README incorrectly labels comparison as unreleased. The API is
  available in this release; the next documentation update corrects the wording.

## 0.0.1 — 20 November 2026

Initial public release:

- Core: model identities, elements, members, relationships, property values,
  local references, independent views and structural validation.
- Metamodel: exact pack/profile composition, semantic and notation validation,
  reviewed defaults, guarded edits, session history and portable document encoding.

There is no automatic conversion from application-local implementations. Follow
[the migration guide](migration.md) when replacing workspace/source imports.

## Compatibility and maintenance

Metamodel declares its exact compatible core dependency; the package versions
need not match numerically. Check that dependency when updating an existing app.
Keep document-format and pack/profile pins unchanged unless deliberately migrating
them. Downgrading packages does not undo data changes.

The packages are pre-stable: compatible changes increment patch and breaking
changes increment minor. No long-term support or end-of-maintenance schedule has
been announced. Read compatibility notes and run application regressions before
upgrading. Registry entries ending in `-stage` are not supported releases.
