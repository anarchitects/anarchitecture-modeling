// External binary. All modeling calls use the two crate roots.
use modeling_core::*;
use modeling_metamodel::*;
use std::{env, fs, hint::black_box};

fn corpus_pack() -> PackDefinition {
    PackDefinition {
        pin: PackReference {
            id: "corpus".into(),
            version: "1".into(),
            contract_version: "1.2".into(),
        },
        display_name: "Consumer proof".into(),
        implementation: Implementation::Scaffold,
        dimensions: vec![Dimension::Method],
        types: vec![TypeDefinition {
            id: "sample:item".into(),
            shape: TypeShape::Element,
            properties: vec![],
            constraints: vec![],
        }],
        requires: vec![],
        conflicts: vec![],
        constraints: vec![],
        extensions: vec![],
        additive_profile: None,
    }
}

fn checkpoint(ctx: &AssessmentContext, count: usize) -> DocumentCheckpoint<DocumentJson> {
    let source = fs::read("empty.json").unwrap();
    let mut cp = decode_document(&source, ctx, None, DOCUMENT_CODEC_LIMITS)
        .result
        .unwrap()
        .checkpoint;
    let m = &mut cp.snapshot.model;
    for i in 0..count {
        m.elements.push(ModelElement {
            id: ElementId::new(format!("item-{i}")).unwrap(),
            name: "Before".into(),
            type_id: "sample:item".into(),
            container: Container::Model(m.id.clone()),
            properties: ModelProperties::default(),
        });
    }
    cp
}

fn prepare(
    ctx: &AssessmentContext,
    session: &DocumentSession<DocumentJson>,
    command: &DocumentCommand,
) -> PrepareSessionResult<DocumentJson> {
    prepare_session_command(
        session,
        command,
        ctx,
        &[],
        None,
        DocumentHistoryPolicy::default(),
    )
}

fn verify(ctx: &AssessmentContext) {
    let cp = checkpoint(ctx, 16);
    assert!(validate_model_structure(&cp.snapshot.model).valid);
    assert!(assess_session_checkpoint(&cp, ctx, None).allows_strict_candidate());
    let m = &cp.snapshot.model;
    let rename = |i: usize, expected: &str| DocumentEdit::Rename {
        target: PropertySubject::Element(ElementReference {
            model_id: m.id.clone(),
            id: m.elements[i].id.clone(),
        }),
        expected: expected.into(),
        value: "After".into(),
    };
    let edit = |edits| SessionIntent::Edit {
        edits,
        deletion_reviews: vec![],
    };
    let command = DocumentCommand {
        id: "rename".into(),
        actor: "consumer".into(),
        model_id: m.id.clone(),
        expected_revision: m.revision.clone(),
        next_revision: ModelRevision::new("next").unwrap(),
        source: ChangeSource {
            id: "proof".into(),
            revision: "1".into(),
        },
        intent: edit(vec![rename(0, "Before")]),
    };
    let bad = DocumentCommand {
        intent: edit(vec![rename(0, "Before"), rename(1, "Stale")]),
        ..command.clone()
    };
    let session = open_document_session(cp);
    let before = session.clone();
    let PrepareSessionResult::Rejected { diagnostics, .. } = prepare(ctx, &session, &bad) else {
        panic!("expected rollback")
    };
    assert_eq!(diagnostics[0].code, "command.precondition");
    assert_eq!(diagnostics[0].location.path, vec!["edits".into(), 1.into()]);
    assert_eq!(session, before);
    let PrepareSessionResult::Prepared { candidate, .. } = prepare(ctx, &session, &command) else {
        panic!("expected prepared edit")
    };
    assert_eq!(
        candidate.checkpoint.snapshot.model.elements[0].name,
        "After"
    );
    assert_eq!(candidate.checkpoint.commands.len(), 1);
    let encoded = encode_document(&candidate.checkpoint, ctx, None, DOCUMENT_CODEC_LIMITS).unwrap();
    let decoded = decode_document(&encoded.bytes, ctx, None, DOCUMENT_CODEC_LIMITS)
        .result
        .unwrap();
    assert_eq!(decoded.checkpoint, candidate.checkpoint);
    let reopened = open_document_session(decoded.checkpoint);
    assert_eq!(reopened.history, DocumentHistory::default());
    let PrepareSessionResult::Replayed { receipt } = prepare(ctx, &reopened, &command) else {
        panic!("expected historical receipt")
    };
    assert_eq!(reopened.checkpoint.commands, vec![receipt]);
    for (bytes, reason) in [
        (b"{".as_slice(), CodecFailureReason::Corrupt),
        (
            br#"{"format":"future"}"#.as_slice(),
            CodecFailureReason::UnsupportedFormat,
        ),
    ] {
        let refused = decode_document(bytes, ctx, None, DOCUMENT_CODEC_LIMITS);
        assert_eq!(refused.result.unwrap_err().reason, reason);
        assert!(std::ptr::eq(bytes, refused.source));
    }
    for (file, count) in [
        ("small.json", 16),
        ("large.json", DOCUMENT_CODEC_LIMITS.max_entities),
    ] {
        let bytes = encode_document(&checkpoint(ctx, count), ctx, None, DOCUMENT_CODEC_LIMITS)
            .unwrap()
            .bytes;
        println!("{file}: {count} elements, {} bytes", bytes.len());
        fs::write(file, bytes).unwrap();
    }
}

fn measure(ctx: &AssessmentContext, mode: &str, repeats: usize) {
    let (file, count) = match mode {
        "valid" | "rejected" => ("small.json", 16),
        "at-limit" => ("large.json", DOCUMENT_CODEC_LIMITS.max_entities),
        _ => panic!("unknown workload"),
    };
    let bytes = fs::read(file).unwrap();
    let mut limits = DOCUMENT_CODEC_LIMITS;
    if mode == "rejected" {
        limits.max_entities = count - 1;
    }
    for _ in 0..repeats {
        let result = decode_document(black_box(&bytes), ctx, None, limits);
        if mode == "rejected" {
            let error = result.result.unwrap_err();
            assert_eq!(error.reason, CodecFailureReason::ResourceLimit);
            assert_eq!(
                error.path,
                vec!["checkpoint".into(), "snapshot".into(), "model".into()]
            );
            assert!(std::ptr::eq(result.source, bytes.as_slice()));
        } else {
            let document = result.result.unwrap();
            assert_eq!(document.classification, AssessmentStatus::Valid);
            assert_eq!(document.checkpoint.snapshot.model.elements.len(), count);
        }
    }
}

fn main() {
    let pack = corpus_pack();
    let theme = HostTheme {
        id: "plain".into(),
        tokens: Default::default(),
    };
    let ctx = AssessmentContext {
        packs: std::slice::from_ref(&pack),
        validation_rules: &[],
        notations: &[],
        theme: &theme,
    };
    let args: Vec<_> = env::args().skip(1).collect();
    match args.as_slice() {
        [] => verify(&ctx),
        [mode, repeats] => measure(&ctx, mode, repeats.parse().unwrap()),
        _ => panic!("expected workload and iterations"),
    }
}
