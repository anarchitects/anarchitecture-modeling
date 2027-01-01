//! Versioned, data-only modeling definitions. Compose a profile from a caller-supplied
//! registry, then resolve effective types by their complete pack, kind and type identity.
//! Extension support describes registration only. The caller retains its opaque payload.
//!
//! [`load_method_packs`] accepts the manifest and definition bytes from each selected
//! portable artifact. Supply trusted coordinates and pins via [`MethodPackSource`].
//! Use [`compose_modeling_profile`] directly for an existing typed registry.
//!
//! [`validate_model`] checks structure, composed types, declared values and member-group
//! rules. [`assess_document`] also checks views, occurrence notation and receipt headers.
//! Inspect the result's diagnostics and semantic coverage before admitting a strict
//! candidate with [`DocumentAssessment::allows_strict_candidate`].
//!
//! [`propose_default_plan`] compares configured defaults with current values and generated
//! baselines. [`apply_change_plan`] checks guards and the complete candidate, returning a
//! new snapshot and inverse records. An exact retry returns the prior receipt with current state.
//!
//! [`prepare_semantic_command`] and [`prepare_view_command`] check authored edit batches.
//! Review one removal with [`inspect_document_deletion`] or match proposed resolver edits
//! for an ordered batch with [`inspect_document_deletions`]. Only a prepared result
//! carries a candidate. The host rechecks the expected revision and its authority before saving.
//!
//! Open a trusted checkpoint with [`open_document_session`]. [`prepare_session_command`]
//! groups semantic and view edits, reviewed defaults, or a guarded undo/redo into one candidate.
//! [`inspect_document_reversal`] exposes any removals that need a deletion review. Reopening
//! clears live history and preserves receipts for exact command or plan retries.
//!
//! Persist a checkpoint with [`encode_document`]. [`decode_document`] borrows the original
//! bytes for recovery and returns the classification and assessment with a decoded checkpoint.
//! The host supplies the context and limits, opens the session and owns durable writes.
//!
//! [`compare_document_snapshots`] compares semantic content using stable identities, selected
//! definitions and caller-supplied evidence. Check coverage alongside differences. Both revision
//! tokens remain available for the host’s separate concurrency checks.
//!
//! [`prepare_authoring_import`] admits an existing checkpoint under a caller-selected exact
//! policy. [`prepare_authoring_command`] retains semantic diagnostics for incomplete drafts.
//! Persist its separate version-1 envelope with [`encode_authoring_document`] and recover the
//! checkpoint and historical receipts with [`decode_authoring_document`].
//!
//! A missing module produces a diagnostic at the selection that requested it.
//! ```
//! use anarchitects_modeling_core::ModelProfile;
//! use anarchitects_modeling_metamodel::{compose_modeling_profile, Dimension, PackReference, ProfileDefinition, Selection};
//!
//! let profile = ProfileDefinition {
//!     identity: ModelProfile { id: "example".into(), version: "1".into() },
//!     selections: vec![Selection {
//!         dimension: Dimension::Method,
//!         pack: PackReference { id: "example:method".into(), version: "1".into(), contract_version: "1".into() },
//!     }],
//! };
//! let diagnostics = compose_modeling_profile(&profile, &[]).unwrap_err();
//! assert_eq!(diagnostics[0].code, "missing-pack");
//! assert_eq!(diagnostics[0].path, "profile.selections.method");
//! ```

mod external;
pub use external::*;

mod checks;
mod composition;
mod definitions;
mod guards;

pub use composition::{compose_modeling_profile, compose_profile_input, resolve_type_definition};
pub use definitions::*;

mod validation;
pub use validation::*;
mod notation;
pub use notation::*;
mod assessment;
pub use assessment::*;
mod plans;
pub use plans::*;
mod edits;
pub use edits::*;
mod codec;
pub use codec::*;

mod comparison;
pub use comparison::*;

mod authoring;
pub use authoring::*;
