use modeling_core::*;
use napi_derive::napi;
use serde_json::{Value, json};

#[derive(Debug)]
enum Problem {
    Invalid(String),
}
impl From<Problem> for napi::Error {
    fn from(Problem::Invalid(message): Problem) -> Self {
        Self::from_reason(message)
    }
}
mod wire {
    use super::*;
    include!("../../../portable/core/wire.rs");
    include!("../../../portable/core/model.rs");
    enumeration!(EntityKind,"element"=>Element,"model"=>Model,"member"=>Member,"relationship"=>Relationship);
    include!("../../../portable/core/structural.rs");
}
use wire::Wire;

fn diagnostic(error: ModelDiagnostic) -> Value {
    json!({"code": error.code, "severity":"error", "location":error.location.write(), "message":error.message})
}

#[napi]
pub fn validate_model_structure(model: Value) -> napi::Result<Value> {
    let input = wire::ModelInput::read(model)?;
    let checked =
        modeling_core::validate_model_structure_input(&input.model, |id| !id.starts_with('!'));
    let mut result = json!({"valid":checked.valid,"diagnostics":checked.diagnostics.into_iter().map(diagnostic).collect::<Vec<_>>()});
    input.restore_output(&mut result["diagnostics"]);
    Ok(result)
}
fn scope(v: &Value) -> napi::Result<InputScope> {
    Ok(InputScope {
        model: u32::read(&v["model"])?,
        elements: Vec::read(&v["elements"])?,
        members: Vec::read(&v["members"])?,
        relationships: Vec::read(&v["relationships"])?,
    })
}
fn reference(v: &Value) -> InputReference {
    InputReference {
        kind: EntityKind::read(&v["kind"]).ok(),
        id: u32::read(&v["id"]).ok(),
        model: u32::read(&v["model"]).ok(),
    }
}
#[napi]
pub fn inspect_reference(document: Value, r: Value, allowed: Vec<String>) -> napi::Result<Value> {
    let kinds = allowed
        .into_iter()
        .filter_map(|s| EntityKind::read(&Value::String(s)).ok())
        .collect::<Vec<_>>();
    Ok(
        match scope(&document)?
            .resolve(&reference(&r), &kinds)
            .diagnostic()
        {
            Some((code, message)) => json!({"code":code,"message":message}),
            None => Value::Null,
        },
    )
}
#[napi]
pub fn inspect_values(document: Value, nodes: Vec<Value>) -> napi::Result<Value> {
    let mut values = Vec::with_capacity(nodes.len());
    for v in nodes {
        let shape = match v["shape"].as_str() {
            Some("non-record") => TaggedInput::NonRecord,
            Some("cycle") => TaggedInput::Cycle,
            _ => match v["kind"].as_str() {
                Some("scalar") => TaggedInput::Scalar {
                    valid: v["scalar"] == true,
                },
                Some("reference") => TaggedInput::Reference(reference(&v["reference"])),
                Some("list") => TaggedInput::List {
                    array: v["array"] == true,
                },
                Some("record") => TaggedInput::Record {
                    plain: v["plain"] == true,
                },
                _ => TaggedInput::Unknown,
            },
        };
        values.push(InputValue {
            shape,
            keys: v
                .get("keys")
                .map(Vec::read)
                .transpose()?
                .unwrap_or_default(),
        });
    }
    Ok(Value::Array(validate_input_values(&scope(&document)?,&values).into_iter().map(|d|json!({"node":d.node,"reference":d.reference,"code":d.code,"message":d.message})).collect()))
}
#[napi]
pub fn validate_views(model: Value, views: Value) -> napi::Result<Vec<Value>> {
    Ok(modeling_core::validate_views(&ModelDocument::read(&model)?, &Vec::read(&views)?)
        .into_iter().map(|d| {
            let at = d.location;
            let mut loc = json!({"modelId":at.model_id.as_str(),"viewId":at.view_id.as_str(),"viewIndex":at.view_index,"path":at.path.write()});
            if let Some(id) = at.occurrence_id { loc["occurrenceId"] = id.write()["id"].clone(); }
            let mut result = json!({"code":d.code,"message":d.message,"severity":"error","location":loc});
            if let Some(target) = d.semantic_target { result["semanticTarget"] = target.write(); }
            result
        }).collect())
}
