// Exercise the public typed encoders using the same admitted checkpoints as the ordered-data proof.
#[path = "../../../../bindings/portable/equality.rs"]
mod equality;
mod fixture;
#[path = "../../../../bindings/portable/metamodel/mod.rs"]
mod metamodel;
mod operations;

use fixture::{Problem, Scope, raw_bytes, same};
use metamodel::wire::Wire;
use modeling_metamodel::*;
use operations::Outcome;
use serde_json::{Value, json};
const REQUIRE_LOSSLESS_PROJECTION: bool = true;

fn hex(bytes: &[u8]) -> String {
    use std::fmt::Write;
    let mut out = String::with_capacity(bytes.len() * 2);
    for b in bytes {
        write!(out, "{b:02x}").unwrap();
    }
    out
}

fn main() {
    let ordered: Value = serde_json::from_reader(std::io::stdin().lock()).unwrap();
    let dir =
        std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("../../../fixtures/conformance/v1");
    let scope = Scope::from_inputs(fixture::read(&dir, "inputs.json").unwrap()).unwrap();
    let data = |name| {
        scope
            .resolve(&json!({"$ref": format!("/data/{name}")}))
            .unwrap()
    };
    let context = metamodel::assessment::Context::read(&data("context")).unwrap();
    let ctx = context.assessment();
    let evidence = context.evidence.as_ref();
    let limits = DOCUMENT_CODEC_LIMITS;

    let source = raw_bytes(&ordered["strict"]).unwrap();
    let decoded = decode_document(&source, &ctx, evidence, limits)
        .result
        .unwrap();
    let strict = encode_document(&decoded.checkpoint, &ctx, evidence, limits)
        .unwrap()
        .bytes;
    let reopened = decode_document(&strict, &ctx, evidence, limits)
        .result
        .unwrap();
    assert_eq!(decoded, reopened);
    assert_eq!(
        encode_document(&reopened.checkpoint, &ctx, evidence, limits)
            .unwrap()
            .bytes,
        strict
    );
    let command = DocumentCommand::read(&data("command")).unwrap();
    assert!(matches!(
        prepare_session_command(
            &open_document_session(reopened.checkpoint),
            &command,
            &ctx,
            &Vec::read(&data("context")["defaultRules"]).unwrap(),
            evidence,
            DocumentHistoryPolicy::default()
        ),
        PrepareSessionResult::Replayed { .. }
    ));

    let source = raw_bytes(&ordered["authoring"]).unwrap();
    let authoring = metamodel::authoring::with_context(&data("authoring"), |ctx| {
        let decoded = decode_authoring_document(&source, ctx, limits)
            .result
            .unwrap();
        let bytes = encode_authoring_document(&decoded.session.checkpoint, ctx, limits)
            .unwrap()
            .bytes;
        let reopened = decode_authoring_document(&bytes, ctx, limits)
            .result
            .unwrap();
        assert_eq!(decoded, reopened);
        assert_eq!(
            encode_authoring_document(&reopened.session.checkpoint, ctx, limits)
                .unwrap()
                .bytes,
            bytes
        );
        let request = AuthoringCommand {
            command: DocumentCommand::read(&data("importCommand"))?,
            binding: reopened.session.checkpoint.binding.clone(),
        };
        assert!(matches!(
            prepare_authoring_command(
                &reopened.session,
                &request,
                ctx,
                DocumentHistoryPolicy::default()
            ),
            PrepareAuthoringResult::Replayed { .. }
        ));
        Ok(bytes)
    })
    .unwrap();
    println!(
        "{}",
        json!({"strict":hex(&strict),"authoring":hex(&authoring)})
    );
}
