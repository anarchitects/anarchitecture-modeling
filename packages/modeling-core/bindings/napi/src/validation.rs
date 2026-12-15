use napi_derive::napi;
use serde_json::Value;
#[path = "../../../../../bindings/portable/core/validation.rs"]
mod shared;
#[napi]
pub fn validate_model_structure(model: Value) -> napi::Result<Value> {
    Ok(shared::validate_model_structure(model)?)
}

#[napi]
pub fn inspect_reference(document: Value, r: Value, allowed: Vec<String>) -> napi::Result<Value> {
    Ok(shared::inspect_reference(document, r, allowed)?)
}

#[napi]
pub fn inspect_values(document: Value, nodes: Vec<Value>) -> napi::Result<Value> {
    Ok(shared::inspect_values(document, nodes)?)
}

#[napi]
pub fn validate_views(model: Value, views: Value) -> napi::Result<Vec<Value>> {
    Ok(shared::validate_views(model, views)?)
}
