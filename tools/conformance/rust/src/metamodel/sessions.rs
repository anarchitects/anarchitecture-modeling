use super::*;
use assessment::{Context, render};

pub fn open(args: &[Value]) -> Read<Outcome> {
    let [cp] = args else {
        return Err(Problem::Invalid("expected checkpoint".into()));
    };
    Ok(Outcome::Returned(
        open_document_session::<Value>(read_argument(cp)?).write(),
    ))
}
pub(super) fn diagnostic(d: &SessionDiagnostic) -> Value {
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
pub fn prepare(args: &[Value]) -> Read<Outcome> {
    let [session, c, context, rest @ ..] = args else {
        return Err(Problem::Invalid(
            "expected session, command, context and optional policy".into(),
        ));
    };
    let session: DocumentSession<Value> = read_argument(session)?;
    let c = read_argument(c)?;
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
    Ok(Outcome::Returned(match result {
        PrepareSessionResult::Prepared {
            command,
            expected_revision,
            candidate,
            assessment,
        } => {
            json!({
                "status": "prepared", "command": command.write(),
                "expectedRevision": expected_revision.write(), "candidate": candidate.write(),
                "assessment": render(assessment, &candidate.checkpoint.snapshot.extensions),
            })
        }
        PrepareSessionResult::Replayed { receipt } => {
            json!({"status":"replayed","receipt":receipt.write()})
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
    }))
}
pub fn prune(args: &[Value]) -> Read<Outcome> {
    let [session, rest @ ..] = args else {
        return Err(Problem::Invalid("expected session".into()));
    };
    let keep = match rest {
        [] => 0,
        [n] => match n
            .as_u64()
            .filter(|v| *v < (1u64 << 53))
            .and_then(|v| usize::try_from(v).ok())
        {
            Some(v) => v,
            None => {
                return Ok(Outcome::Threw(crate::fixture::ExpectedError {
                    name: "RangeError".into(),
                    message: "keepUndo must be a nonnegative safe integer.".into(),
                }));
            }
        },
        _ => return Err(Problem::Invalid("unexpected pruning arguments".into())),
    };
    Ok(Outcome::Returned(
        prune_document_history::<Value>(read_argument(session)?, keep).write(),
    ))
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
