//! Node-API projections of the modeling-metamodel contracts.
use modeling_metamodel as model;
use napi::bindgen_prelude::Utf16String;
use napi_derive::napi;

#[path = "../../../../../bindings/portable/metamodel/contracts.rs"]
mod contract_values;

#[napi]
pub fn contracts() -> Value {
    contract_values::contracts()
}

#[napi(object)]
pub struct ProfileKey {
    pub id: Utf16String,
    pub version: Utf16String,
}

#[napi(object)]
pub struct PackPin {
    pub id: Utf16String,
    pub version: Utf16String,
    pub contract_version: Utf16String,
}

/// Projection through this type reads only the three public fields.
#[napi]
pub fn pack_reference(pack: PackPin) -> PackPin {
    pack
}

#[napi(object)]
pub struct DescriptorMatch {
    pub count: u32,
    pub index: Option<u32>,
}

#[napi]
pub fn match_descriptor(packs: Vec<ProfileKey>, profile: ProfileKey) -> DescriptorMatch {
    let key = |p: ProfileKey| (p.id.to_vec(), p.version.to_vec());
    let keys: Vec<_> = packs.into_iter().map(key).collect();
    match model::resolve_modeling_pack(&keys, &key(profile)) {
        Ok(index) => DescriptorMatch {
            count: 1,
            index: Some(index as u32),
        },
        Err(count) => DescriptorMatch {
            count: count as u32,
            index: None,
        },
    }
}

#[path = "../../../../../bindings/portable/equality.rs"]
mod equality;
#[path = "../../../../../bindings/portable/metamodel/mod.rs"]
mod metamodel;
use equality::same;
use napi::{
    Error, Result,
    bindgen_prelude::{Uint8Array, Uint8ArraySlice},
};
use serde_json::Value;

#[derive(Debug)]
enum Problem {
    Invalid(String),
}
impl From<Problem> for Error {
    fn from(Problem::Invalid(message): Problem) -> Self {
        Error::from_reason(message)
    }
}
enum Outcome {
    Returned(Value),
}

// napi-rs normally assigns object properties. For a record containing an own
// __proto__ key, use JSON.parse on the JS side to define it as an own data field.
fn data_output(value: Value) -> Value {
    fn has_proto(value: &Value) -> bool {
        match value {
            Value::Object(map) => map.contains_key("__proto__") || map.values().any(has_proto),
            Value::Array(items) => items.iter().any(has_proto),
            _ => false,
        }
    }
    if has_proto(&value) {
        Value::String(value.to_string())
    } else {
        value
    }
}

macro_rules! operation {
    ($name:ident, $adapter:path) => {
        #[napi]
        pub fn $name(args: Vec<Value>) -> Result<Value> {
            match $adapter(&args)? {
                Outcome::Returned(value) => Ok(data_output(value)),
            }
        }
    };
}

#[napi]
pub fn compose_modeling_profile(
    profile: Value,
    packs: Value,
    recursive: Vec<String>,
) -> Result<Value> {
    Ok(data_output(helpers::shared::compose(
        profile, packs, recursive,
    )?))
}
operation!(resolve_type_definition, metamodel::resolve);

operation!(assess_document, metamodel::assess);
#[napi]
pub fn empty_history() -> Value {
    use metamodel::wire::Wire;
    model::DocumentHistory::default().write()
}

#[napi]
pub fn pruned_undo_length(length: u32, keep: f64) -> u32 {
    // The host validates keep as a nonnegative safe integer before this call.
    model::DocumentHistory::retained_undo_length(length as usize, keep as usize) as u32
}

operation!(inspect_document_reversal, metamodel::sessions::reversal);
operation!(prepare_session_command, metamodel::sessions::prepare);
operation!(compare_document_snapshots, metamodel::comparison::compare);
operation!(prepare_authoring_import, metamodel::authoring::import);
operation!(prepare_authoring_command, metamodel::authoring::command);
operation!(assess_authoring_checkpoint, metamodel::authoring::assess);

#[napi(object)]
pub struct Encoding {
    pub result: Value,
    pub bytes: Option<Uint8Array>,
}
macro_rules! codec {
    ($encode:ident, $decode:ident, $adapter:ident) => {
        #[napi]
        pub fn $encode(args: Vec<Value>) -> Result<Encoding> {
            let (result, bytes) = metamodel::$adapter::encode(&args)?;
            Ok(Encoding {
                result,
                bytes: bytes.map(Uint8Array::from),
            })
        }

        #[napi]
        pub fn $decode(
            context: Value,
            limits: Option<Value>,
            source: Uint8ArraySlice<'_>,
        ) -> Result<Value> {
            // Conversion of potentially effectful JS objects precedes borrowing the view.
            Ok(metamodel::$adapter::decode(
                &source,
                &context,
                limits.as_ref(),
            )?)
        }
    };
}
codec!(encode_document, decode_document, codec);
codec!(
    encode_authoring_document,
    decode_authoring_document,
    authoring
);

mod helpers;

#[napi(object)]
pub struct ExtensionRegistration {
    pub pin: Vec<Utf16String>,
    pub extensions: Vec<Vec<Utf16String>>,
}
#[napi]
pub fn extension_registered(
    pin: Vec<Utf16String>,
    extension: Vec<Utf16String>,
    packs: Vec<ExtensionRegistration>,
) -> bool {
    let key = |parts: Vec<Utf16String>| parts.into_iter().map(|s| s.to_vec()).collect::<Vec<_>>();
    let registry: Vec<_> = packs
        .into_iter()
        .map(|p| {
            (
                key(p.pin),
                p.extensions.into_iter().map(key).collect::<Vec<_>>(),
            )
        })
        .collect();
    model::extension_registered(
        &key(pin),
        &key(extension),
        registry.iter().map(|(p, ext)| (p, ext.as_slice())),
    )
}

const REQUIRE_LOSSLESS_PROJECTION: bool = false;
