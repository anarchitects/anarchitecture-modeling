use napi::{Result, bindgen_prelude::Utf16String};
use napi_derive::napi;
use serde_json::Value;
#[path = "../../../../../bindings/portable/metamodel/helpers.rs"]
pub(super) mod shared;
#[napi]
pub fn generated_member_identity(
    model: Utf16String,
    subject: Utf16String,
    pack: Utf16String,
    rule: Utf16String,
    output: Utf16String,
) -> String {
    modeling_metamodel::generated_member_identity_utf16([&model, &subject, &pack, &rule, &output])
        .as_str()
        .into()
}

#[napi]
pub fn history_diagnostics(session: Value) -> Result<Value> {
    Ok(shared::history_diagnostics(session)?)
}
#[napi]
pub fn external_reference_property(id: String, required: bool) -> Value {
    shared::external_reference_property(id, required)
}
#[napi]
pub fn validate_model(v: Value) -> Result<Value> {
    Ok(crate::data_output(shared::validate_model(v)?))
}
#[napi]
pub fn notation_registry(v: Value) -> Result<Value> {
    Ok(crate::data_output(shared::notation_registry(v)?))
}
#[napi]
pub fn occurrence_notation(v: Value, resolve: bool) -> Result<Value> {
    Ok(crate::data_output(shared::occurrence_notation(v, resolve)?))
}
#[napi]
pub fn propose_default_plan(v: Value) -> Result<Value> {
    Ok(crate::data_output(shared::propose_default_plan(v)?))
}
#[napi]
pub fn apply_change_plan(state: Value, plan: Value, context: Value) -> Result<Value> {
    Ok(crate::data_output(shared::apply_change_plan(
        state, plan, context,
    )?))
}
#[napi]
pub fn inspect_document_deletion(snapshot: Value, edit: Value) -> Result<Value> {
    Ok(shared::inspect_document_deletion(snapshot, edit)?)
}
#[napi]
pub fn review_deletion(snapshot: Value, edits: Value, reviews: Value) -> Result<Vec<Value>> {
    Ok(shared::review_deletion(snapshot, edits, reviews)?)
}
#[napi]
pub fn prepare_document_edits(
    checkpoint: Value,
    command: Value,
    context: Value,
    view: bool,
) -> Result<Value> {
    Ok(crate::data_output(shared::prepare_document_edits(
        checkpoint, command, context, view,
    )?))
}
