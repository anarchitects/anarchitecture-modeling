use crate::metamodel::{
    assessment::{location, notation_result, semantics},
    sessions::diagnostic,
    wire::{Wire, read_evidence},
};
use modeling_metamodel::*;
use napi::{Result, bindgen_prelude::Utf16String};
use napi_derive::napi;
use serde_json::{Value, json};

#[napi]
pub fn history_diagnostics(session: Value) -> Result<Value> {
    let session: DocumentSession<Value> = Wire::read(&session)?;
    let errors = modeling_metamodel::history_diagnostics(&session);
    Ok(Value::Array(errors.iter().map(diagnostic).collect()))
}

#[napi]
pub fn external_reference_property(id: String, required: bool) -> Value {
    modeling_metamodel::external_reference_property(id, required).write()
}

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

fn items<T: Wire>(v: &Value, key: &str) -> Result<Vec<T>> {
    Ok(v.get(key)
        .map(Vec::<T>::read)
        .transpose()?
        .unwrap_or_default())
}

#[napi]
pub fn validate_model(v: Value) -> Result<Value> {
    validate_model_data(v).map(crate::data_output)
}
fn validate_model_data(v: Value) -> Result<Value> {
    let model = model_input::ModelInput::read(v["model"].clone())?;
    let input = ModelValidationInput {
        model: &model.model,
        profile: &Wire::read(&v["profile"])?,
        registry: &Vec::read(&v["registry"])?,
        constraints: &items(&v, "constraints")?,
        extensions: &items(&v, "extensions")?,
        rules: &items(&v, "rules")?,
    };
    let mut result = semantics(&validate_model_with_evidence(
        &input,
        v.get("externalEvidence").map(read_evidence).as_ref(),
    ));
    model.restore_output(&mut result["diagnostics"]);
    Ok(result)
}

#[napi]
pub fn occurrence_notation(v: Value, resolve: bool) -> Result<Value> {
    occurrence_notation_data(v, resolve).map(crate::data_output)
}
fn occurrence_notation_data(v: Value, resolve: bool) -> Result<Value> {
    let input = OccurrenceNotationInput {
        model: &Wire::read(&v["model"])?,
        view: &Wire::read(&v["view"])?,
        occurrence: &Wire::read(&v["occurrence"])?,
        notation: &Wire::read(&v["notation"])?,
        registry: &Vec::read(&v["registry"])?,
        composition: &Wire::read(&v["composition"])?,
    };
    let collection = if v["occurrence"]["kind"] == "element-occurrence" {
        "elements"
    } else {
        "connectors"
    };
    let keys = v["view"][collection]
        .as_array()
        .into_iter()
        .flatten()
        .find(|o| o["id"] == v["occurrence"]["id"])
        .and_then(|o| o["overrides"].as_object())
        .map(|o| o.keys().cloned().collect::<Vec<_>>())
        .unwrap_or_default();
    if resolve {
        return Ok(notation_result(&resolve_notation_input(
            &input,
            &Wire::read(&v["theme"])?,
            &keys,
        )));
    }
    Ok(match validate_notation_input(&input, &keys) {
        Ok(v) => {
            json!({"ok":true,"value":{"notation":v.notation.write(),"appearance":v.appearance.write(),"accessibility":v.accessibility.write(),"accessibilityAssessment":"pending-host-verification"}})
        }
        Err(errors) => notation_result(&Err(errors)),
    })
}

