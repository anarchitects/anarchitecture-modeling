//! Browser ABI for the canonical modeling-core implementation.
use modeling_core::*;
use serde_json::{Value, json};
use wasm_bindgen::prelude::*;

include!("../../../../../bindings/wasm/transport.rs");
#[path = "../../../../../bindings/portable/core/validation.rs"]
mod validation;

macro_rules! identity {
    ($name:ident, $kind:ty) => {
        #[wasm_bindgen]
        #[allow(non_snake_case)]
        pub fn $name(value: &str) -> Result<(), JsError> {
            <$kind>::new(value)?;
            Ok(())
        }
    };
}
identity!(createModelId, ModelId);
identity!(createElementId, ElementId);
identity!(createRelationshipId, RelationshipId);
identity!(createMemberId, MemberId);
identity!(createModelRevision, ModelRevision);
identity!(createViewId, ViewId);
identity!(createElementOccurrenceId, ElementOccurrenceId);
identity!(createConnectorOccurrenceId, ConnectorOccurrenceId);

#[wasm_bindgen(js_name = emptyModel)]
pub fn empty_model(
    id: String,
    name: String,
    profile_id: String,
    version: String,
) -> Result<String, JsError> {
    let model = ModelDocument::new(
        id,
        name,
        ModelProfile {
            id: profile_id,
            version,
        },
    )?;
    Ok(
        json!({"formatVersion": model.format_version, "revision": model.revision.as_str()})
            .to_string(),
    )
}

projection!(
    validateModelStructure,
    (model: Value),
    validation::validate_model_structure(model)?
);
projection!(
    validateViews,
    (model: Value, views: Value),
    validation::validate_views(model, views)?
);
projection!(
    inspectReference,
    (doc: Value, r: Value, allowed: Vec<String>),
    validation::inspect_reference(doc, r, allowed)?
);
projection!(
    inspectValues,
    (doc: Value, nodes: Vec<Value>),
    validation::inspect_values(doc, nodes)?
);
