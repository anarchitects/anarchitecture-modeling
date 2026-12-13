//! Synchronous Node-API conversions for the modeling-core crate.
use modeling_core::{
    ConnectorOccurrenceId, ElementId, ElementOccurrenceId, MemberId, ModelDocument, ModelId,
    ModelProfile, ModelRevision, RelationshipId, ViewId,
};
use napi::{Error, Result, bindgen_prelude::Utf16String};
use napi_derive::napi;

macro_rules! identity {
    ($function:ident, $kind:ty) => {
        #[napi]
        pub fn $function(value: Utf16String) -> Result<Utf16String> {
            // An unpaired code unit and its replacement are both nonblank. Validate
            // with the domain constructor and return the caller's exact code units.
            <$kind>::new(value.to_string())
                .map_err(|error| Error::from_reason(error.to_string()))?;
            Ok(value)
        }
    };
}

identity!(create_model_id, ModelId);
identity!(create_element_id, ElementId);
identity!(create_relationship_id, RelationshipId);
identity!(create_member_id, MemberId);
identity!(create_model_revision, ModelRevision);
identity!(create_view_id, ViewId);
identity!(create_element_occurrence_id, ElementOccurrenceId);
identity!(create_connector_occurrence_id, ConnectorOccurrenceId);

#[napi(object)]
pub struct EmptyModel {
    pub format_version: u32,
    pub revision: String,
}

#[napi]
pub fn empty_model(
    id: String,
    name: String,
    profile_id: String,
    version: String,
) -> Result<EmptyModel> {
    let model = ModelDocument::new(
        id,
        name,
        ModelProfile {
            id: profile_id,
            version,
        },
    )
    .map_err(|error| Error::from_reason(error.to_string()))?;
    Ok(EmptyModel {
        format_version: model.format_version,
        revision: model.revision.as_str().into(),
    })
}

mod validation;

#[derive(Debug)]
enum Problem {
    Invalid(String),
}
impl From<Problem> for napi::Error {
    fn from(Problem::Invalid(message): Problem) -> Self {
        Self::from_reason(message)
    }
}
