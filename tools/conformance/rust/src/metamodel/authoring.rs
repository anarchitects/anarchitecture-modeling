use super::*;
use sessions::diagnostic;

fn with_context<T>(input: &Value, f: impl FnOnce(&AuthoringContext) -> Read<T>) -> Read<T> {
    let doc = &input["document"];
    // Binding compares exact definition content. Require the registry to survive
    // conversion losslessly even where assessment can tolerate redundant fields.
    let defs = assessment::Context::with_packs(doc, read_argument(&doc["packs"])?)?;
    let rules: Vec<DefaultRule> = read_argument(&doc["defaultRules"])?;
    let policy: Option<AuthoringPolicy> = input.get("policy").and_then(|p| read_argument(p).ok());
    let defs_ctx = defs.assessment();
    f(&AuthoringContext {
        document: SessionContext {
            assessment: &defs_ctx,
            default_rules: &rules,
            external_evidence: defs.evidence.as_ref(),
        },
        policy: policy.as_ref(),
    })
}
fn render(a: AuthoringAssessment, extensions: &[ExtensionEnvelope<Value>]) -> Value {
    let admission = match a.admission {
        AuthoringAdmission::Complete => "complete",
        AuthoringAdmission::Incomplete => "incomplete",
        AuthoringAdmission::Blocked => "blocked",
    };
    json!({
        "admission": admission,
        "assessment": assessment::render(a.assessment, extensions),
        "deficiencies": a.deficiencies.write(),
        "diagnostics": a.diagnostics.iter().map(diagnostic).collect::<Vec<_>>(),
    })
}
fn prepared(
    result: PrepareAuthoringResult<Value>,
    extensions: &[ExtensionEnvelope<Value>],
) -> Outcome {
    Outcome::Returned(match result {
        PrepareAuthoringResult::Prepared {
            command,
            expected_revision,
            candidate,
            assessment,
        } => {
            json!({
                "status": "authoring-prepared",
                "command": command.write(),
                "expectedRevision": expected_revision.write(),
                "candidate": candidate.write(),
                "assessment": render(assessment, &candidate.checkpoint.document.snapshot.extensions),
            })
        }
        PrepareAuthoringResult::Replayed { receipt, binding } => {
            json!({"status":"authoring-replayed","receipt":receipt.write(),"binding":binding.write()})
        }
        PrepareAuthoringResult::Rejected {
            diagnostics,
            assessment,
        } => {
            let mut v = json!({"status":"rejected","diagnostics":diagnostics.iter().map(diagnostic).collect::<Vec<_>>()});
            if let Some(a) = assessment {
                v["assessment"] = assessment::render(a, extensions)
            }
            v
        }
    })
}
fn history_policy(args: &[Value]) -> Read<DocumentHistoryPolicy> {
    match args {
        [] => Ok(DocumentHistoryPolicy::default()),
        [p] => read_argument(p),
        _ => Err(Problem::Invalid("expected optional history policy".into())),
    }
}
pub fn import(args: &[Value]) -> Read<Outcome> {
    let [cp, command, ctx, rest @ ..] = args else {
        return Err(Problem::Invalid(
            "expected checkpoint, command and authoring context".into(),
        ));
    };
    let cp: DocumentCheckpoint<Value> = read_argument(cp)?;
    with_context(ctx, |ctx| {
        Ok(prepared(
            prepare_authoring_import(&cp, &read_argument(command)?, ctx, history_policy(rest)?),
            &cp.snapshot.extensions,
        ))
    })
}
pub fn command(args: &[Value]) -> Read<Outcome> {
    let [session, c, ctx, rest @ ..] = args else {
        return Err(Problem::Invalid(
            "expected session, authoring command and context".into(),
        ));
    };
    let session: AuthoringSession<Value> = read_argument(session)?;
    with_context(ctx, |ctx| {
        Ok(prepared(
            prepare_authoring_command(&session, &read_argument(c)?, ctx, history_policy(rest)?),
            &session.checkpoint.document.snapshot.extensions,
        ))
    })
}
pub fn assess(args: &[Value]) -> Read<Outcome> {
    let [cp, ctx] = args else {
        return Err(Problem::Invalid(
            "expected authoring checkpoint and context".into(),
        ));
    };
    let cp: AuthoringCheckpoint<Value> = read_argument(cp)?;
    with_context(ctx, |ctx| {
        Ok(Outcome::Returned(render(
            assess_authoring_checkpoint(&cp, ctx),
            &cp.document.snapshot.extensions,
        )))
    })
}
fn arguments(args: &[Value]) -> Read<(&Value, &Value, Option<&Value>)> {
    match args {
        [v, ctx, rest @ ..] if rest.len() <= 1 => Ok((v, ctx, rest.first())),
        _ => Err(Problem::Invalid(
            "expected authoring input, context and optional limits".into(),
        )),
    }
}
pub fn encode(args: &[Value]) -> Read<Outcome> {
    let (cp, ctx, limits) = arguments(args)?;
    let data = DocumentJson::read(cp)?;
    with_context(ctx, |ctx| {
        Ok(Outcome::Returned(
            match codec::limits(limits)
                .and_then(|limits| encode_authoring_document_data(&data, ctx, limits))
            {
                Err(e) => codec::failed("not-encoded", e),
                Ok(encoded) => {
                    let extensions = Vec::read(&cp["document"]["snapshot"]["extensions"])?;
                    json!({
                        "status": "encoded", "bytes": codec::hex(&encoded.bytes),
                        "assessment": render(encoded.assessment, &extensions),
                    })
                }
            },
        ))
    })
}
pub fn decode(args: &[Value]) -> Read<Outcome> {
    let (source, ctx, limits) = arguments(args)?;
    let bytes = crate::fixture::raw_bytes(source)?;
    with_context(ctx, |ctx| {
        let mut v = match codec::limits(limits)
            .and_then(|l| decode_authoring_document(&bytes, ctx, l).result)
        {
            Err(e) => codec::failed("not-decoded", e),
            Ok(d) => {
                let cp = d.session.checkpoint;
                let document = codec::checkpoint(cp.document);
                let assessment = render(d.assessment, &document.snapshot.extensions);
                let session = AuthoringSession {
                    checkpoint: AuthoringCheckpoint {
                        document,
                        binding: cp.binding,
                        import_command_id: cp.import_command_id,
                    },
                    history: d.session.history,
                };
                json!({"status":"decoded","session":session.write(),"assessment":assessment})
            }
        };
        v["source"] = json!(codec::hex(&bytes));
        Ok(Outcome::Returned(v))
    })
}
