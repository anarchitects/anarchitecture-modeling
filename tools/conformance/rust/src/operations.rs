use crate::fixture::{ExpectedError, Problem};
use modeling_core::{ElementId, IdentityError, ModelRevision};
use serde_json::Value;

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
    (
        "encodeAuthoringDocument",
        crate::metamodel::authoring::encode,
    ),
    (
        "decodeAuthoringDocument",
        crate::metamodel::authoring::decode,
    ),
    ("openDocumentSession", crate::metamodel::sessions::open),
    ("prepareSessionCommand", crate::metamodel::sessions::prepare),
    ("pruneDocumentHistory", crate::metamodel::sessions::prune),
    (
        "inspectDocumentReversal",
        crate::metamodel::sessions::reversal,
    ),
    (
        "compareDocumentSnapshots",
        crate::metamodel::comparison::compare,
    ),
    ("decodeDocument", crate::metamodel::codec::decode),
    ("encodeDocument", crate::metamodel::codec::encode),
    ("assessDocument", crate::metamodel::assess),
    ("composeModelingProfile", crate::metamodel::compose),
    ("resolveTypeDefinition", crate::metamodel::resolve),
    ("inspectExtensionSupport", crate::metamodel::extension),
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