fn with_change_context(
    v: &Value,
    call: impl FnOnce(&ChangeContext<Value>) -> Result<Value>,
) -> Result<Value> {
    let validation = &v["validation"];
    let evidence = validation.get("externalEvidence").map(read_evidence);
    let ctx = ChangeContext {
        profile: &Wire::read(&validation["profile"])?,
        registry: &Vec::read(&validation["registry"])?,
        constraints: &items(validation, "constraints")?,
        extensions: &items(validation, "extensions")?,
        validation_rules: &items(validation, "rules")?,
        external_evidence: evidence.as_ref(),
        default_rules: &Vec::read(&v["defaultRules"])?,
    };
    call(&ctx)
}
fn diagnostics(errors: &[ChangeDiagnostic]) -> Value {
    Value::Array(errors.iter().map(|d| {
        let mut v = json!({"code":d.code,"severity":match d.severity {modeling_core::Severity::Error=>"error",modeling_core::Severity::Warning=>"warning"},"message":d.message,"location":location(&d.location),"planId":d.plan_id});
        if let Some(origin) = &d.origin {v["origin"] = origin.write();}
        v
    }).collect())
}
#[napi]
pub fn propose_default_plan(v: Value) -> Result<Value> {
    propose_default_plan_data(v).map(crate::data_output)
}
fn propose_default_plan_data(v: Value) -> Result<Value> {
    let input = DefaultProposalInput {
        state: &Wire::read(&v["state"])?,
        subject: &Wire::read(&v["subject"])?,
        plan_id: &String::read(&v["planId"])?,
        next_revision: &Wire::read(&v["nextRevision"])?,
        source: &Wire::read(&v["source"])?,
        rules: &Vec::read(&v["rules"])?,
    };
    with_change_context(&v["context"], |ctx| {
        let result = modeling_metamodel::propose_default_plan(&input, ctx);
        let mut v = match result.plan {
            Ok(plan) => json!({"ok":true,"plan":plan.write()}),
            Err(errors) => json!({"ok":false,"diagnostics":diagnostics(&errors)}),
        };
        v["comparisons"] = result.comparisons.write();
        Ok(v)
    })
}
#[napi]
pub fn apply_change_plan(state: Value, plan: Value, context: Value) -> Result<Value> {
    apply_change_plan_data(state, plan, context).map(crate::data_output)
}
fn apply_change_plan_data(state: Value, plan: Value, context: Value) -> Result<Value> {
    let state = Wire::read(&state)?;
    let mut raw = plan;
    let mut unknown = Vec::new();
    if let Some(ops) = raw["operations"].as_array_mut() {
        let mut supported = Vec::new();
        for (i, op) in std::mem::take(ops).into_iter().enumerate() {
            if matches!(
                op["change"]["kind"].as_str(),
                Some("add-member" | "update-member" | "set-property")
            ) {
                supported.push(op);
            } else {
                unknown.push((i, Wire::read(&op["origin"])?));
            }
        }
        *ops = supported;
    }
    let plan = Wire::read(&raw)?;
    with_change_context(&context, |ctx| {
        Ok(
            match modeling_metamodel::apply_change_plan_input(&state, &plan, ctx, &unknown) {
                Ok(r) => {
                    json!({"ok":true,"status":match r.status {ApplyStatus::Applied=>"applied",ApplyStatus::Replayed=>"replayed"},"state":r.state.write(),"record":r.record.write()})
                }
                Err(r) => {
                    let mut v = json!({"ok":false,"diagnostics":diagnostics(&r.diagnostics)});
                    if let Some(result) = r.validation {
                        v["validation"] = semantics(&result);
                    }
                    v
                }
            },
        )
    })
}

