//! Host-neutral model structure and diagram occurrences for native Rust callers.
//! A document owns its semantic entities. Views reference those entities separately.
//! Validators take typed inputs; wire decoding and semantic policy belong to metamodel.
//!
//! Identities are checked at construction and retain their exact spelling. Model values
//! are owned, tagged trees, so arbitrary object fields and cycles cannot enter through
//! the typed API. Validators check cross-entity invariants and numeric values.
//!
//! ```
//! use anarchitects_modeling_core::{ModelDocument, ModelProfile, validate_model_structure};
//!
//! let model = ModelDocument::new("001", "Example", ModelProfile {
//!     id: "example".into(), version: "1".into(),
//! })?;
//! assert_eq!(model.id.as_str(), "001");
//! assert!(validate_model_structure(&model).valid);
//! # Ok::<(), anarchitects_modeling_core::CreateModelError>(())
//! ```
//!
//! The core-only dependency closure excludes the metamodel crate.
//! ```compile_fail
//! use anarchitects_modeling_metamodel as _;
//! ```

mod changes;
mod identity;
mod model;
mod validation;
mod views;

pub use changes::*;
pub use identity::*;
pub use model::*;
pub use validation::{
    InputDiagnostic, InputReference, InputScope, InputValue, ModelDiagnostic, ModelLocation,
    PathSegment, ReferenceResolution, Severity, StructuralValidationResult, TaggedInput,
    ValueShapeIssue, validate_input_values, validate_model_reference, validate_model_structure,
    validate_model_structure_input, validate_model_value,
};
pub use views::*;
