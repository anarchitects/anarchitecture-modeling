//! Native workspace reference for Modeling Foundation's metamodel crate.
//!
//! A metamodel consumer in this workspace can link both library entries.
//! ```
//! use modeling_core as _;
//! use modeling_metamodel as _;
//! ```

// Compile the dependency through Cargo's library entry.
use modeling_core as _;
