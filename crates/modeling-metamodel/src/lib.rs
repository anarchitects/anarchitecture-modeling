//! Versioned, data-only modeling definitions. Compose a profile from a caller-supplied
//! registry, then resolve effective types by their complete pack, kind and type identity.
//! Extension support describes registration only. The caller retains its opaque payload.
//!
//! A missing module produces a diagnostic at the selection that requested it.
//! ```
//! use modeling_core::ModelProfile;
//! use modeling_metamodel::{compose_modeling_profile, Dimension, PackReference, ProfileDefinition, Selection};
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

mod checks;
mod composition;
mod definitions;

pub use composition::{compose_modeling_profile, resolve_type_definition};
pub use definitions::*;
