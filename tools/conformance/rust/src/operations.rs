use crate::fixture::{ExpectedError, Problem};
use modeling_core::{ElementId, IdentityError, ModelRevision};
use serde_json::{Value, json};

pub enum Outcome {
    Returned(Value),
    Threw(ExpectedError),
}

impl Outcome {
    fn identity(result: Result<String, IdentityError>) -> Self {
        match result {
            Ok(value) => Self::Returned(Value::String(value)),
            Err(e) => Self::Threw(ExpectedError {
                name: "Error".into(),
                message: e.to_string(),
            }),
        }
    }
}

type Adapter = fn(&[Value]) -> Result<Outcome, Problem>;

// The same table drives dispatch and --capabilities. Borrowed arguments cannot
// be mutated by a crate adapter.
pub const OPERATIONS: &[(&str, Adapter)] = &[
    (
        "prepareAuthoringImport",
        crate::metamodel::authoring::import,
    ),
    (
        "prepareAuthoringCommand",
        crate::metamodel::authoring::command,
    ),
    (
        "assessAuthoringCheckpoint",
        crate::metamodel::authoring::assess,
    ),
    ("encodeAuthoringDocument", |args| {
        encode(args, crate::metamodel::authoring::encode)
    }),
    ("decodeAuthoringDocument", |args| {
        decode(args, crate::metamodel::authoring::decode)
    }),
    ("openDocumentSession", open),
    ("prepareSessionCommand", crate::metamodel::sessions::prepare),
    ("pruneDocumentHistory", prune),
    (
        "inspectDocumentReversal",
        crate::metamodel::sessions::reversal,
    ),
    (
        "compareDocumentSnapshots",
        crate::metamodel::comparison::compare,
    ),
    ("decodeDocument", |args| {
        decode(args, crate::metamodel::codec::decode)
    }),
    ("encodeDocument", |args| {
        encode(args, crate::metamodel::codec::encode)
    }),
    ("assessDocument", crate::metamodel::assess),
    ("composeModelingProfile", compose),
    ("resolveTypeDefinition", crate::metamodel::resolve),
    ("inspectExtensionSupport", extension),
    ("createElementId", |args| {
        let text = string_arg(args)?;
        Ok(Outcome::identity(
            ElementId::new(text).map(|id| id.as_str().to_owned()),
        ))
    }),
    ("createModelRevision", |args| {
        let text = string_arg(args)?;
        Ok(Outcome::identity(
            ModelRevision::new(text).map(|id| id.as_str().to_owned()),
        ))
    }),
];

fn string_arg(args: &[Value]) -> Result<&str, Problem> {
    match args {
        [Value::String(text)] => Ok(text),
        _ => Err(Problem::Invalid("expected one string argument".into())),
    }
}

pub fn invoke(op: &str, args: &[Value]) -> Result<Outcome, Problem> {
    let (_, adapter) = OPERATIONS
        .iter()
        .find(|(name, _)| *name == op)
        .ok_or_else(|| Problem::Unavailable(format!("unmapped operation {op}")))?;
    adapter(args)
}

type Encoder = fn(&[Value]) -> Result<(Value, Option<Vec<u8>>), Problem>;
fn encode(args: &[Value], operation: Encoder) -> Result<Outcome, Problem> {
    use std::fmt::Write;
    let (mut value, bytes) = operation(args)?;
    if let Some(bytes) = bytes {
        let mut hex = String::with_capacity(bytes.len() * 2);
        for b in bytes {
            write!(hex, "{b:02x}").expect("writing to string");
        }
        value["bytes"] = Value::String(hex);
    }
    Ok(Outcome::Returned(value))
}
type Decoder = fn(&[u8], &Value, Option<&Value>) -> Result<Value, Problem>;
fn decode(args: &[Value], operation: Decoder) -> Result<Outcome, Problem> {
    let [source, context, rest @ ..] = args else {
        return Err(Problem::Invalid("expected bytes and context".into()));
    };
    if rest.len() > 1 {
        return Err(Problem::Invalid("unexpected codec arguments".into()));
    }
    let bytes = crate::fixture::raw_bytes(source)?;
    let mut value = operation(&bytes, context, rest.first())?;
    value["source"] = source.clone();
    Ok(Outcome::Returned(value))
}

use crate::metamodel::{args, extension_result, result, wire::Read};
use modeling_metamodel::{
    ComposedProfile, ExtensionEnvelope, PackDefinition, ProfileDefinition,
    compose_modeling_profile, inspect_extension_support,
};
pub fn compose(input: &[Value]) -> Read<Outcome> {
    let (profile, packs) = args::<ProfileDefinition, Vec<PackDefinition>>(input)?;
    Ok(result(compose_modeling_profile(&profile, &packs)))
}
pub fn extension(input: &[Value]) -> Read<Outcome> {
    let (envelope, composition) = args::<ExtensionEnvelope<Value>, ComposedProfile>(input)?;
    let support = inspect_extension_support(&envelope, &composition);
    Ok(Outcome::Returned(extension_result(&support)))
}
use crate::metamodel::{read_argument, wire::Wire};
use modeling_metamodel::{open_document_session, prune_document_history};
pub fn open(args: &[Value]) -> Read<Outcome> {
    let [cp] = args else {
        return Err(Problem::Invalid("expected checkpoint".into()));
    };
    let session = open_document_session::<Value>(read_argument(cp)?);
    Ok(Outcome::Returned(
        json!({"checkpoint": cp, "history": session.history.write()}),
    ))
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
                return Ok(Outcome::Threw(ExpectedError {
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
