//! The authoring envelope carries its historical binding. Only the caller's
//! selected policy authorizes a fresh edit after reopening it.
use super::*;

#[derive(Debug, PartialEq)]
pub struct DecodedAuthoringDocument {
    pub session: AuthoringSession<DocumentJson>,
    pub assessment: AuthoringAssessment,
}
#[derive(Debug, PartialEq)]
pub struct AuthoringDecodeResult<'a> {
    pub source: &'a [u8],
    pub result: Result<DecodedAuthoringDocument, CodecFailure>,
}
#[derive(Debug, PartialEq)]
pub struct EncodedAuthoringDocument {
    pub bytes: Vec<u8>,
    pub assessment: AuthoringAssessment,
}

fn exact(value: &DocumentJson, fields: &[&str], path: &[PathSegment]) -> Result<(), CodecFailure> {
    let DocumentJson::Object(entries) = value else {
        return Err(corrupt("codec.shape", path, "Expected an object."));
    };
    if entries.len() != fields.len() || fields.iter().any(|k| value.get(k).is_none()) {
        return Err(corrupt(
            "authoring.shape",
            path,
            "Unknown or missing authoring envelope field.",
        ));
    }
    Ok(())
}
fn unsupported_authoring(code: &'static str, path: &[PathSegment], message: &str) -> CodecFailure {
    CodecFailure {
        reason: CodecFailureReason::UnsupportedFormat,
        ..corrupt(code, path, message)
    }
}
fn inspect_authoring(
    root: &DocumentJson,
    ctx: &AuthoringContext,
    limits: DocumentCodecLimits,
) -> Result<DecodedAuthoringDocument, CodecFailure> {
    if !matches!(root, DocumentJson::Object(_)) {
        return Err(corrupt("codec.shape", &[], "Expected an object."));
    }
    if !matches!(root.get("format"),Some(DocumentJson::String(s)) if s==AUTHORING_ENVELOPE_FORMAT)
        || root.get("envelopeVersion")
            != Some(&DocumentJson::Number(f64::from(AUTHORING_ENVELOPE_VERSION)))
    {
        return Err(unsupported_authoring(
            "authoring.format",
            &[],
            "Unknown authoring format/version; preserve original bytes.",
        ));
    }
    exact(root, &["format", "envelopeVersion", "checkpoint"], &[])?;
    let cp = root.get("checkpoint").unwrap();
    let path = ["checkpoint".into()];
    exact(cp, &["document", "binding", "importCommandId"], &path)?;
    let binding = cp.get("binding").unwrap();
    exact(
        binding,
        &["policy", "definitionKey"],
        &["checkpoint".into(), "binding".into()],
    )?;
    let policy_path = vec!["checkpoint".into(), "binding".into(), "policy".into()];
    let policy = AuthoringPolicy::read(Cursor {
        value: binding.get("policy").unwrap(),
        path: policy_path.clone(),
        model_id: Some(""),
    })
    .ok()
    .filter(|p| canonical_policy(p).is_some())
    .ok_or_else(|| {
        unsupported_authoring(
            "authoring.policy",
            &policy_path,
            "Unsupported policy definition; preserve original bytes.",
        )
    })?;
    let (Some(DocumentJson::String(key)), Some(DocumentJson::String(origin))) =
        (binding.get("definitionKey"), cp.get("importCommandId"))
    else {
        return Err(invalid_identity(&path));
    };
    if key.is_empty() || crate::checks::blank(origin) {
        return Err(invalid_identity(&path));
    }
    let legacy = inspect::checkpoint(
        cp.get("document").unwrap(),
        ctx.document.assessment,
        ctx.document.external_evidence,
        limits,
    )?;
    let checkpoint = AuthoringCheckpoint {
        document: legacy.checkpoint,
        binding: AuthoringBinding {
            policy,
            definition_key: key.clone(),
        },
        import_command_id: origin.clone(),
    };
    if import_index(&checkpoint).is_none() {
        return Err(corrupt(
            "authoring.import",
            &["checkpoint".into(), "importCommandId".into()],
            "Missing or invalid guarded import receipt.",
        ));
    }
    let assessment = classify_checkpoint(&checkpoint, ctx, legacy.assessment);
    Ok(DecodedAuthoringDocument {
        session: AuthoringSession {
            checkpoint,
            history: DocumentHistory::default(),
        },
        assessment,
    })
}
fn invalid_identity(path: &[PathSegment]) -> CodecFailure {
    corrupt(
        "authoring.shape",
        path,
        "Supply binding equality evidence and the explicit import identity.",
    )
}
/// Return the original source for recovery, including unknown formats and policies.
pub fn decode_authoring_document<'a>(
    source: &'a [u8],
    ctx: &AuthoringContext,
    limits: DocumentCodecLimits,
) -> AuthoringDecodeResult<'a> {
    let result = (|| {
        let limits = limits.validate()?;
        if source.len() > limits.max_bytes {
            return Err(limit(&[], "Authoring document exceeds the byte limit."));
        }
        inspect_authoring(&Parser::parse(source, limits)?, ctx, limits)
    })();
    AuthoringDecodeResult { source, result }
}
pub fn encode_authoring_document(
    checkpoint: &AuthoringCheckpoint<DocumentJson>,
    ctx: &AuthoringContext,
    limits: DocumentCodecLimits,
) -> Result<EncodedAuthoringDocument, CodecFailure> {
    encode(checkpoint, ctx, limits)
}
pub fn encode_authoring_document_data(
    checkpoint: &DocumentJson,
    ctx: &AuthoringContext,
    limits: DocumentCodecLimits,
) -> Result<EncodedAuthoringDocument, CodecFailure> {
    encode(checkpoint, ctx, limits)
}
fn encode(
    cp: &dyn Wire,
    ctx: &AuthoringContext,
    limits: DocumentCodecLimits,
) -> Result<EncodedAuthoringDocument, CodecFailure> {
    let limits = limits.validate()?;
    let root = json::object([
        ("format", json::Node::Text(AUTHORING_ENVELOPE_FORMAT)),
        (
            "envelopeVersion",
            json::Node::Number(f64::from(AUTHORING_ENVELOPE_VERSION)),
        ),
        ("checkpoint", json::Node::Child(cp)),
    ]);
    let bytes = write_json(root, limits)?;
    let checked = decode_authoring_document(&bytes, ctx, limits).result?;
    Ok(EncodedAuthoringDocument {
        bytes,
        assessment: checked.assessment,
    })
}
