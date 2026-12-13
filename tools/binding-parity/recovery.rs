// Built as a second binary of the isolated Cargo fixture application.
#[path = "../../../../bindings/portable/equality.rs"]
mod equality;
mod fixture;
#[path = "../../../../bindings/portable/metamodel/mod.rs"]
mod metamodel;
mod operations;

use fixture::{Problem, Scope, same};
use operations::Outcome;
use serde_json::{Value, json};
const REQUIRE_LOSSLESS_PROJECTION: bool = true;

fn invoke(name: &str, args: Value) -> Value {
    match operations::invoke(name, args.as_array().unwrap()).unwrap() {
        Outcome::Returned(value) => value,
        Outcome::Threw(err) => panic!("{name}: {}", err.message),
    }
}

fn main() {
    let dir =
        std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("../../../fixtures/conformance/v1");
    let scope = Scope::from_inputs(fixture::read(&dir, "inputs.json").unwrap()).unwrap();
    let data = |name| {
        scope
            .resolve(&json!({"$ref": format!("/data/{name}")}))
            .unwrap()
    };
    let context = data("context");
    let command = data("command");
    let opened = invoke("openDocumentSession", json!([data("checkpoint")]));
    let prepared = invoke("prepareSessionCommand", json!([opened, command, context]));
    assert_eq!(prepared["status"], "prepared");
    let encoded = invoke(
        "encodeDocument",
        json!([prepared["candidate"]["checkpoint"], context]),
    );
    assert_eq!(encoded["status"], "encoded");
    let strict = &encoded["bytes"];
    let decoded = invoke("decodeDocument", json!([strict, context]));
    assert_eq!(decoded["source"], *strict);
    let reopened = invoke("openDocumentSession", json!([decoded["checkpoint"]]));
    assert_eq!(
        invoke("prepareSessionCommand", json!([reopened, command, context]))["status"],
        "replayed"
    );

    let authoring = data("authoring");
    let draft = invoke(
        "prepareAuthoringImport",
        json!([data("incomplete"), data("importCommand"), authoring]),
    );
    assert_eq!(draft["assessment"]["admission"], "incomplete");
    let packed = invoke(
        "encodeAuthoringDocument",
        json!([draft["candidate"]["checkpoint"], authoring]),
    );
    assert_eq!(packed["status"], "encoded");
    let bytes = &packed["bytes"];
    let restored = invoke("decodeAuthoringDocument", json!([bytes, authoring]));
    assert_eq!(restored["status"], "decoded");
    assert_eq!(restored["source"], *bytes);
    let refused = invoke("decodeDocument", json!([bytes, context]));
    assert_eq!(refused["reason"], "unsupported-format");
    assert_eq!(refused["source"], *bytes);
    println!("{}", json!({"strict":strict,"authoring":bytes}));
}
