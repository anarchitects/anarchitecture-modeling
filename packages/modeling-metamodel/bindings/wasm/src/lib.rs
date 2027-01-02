//! Browser ABI for modeling-metamodel, including its internal core dependency.
use modeling_metamodel as model;
use serde_json::{Value, json};
use wasm_bindgen::prelude::*;

include!("../../../../../bindings/wasm/transport.rs");
#[path = "../../../../../bindings/portable/equality.rs"]
mod equality;
use equality::same;
#[path = "../../../../../bindings/portable/metamodel/contracts.rs"]
mod contract_values;
#[path = "../../../../../bindings/portable/metamodel/helpers.rs"]
mod helpers;
#[path = "../../../../../bindings/portable/metamodel/mod.rs"]
mod metamodel;
use metamodel::wire::Wire;

enum Outcome {
    Returned(Value),
}
const REQUIRE_LOSSLESS_PROJECTION: bool = false;

#[wasm_bindgen]
pub fn contracts() -> String {
    contract_values::contracts().to_string()
}

type Key = Vec<u32>;
type ProfileKey = (u32, u32);
type RegistryEntry = (Key, Vec<Key>);

projection!(matchDescriptor, (packs: Vec<ProfileKey>, profile: ProfileKey), {
    match model::resolve_modeling_pack(&packs, &profile) {
        Ok(index) => json!({"count": 1, "index": index}),
        Err(count) => json!({"count": count}),
    }
});
projection!(
    extensionRegistered,
    (owner: Key, extension: Key, packs: Vec<RegistryEntry>),
    model::extension_registered(&owner, &extension, packs.iter().map(|(pin, items)| (pin, items.as_slice())))
);
projection!(
    composeModelingProfile,
    (profile: Value, packs: Value, recursive: Vec<String>),
    helpers::compose(profile, packs, recursive)?
);

macro_rules! operation {
    ($name:ident, $adapter:path) => {
        projection!($name, (args: Vec<Value>), {
            let Outcome::Returned(value) = $adapter(&args)?;
            value
        });
    };
}

operation!(resolveTypeDefinition, metamodel::resolve);
operation!(assessDocument, metamodel::assess);
operation!(inspectDocumentReversal, metamodel::sessions::reversal);
operation!(prepareSessionCommand, metamodel::sessions::prepare);
operation!(compareDocumentSnapshots, metamodel::comparison::compare);
operation!(prepareAuthoringImport, metamodel::authoring::import);
operation!(prepareAuthoringCommand, metamodel::authoring::command);
operation!(assessAuthoringCheckpoint, metamodel::authoring::assess);

#[wasm_bindgen(js_name = emptyHistory)]
pub fn empty_history() -> String {
    model::DocumentHistory::default().write().to_string()
}

#[wasm_bindgen(js_name = prunedUndoLength)]
pub fn pruned_undo_length(length: u32, keep: f64) -> usize {
    model::DocumentHistory::retained_undo_length(length as usize, keep as usize)
}

#[wasm_bindgen(js_name = generatedMemberIdentity)]
pub fn generated_member_identity(
    model: &[u16],
    subject: &[u16],
    pack: &[u16],
    rule: &[u16],
    output: &[u16],
) -> String {
    model::generated_member_identity_utf16([model, subject, pack, rule, output])
        .as_str()
        .into()
}
projection!(
    historyDiagnostics,
    (session: Value),
    helpers::history_diagnostics(session)?
);
projection!(
    externalReferenceProperty,
    (id: String, required: bool),
    helpers::external_reference_property(id, required)
);
projection!(
    validateModel,
    (v: Value),
    helpers::validate_model(v)?
);
projection!(notationRegistry, (v: Value), helpers::notation_registry(v)?);
projection!(
    occurrenceNotation,
    (v: Value, resolve: bool),
    helpers::occurrence_notation(v, resolve)?
);
projection!(
    proposeDefaultPlan,
    (v: Value),
    helpers::propose_default_plan(v)?
);
projection!(
    applyChangePlan,
    (state: Value, plan: Value, context: Value),
    helpers::apply_change_plan(state, plan, context)?
);
projection!(
    inspectDocumentDeletion,
    (s: Value, e: Value),
    helpers::inspect_document_deletion(s, e)?
);
projection!(
    reviewDeletion,
    (s: Value, e: Value, r: Value),
    helpers::review_deletion(s, e, r)?
);
projection!(
    prepareDocumentEdits,
    (cp: Value, cmd: Value, ctx: Value, view: bool),
    helpers::prepare_document_edits(cp, cmd, ctx, view)?
);

// The generated glue copies the returned Vec into a new JS Uint8Array.
#[wasm_bindgen]
pub struct Encoding {
    metadata: String,
    bytes: Option<Vec<u8>>,
}
#[wasm_bindgen]
impl Encoding {
    pub fn metadata(&self) -> String {
        self.metadata.clone()
    }
    pub fn take_bytes(&mut self) -> Option<Vec<u8>> {
        self.bytes.take()
    }
}
macro_rules! codec {
    ($encode:ident, $decode:ident, $adapter:ident) => {
        #[wasm_bindgen]
        #[allow(non_snake_case)]
        pub fn $encode(input: &str) -> Result<Encoding, JsError> {
            let args: Vec<Value> = serde_json::from_str(input)?;
            let (result, bytes) = metamodel::$adapter::encode(&args)?;
            Ok(Encoding {
                metadata: result.to_string(),
                bytes,
            })
        }
        #[wasm_bindgen]
        #[allow(non_snake_case)]
        pub fn $decode(input: &str, source: &[u8]) -> Result<String, JsError> {
            let (ctx, limits): (Value, Value) = serde_json::from_str(input)?;
            Ok(metamodel::$adapter::decode(source, &ctx, Some(&limits))?.to_string())
        }
    };
}
codec!(encodeDocument, decodeDocument, codec);
codec!(encodeAuthoringDocument, decodeAuthoringDocument, authoring);
