use super::*;
use assessment::{Context, render};

pub(crate) fn diagnostic(d: &SessionDiagnostic) -> Value {
    let severity = match d.severity {
        modeling_core::Severity::Error => "error",
        modeling_core::Severity::Warning => "warning",
    };
    let mut result = json!({
        "code": d.code, "message": d.message, "severity": severity, "location": d.location.write(),
    });
    if let Some(id) = &d.command_id {
        result["commandId"] = json!(id);
    }
    result
}
// Typed operations own the values. Reuse the insertion order of copied input data
// when projecting their result back to an ordered JSON checkpoint.
pub(super) fn order_like(value: &mut Value, original: &Value) {
    match (value, original) {
        (Value::Object(fields), Value::Object(template)) => {
            let mut remaining = std::mem::take(fields);
            let keys: Vec<_> = template
                .keys()
                .chain(remaining.keys().filter(|key| !template.contains_key(*key)))
                .cloned()
                .collect();
            for key in keys {
                if let Some(mut item) = remaining.swap_remove(&key) {
                    if let Some(source) = template.get(&key) {
                        order_like(&mut item, source);
                    }
                    fields.insert(key, item);
                }
            }
        }
        (Value::Array(items), Value::Array(template)) => {
            for (item, source) in items.iter_mut().zip(template) {
                order_like(item, source);
            }
        }
        _ => {}
    }
}

pub(super) fn restore_checkpoint(cp: &mut Value, previous: &Value, command: &Value) {
    order_like(&mut cp["snapshot"], &previous["snapshot"]);
    let receipts = cp["commands"]
        .as_array_mut()
        .expect("prepared receipt list");
    let (latest, earlier) = receipts.split_last_mut().expect("prepared receipt");
    earlier.clone_from_slice(previous["commands"].as_array().expect("input receipts"));
    latest["command"] = command.clone();
    if let Some(edits) = command["edits"].as_array() {
        order_like(&mut latest["execution"]["edits"], &command["edits"]);
        if let Some(inverse) = latest["inverse"].as_array_mut() {
            for (item, forward) in inverse.iter_mut().zip(edits.iter().rev()) {
                order_like(item, forward);
            }
        }
    }
}

pub fn prepare(args: &[Value]) -> Read<Outcome> {
    let [input, raw_command, context, rest @ ..] = args else {
        return Err(Problem::Invalid(
            "expected session, command, context and optional policy".into(),
        ));
    };
    let session: DocumentSession<Value> = read_argument(input)?;
    let c = read_argument(raw_command)?;
    let ctx = Context::read(context)?;
    let defaults: Vec<DefaultRule> = read_argument(&context["defaultRules"])?;
    let policy = match rest {
        [] => DocumentHistoryPolicy::default(),
        [p] => read_argument(p)?,
        _ => return Err(Problem::Invalid("unexpected session arguments".into())),
    };
    let result = prepare_session_command(
        &session,
        &c,
        &ctx.assessment(),
        &defaults,
        ctx.evidence.as_ref(),
        policy,
    );
    Ok(Outcome::Returned(prepared(
        result,
        &session,
        input,
        &c,
        raw_command,
    )?))
}

// Shared by Metamodel and Workbench. Keep replay identity and the ordered
// representation of retained receipts identical on both surfaces.
pub(crate) fn prepared(
    result: PrepareSessionResult<Value>,
    session: &DocumentSession<Value>,
    input: &Value,
    c: &DocumentCommand,
    raw_command: &Value,
) -> Read<Value> {
    let raw_receipts = input["checkpoint"]["commands"]
        .as_array()
        .ok_or_else(|| Problem::Invalid("expected command receipts".into()))?;
    let previous = &input["checkpoint"];
    let applied = &previous["snapshot"]["applied"];
    Ok(match result {
        PrepareSessionResult::Prepared {
            command: _,
            expected_revision,
            candidate,
            assessment,
        } => {
            let mut projected = candidate.write();
            if let Some(records) = projected["checkpoint"]["snapshot"]["applied"].as_array_mut() {
                for record in records {
                    if let Some(prior) = applied
                        .as_array()
                        .into_iter()
                        .flatten()
                        .find(|r| r["plan"]["id"] == record["plan"]["id"])
                    {
                        *record = prior.clone();
                    } else if raw_command["kind"] == "apply-defaults"
                        && record["plan"]["id"] == raw_command["plan"]["id"]
                    {
                        record["plan"] = raw_command["plan"].clone();
                    }
                }
            }
            restore_checkpoint(&mut projected["checkpoint"], previous, raw_command);
            json!({
                "status": "prepared", "command": raw_command,
                "expectedRevision": expected_revision.write(), "candidate": projected,
                "assessment": render(assessment, &candidate.checkpoint.snapshot.extensions),
            })
        }
        PrepareSessionResult::Replayed { receipt } => {
            let retained = raw_receipts
                .iter()
                .find(|r| r["command"]["id"] == receipt.command.id)
                .expect("replayed receipt belongs to checkpoint");
            let prior = &retained["command"];
            let matches = if receipt.command.id == c.id {
                same(prior, raw_command)
            } else {
                same(&prior["plan"], &raw_command["plan"])
            };
            if matches {
                json!({"status":"replayed","receipt":retained})
            } else {
                json!({"status":"rejected","diagnostics":[diagnostic(&replay_conflict(c,&receipt.command.id))]})
            }
        }
        PrepareSessionResult::Rejected {
            diagnostics,
            assessment,
        } => {
            let mut v = json!({"status":"rejected","diagnostics":diagnostics.iter().map(diagnostic).collect::<Vec<_>>()});
            if let Some(a) = assessment {
                v["assessment"] = render(a, &session.checkpoint.snapshot.extensions);
            }
            v
        }
    })
}
pub fn reversal(args: &[Value]) -> Read<Outcome> {
    let [session, d, id] = args else {
        return Err(Problem::Invalid(
            "expected session, direction and transaction ID".into(),
        ));
    };
    let session: DocumentSession<Value> = read_argument(session)?;
    let direction = match d.as_str() {
        Some("undo") => Reversal::Undo,
        Some("redo") => Reversal::Redo,
        _ => return Err(Problem::Invalid("invalid reversal direction".into())),
    };
    Ok(Outcome::Returned(
        match inspect_document_reversal(&session, direction, &String::read(id)?) {
            Err(d) => json!({"status":"rejected","diagnostics":[diagnostic(&d)]}),
            Ok(p) => {
                let deletions: Vec<_> = p.deletions.iter().map(|(index, impact)| {
                    let coverage = match impact.coverage {
                        DeletionCoverage::Complete => "complete",
                        DeletionCoverage::Partial => "partial",
                        DeletionCoverage::NotApplicable => "not-applicable",
                    };
                    json!({"operationIndex":index,"coverage":coverage,"dependents":impact.dependents.write()})
                }).collect();
                json!({
                    "status":"ready", "transactionId":p.transaction_id,
                    "execution":p.execution.write(), "deletions":deletions,
                })
            }
        },
    ))
}
