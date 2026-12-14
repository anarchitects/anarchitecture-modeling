use super::*;
use assessment::{Context, render};

impl Wire for DocumentJson {
    fn read(value: &Value) -> Read<Self> {
        Ok(match value {
            Value::Null => Self::Null,
            Value::Bool(b) => Self::Bool(*b),
            Value::Number(v) => Self::Number(
                v.as_f64()
                    .ok_or_else(|| Problem::Invalid("expected a binary64 number".into()))?,
            ),
            Value::String(s) => Self::String(s.clone()),
            Value::Array(a) => Self::Array(a.iter().map(Self::read).collect::<Read<_>>()?),
            Value::Object(o) => Self::Object(
                o.iter()
                    .map(|(k, v)| Ok((k.clone(), Self::read(v)?)))
                    .collect::<Read<_>>()?,
            ),
        })
    }
    fn write(&self) -> Value {
        match self {
            Self::Null => Value::Null,
            Self::Bool(b) => json!(b),
            // The strict codec bounds decoded numbers to the safe binary64 range.
            // Keep integer JSON tokens usable by typed consumers (e.g. formatVersion).
            Self::Number(n) if n.fract() == 0. && n.abs() <= 9_007_199_254_740_991. => {
                json!(*n as i64)
            }
            Self::Number(n) => json!(n),
            Self::String(s) => json!(s),
            Self::Array(a) => a.write(),
            Self::Object(o) => {
                Value::Object(o.iter().map(|(k, v)| (k.clone(), v.write())).collect())
            }
        }
    }
}
pub(super) fn limits(v: Option<&Value>) -> Result<DocumentCodecLimits, CodecFailure> {
    let mut limits = DOCUMENT_CODEC_LIMITS;
    let Some(v) = v else { return Ok(limits) };
    let invalid = |path| CodecFailure {
        reason: CodecFailureReason::ResourceLimit,
        code: "codec.limit",
        path,
        message:
            "Codec limits must be positive safe integers no larger than the documented hard caps."
                .into(),
    };
    for (k, v) in v.as_object().ok_or_else(|| invalid(vec![]))? {
        let slot = match k.as_str() {
            "maxBytes" => &mut limits.max_bytes,
            "maxDepth" => &mut limits.max_depth,
            "maxNodes" => &mut limits.max_nodes,
            "maxCollection" => &mut limits.max_collection,
            "maxStringLength" => &mut limits.max_string_length,
            "maxEntities" => &mut limits.max_entities,
            "maxOccurrences" => &mut limits.max_occurrences,
            "maxReceipts" => &mut limits.max_receipts,
            _ => return Err(invalid(vec![k.as_str().into()])),
        };
        let n = v
            .as_f64()
            .filter(|n| n.fract() == 0. && *n >= 1. && *n <= *slot as f64)
            .ok_or_else(|| invalid(vec![k.as_str().into()]))?;
        *slot = n as usize;
    }
    Ok(limits)
}
pub(super) fn failed(tag: &str, e: CodecFailure) -> Value {
    let reason = match e.reason {
        CodecFailureReason::ResourceLimit => "resource-limit",
        CodecFailureReason::UnsupportedFormat => "unsupported-format",
        CodecFailureReason::Corrupt => "corrupt",
    };
    json!({"status":tag,"reason":reason,"diagnostics":[{"code":e.code,"path":e.path.write(),"message":e.message}]})
}
fn extensions<T: Wire>(items: &[ExtensionEnvelope<T>]) -> Vec<ExtensionEnvelope<Value>> {
    items
        .iter()
        .map(|e| ExtensionEnvelope {
            pack: e.pack.clone(),
            extension: e.extension.clone(),
            payload: e.payload.write(),
        })
        .collect()
}
pub(super) fn checkpoint(cp: DocumentCheckpoint<DocumentJson>) -> DocumentCheckpoint<Value> {
    let s = cp.snapshot;
    DocumentCheckpoint {
        snapshot: DocumentSnapshot {
            model: s.model,
            profile: s.profile,
            views: s.views,
            constraints: s.constraints,
            extensions: extensions(&s.extensions),
            notation_bindings: s.notation_bindings,
        },
        applied: cp.applied,
        commands: cp.commands,
        baselines: cp.baselines,
    }
}
fn status(s: AssessmentStatus) -> &'static str {
    match s {
        AssessmentStatus::Valid => "valid",
        AssessmentStatus::Invalid => "invalid",
        AssessmentStatus::Unsupported => "unsupported",
    }
}
fn arguments(args: &[Value]) -> Read<(&Value, Context, Option<&Value>)> {
    match args {
        [v, ctx, rest @ ..] if rest.len() <= 1 => Ok((v, Context::read(ctx)?, rest.first())),
        _ => Err(Problem::Invalid(
            "expected document input, context and optional codec limits".into(),
        )),
    }
}
pub fn decode(bytes: &[u8], context: &Value, overrides: Option<&Value>) -> Read<Value> {
    let ctx = Context::read(context)?;
    let decoded = limits(overrides).and_then(|bounds| {
        decode_document_data(bytes, &ctx.assessment(), ctx.evidence.as_ref(), bounds)
    });
    let v = match decoded {
        Err(e) => failed("not-decoded", e),
        Ok((d, data)) => {
            let envelopes = extensions(&d.checkpoint.snapshot.extensions);
            json!({"status":"decoded","envelopeVersion":d.envelope_version,"classification":status(d.classification),"assessment":render(d.assessment,&envelopes),"checkpoint":data.write()})
        }
    };
    Ok(v)
}
pub fn encode(args: &[Value]) -> Read<(Value, Option<Vec<u8>>)> {
    let (cp, ctx, overrides) = arguments(args)?;
    let input = DocumentJson::read(cp)?;
    let result = limits(overrides)
        .and_then(|l| encode_document_data(&input, &ctx.assessment(), ctx.evidence.as_ref(), l));
    Ok(match result {
        Err(e) => (failed("not-encoded", e), None),
        Ok(encoded) => {
            let envelopes = Vec::read(&cp["snapshot"]["extensions"])?;
            (
                json!({"status":"encoded","classification":status(encoded.classification),"assessment":render(encoded.assessment,&envelopes)}),
                Some(encoded.bytes),
            )
        }
    })
}