#[napi]
pub fn inspect_document_deletion(snapshot: Value, edit: Value) -> Result<Value> {
    let checkpoint: DocumentCheckpoint<Value> =
        Wire::read(&json!({"snapshot":snapshot,"commands":[]}))?;
    let result = modeling_metamodel::inspect_document_deletion(&checkpoint, &Wire::read(&edit)?);
    let coverage = match result.coverage {
        DeletionCoverage::Complete => "complete",
        DeletionCoverage::Partial => "partial",
        DeletionCoverage::NotApplicable => "not-applicable",
    };
    Ok(json!({"coverage":coverage,"dependents":result.dependents.write()}))
}
#[napi]
pub fn review_deletion(snapshot: Value, edits: Value, reviews: Value) -> Result<Vec<Value>> {
    let reviews = reviews
        .as_array()
        .ok_or_else(|| napi::Error::from_reason("Expected deletion reviews"))?;
    let typed = reviews
        .iter()
        .map(|r| {
            Ok(DeletionReview {
                operation_index: r["operationIndex"]
                    .as_u64()
                    .and_then(|i| usize::try_from(i).ok())
                    .unwrap_or(usize::MAX),
                dependents: Vec::read(&r["dependents"])?,
            })
        })
        .collect::<Result<Vec<_>>>()?;
    let issues = modeling_metamodel::review_deletion(
        &DocumentSnapshot::<Value>::read(&snapshot)?,
        &Vec::read(&snapshot["baselines"])?,
        &Vec::read(&edits)?,
        &typed,
    );
    Ok(issues
        .into_iter()
        .map(|issue| {
            let index = match issue.position {
                ReviewPosition::Edit(i) => json!(i),
                ReviewPosition::Review(i) => reviews[i]["operationIndex"].clone(),
            };
            let mut v = json!({"index":index,"message":issue.message});
            if let Some(at) = issue.location {
                v["location"] = at.write();
            }
            v
        })
        .collect())
}
#[napi]
pub fn prepare_document_edits(
    checkpoint: Value,
    command: Value,
    context: Value,
    view: bool,
) -> Result<Value> {
    prepare_document_edits_data(checkpoint, command, context, view).map(crate::data_output)
}
fn prepare_document_edits_data(
    checkpoint: Value,
    command: Value,
    context: Value,
    view: bool,
) -> Result<Value> {
    use crate::metamodel::assessment::{Context, render};
    let cp: DocumentCheckpoint<Value> = Wire::read(&checkpoint)?;
    let mut typed_command = command.clone();
    let mut indices = std::collections::BTreeMap::new();
    if let Some(reviews) = typed_command["deletionReviews"].as_array_mut() {
        for (i, r) in reviews.iter_mut().enumerate() {
            let index = &mut r["operationIndex"];
            if index.as_u64().is_none() {
                let sentinel = u64::MAX - i as u64;
                indices.insert(sentinel, std::mem::replace(index, json!(sentinel)));
            }
        }
    }
    let c = Wire::read(&typed_command)?;
    let ctx = Context::read(&context)?;
    let scope = if view {
        DocumentEditScope::View
    } else {
        DocumentEditScope::Semantic
    };
    Ok(
        match modeling_metamodel::prepare_document_edits(
            &cp,
            &c,
            &ctx.assessment(),
            ctx.evidence.as_ref(),
            scope,
        ) {
            PrepareEditResult::Replayed { receipt } => {
                json!({"status":"replayed","receipt":receipt.write()})
            }
            PrepareEditResult::Prepared {
                expected_revision,
                candidate,
                assessment,
            } => {
                json!({"status":"prepared","command":command,"expectedRevision":expected_revision.as_str(),"candidate":candidate.write(),"assessment":render(assessment,&candidate.snapshot.extensions)})
            }
            PrepareEditResult::Rejected {
                diagnostics,
                assessment,
            } => {
                let mut v = json!({"status":"rejected","diagnostics":diagnostics.iter().map(|d|json!({"commandId":d.command_id,"code":d.code,"message":d.message,"severity":"error","location":d.location.write()})).collect::<Vec<_>>()});
                for d in v["diagnostics"].as_array_mut().expect("diagnostic list") {
                    let path = &mut d["location"]["path"];
                    if path[0] == "deletionReviews"
                        && let Some(original) = path[1].as_u64().and_then(|i| indices.get(&i))
                    {
                        path[1] = original.clone();
                    }
                }
                if let Some(a) = assessment {
                    v["assessment"] = render(a, &cp.snapshot.extensions);
                }
                v
            }
        },
    )
}

mod model_input {
    use crate::{Problem, metamodel::wire::*};
    use modeling_core::*;
    use serde_json::{Value, json};
    include!("../../../portable/core/structural.rs");
}
