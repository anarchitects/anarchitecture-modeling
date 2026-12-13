use super::*;

fn draft() -> (Harness, AuthoringPolicy) {
    let mut h = Harness::new();
    h.f.pack.types[0].properties[0].required = true;
    let policy = AuthoringPolicy {
        id: "catalog:draft".into(),
        version: "1".into(),
        contract_version: "1".into(),
        profile: h.f.profile.identity.clone(),
        allow_missing: vec![MissingPropertySelector {
            target_type: h.f.rule.subject_type.clone(),
            property: "catalog:state".into(),
        }],
    };
    (h, policy)
}

fn context<'a>(
    assessment: &'a AssessmentContext<'a>,
    rules: &'a [DefaultRule],
    policy: Option<&'a AuthoringPolicy>,
) -> AuthoringContext<'a> {
    AuthoringContext {
        document: SessionContext {
            assessment,
            default_rules: rules,
            external_evidence: None,
        },
        policy,
    }
}

#[test]
fn explicit_import_and_edits_preserve_semantic_diagnostics_and_rollback() {
    let (h, policy) = draft();
    let strict = h.open();
    let import = command(&strict, "import", edit(vec![]));
    h.rejects(&strict, &import, "command.not-editable");
    let defs = h.ctx();
    let ctx = context(&defs, from_ref(&h.f.rule), Some(&policy));
    let original = strict.checkpoint.clone();
    let PrepareAuthoringResult::Prepared {
        candidate,
        assessment,
        ..
    } = prepare_authoring_import(&strict.checkpoint, &import, &ctx, h.policy)
    else {
        panic!("expected import")
    };
    assert_eq!(strict.checkpoint, original);
    assert_eq!(assessment.admission, AuthoringAdmission::Incomplete);
    assert_eq!(assessment.assessment.status, AssessmentStatus::Invalid);
    assert_eq!(assessment.deficiencies.len(), 1);
    assert_eq!(
        assessment.deficiencies[0].entity,
        ModelEntityReference::Element(h.f.subject.clone())
    );
    assert_eq!(assessment.deficiencies[0].property, "catalog:state");
    let path = vec![
        "model".into(),
        "elements".into(),
        0.into(),
        "properties".into(),
        "catalog:state".into(),
    ];
    assert_eq!(
        assessment.assessment.semantic_diagnostics[0].location.path,
        path
    );
    assert_eq!(candidate.history, DocumentHistory::default());
    let original = candidate.clone();
    let request = |v| {
        let intent = edit(vec![
            DocumentEdit::Rename {
                target: PropertySubject::Element(h.f.subject.clone()),
                expected: strict.checkpoint.snapshot.model.elements[0].name.clone(),
                value: "Updated".into(),
            },
            DocumentEdit::SetProperty(PropertyEdit {
                target: ModelEntityReference::Element(h.f.subject.clone()),
                property: "catalog:state".into(),
                expected: PropertyState::Absent,
                value: PropertyState::Present(v),
            }),
        ]);
        AuthoringCommand {
            command: DocumentCommand {
                expected_revision: import.next_revision.clone(),
                ..command(&strict, "repair", intent)
            },
            binding: candidate.checkpoint.binding.clone(),
        }
    };
    let bad = request(ModelValue::Scalar(Scalar::Boolean(false)));
    let PrepareAuthoringResult::Rejected {
        diagnostics,
        assessment: Some(a),
    } = prepare_authoring_command(&candidate, &bad, &ctx, h.policy)
    else {
        panic!("expected atomic rejection")
    };
    assert_eq!(diagnostics[0].code, "command.invalid-candidate");
    assert_eq!(a.semantic_diagnostics[0].location.path[..path.len()], path);
    assert_eq!(candidate, original);
    let good = request(text("ready"));
    let PrepareAuthoringResult::Prepared {
        candidate: fixed,
        assessment,
        ..
    } = prepare_authoring_command(&candidate, &good, &ctx, h.policy)
    else {
        panic!("expected repair")
    };
    assert_eq!(assessment.admission, AuthoringAdmission::Complete);
    assert_eq!(assessment.assessment.status, AssessmentStatus::Valid);
    assert_eq!(fixed.history.undo, vec!["repair"]);
    assert_eq!(candidate, original);
}

#[test]
fn exact_binding_controls_new_writes_after_reopen_but_receipts_remain_replayable() {
    let (h, policy) = draft();
    let strict = h.open();
    let import = command(&strict, "import", edit(vec![]));
    let defs = h.ctx();
    let ctx = context(&defs, from_ref(&h.f.rule), Some(&policy));
    let PrepareAuthoringResult::Prepared {
        candidate,
        command: original,
        ..
    } = prepare_authoring_import(&strict.checkpoint, &import, &ctx, h.policy)
    else {
        panic!("expected import")
    };
    let fresh = AuthoringCommand {
        command: DocumentCommand {
            id: "later".into(),
            expected_revision: import.next_revision.clone(),
            next_revision: ModelRevision::new("later").unwrap(),
            ..import.clone()
        },
        binding: original.binding.clone(),
    };
    let PrepareAuthoringResult::Prepared {
        candidate: edited, ..
    } = prepare_authoring_command(&candidate, &fresh, &ctx, h.policy)
    else {
        panic!("expected edit")
    };
    assert_eq!(edited.history.undo, vec!["later"]);
    let limits = DocumentCodecLimits::default();
    let bytes = encode_authoring_document(&edited.checkpoint, &ctx, limits)
        .unwrap()
        .bytes;
    let strict_reader = decode_document(&bytes, &defs, None, limits);
    assert_eq!(
        strict_reader.result.unwrap_err().reason,
        CodecFailureReason::UnsupportedFormat
    );
    assert!(std::ptr::eq(strict_reader.source, bytes.as_slice()));
    let absent = context(&defs, from_ref(&h.f.rule), None);
    let reopened = decode_authoring_document(&bytes, &absent, limits)
        .result
        .unwrap();
    assert_eq!(reopened.session.history, DocumentHistory::default());
    assert_eq!(reopened.session.checkpoint, edited.checkpoint);
    assert_eq!(reopened.assessment.admission, AuthoringAdmission::Blocked);
    assert_eq!(
        reopened.assessment.diagnostics[0].location.path,
        vec!["admission".into()]
    );
    let before = reopened.session.clone();
    let retry = prepare_authoring_command(&reopened.session, &original, &absent, h.policy);
    assert_eq!(
        retry,
        PrepareAuthoringResult::Replayed {
            receipt: edited.checkpoint.document.commands[0].clone(),
            binding: original.binding
        }
    );
    let next = AuthoringCommand {
        command: DocumentCommand {
            id: "third".into(),
            expected_revision: fresh.command.next_revision.clone(),
            next_revision: ModelRevision::new("third").unwrap(),
            ..fresh.command
        },
        binding: fresh.binding,
    };
    let mut drift = h.f.pack.clone();
    drift.display_name.push('!');
    let drifted_defs = AssessmentContext {
        packs: from_ref(&drift),
        ..defs
    };
    let drifted = context(&drifted_defs, from_ref(&h.f.rule), Some(&policy));
    for ctx in [&absent, &drifted] {
        let PrepareAuthoringResult::Rejected { diagnostics, .. } =
            prepare_authoring_command(&reopened.session, &next, ctx, h.policy)
        else {
            panic!("fresh edit requires exact binding")
        };
        assert_eq!(diagnostics[0].code, "command.not-editable");
    }
    assert_eq!(before, reopened.session);
    let mut unknown = String::from_utf8(bytes).unwrap();
    unknown = unknown.replacen("\"policy\":{", "\"policy\":{\"extra\":true,", 1);
    let recovery = decode_authoring_document(unknown.as_bytes(), &ctx, limits);
    let error = recovery.result.unwrap_err();
    assert_eq!(error.code, "authoring.policy");
    assert_eq!(
        error.path,
        vec!["checkpoint".into(), "binding".into(), "policy".into()]
    );
    assert!(std::ptr::eq(recovery.source, unknown.as_bytes()));
}

#[test]
fn unauthorized_absences_and_partial_coverage_cannot_be_deferred() {
    let (h, mut policy) = draft();
    let strict = h.open();
    let import = command(&strict, "import", edit(vec![]));
    let defs = h.ctx();
    policy.allow_missing.clear();
    let ctx = context(&defs, from_ref(&h.f.rule), Some(&policy));
    let PrepareAuthoringResult::Rejected {
        assessment: Some(a),
        ..
    } = prepare_authoring_import(&strict.checkpoint, &import, &ctx, h.policy)
    else {
        panic!("unlisted absence")
    };
    assert_eq!(
        a.semantic_diagnostics[0].code,
        "validation.required-property"
    );

    policy.allow_missing.push(MissingPropertySelector {
        target_type: h.f.rule.subject_type.clone(),
        property: "catalog:state".into(),
    });
    let ctx = context(&defs, from_ref(&h.f.rule), Some(&policy));
    let mut opaque = strict.checkpoint;
    opaque.snapshot.extensions.push(ExtensionEnvelope {
        pack: h.f.pack.pin.clone(),
        extension: ModelProfile {
            id: "foreign:extension".into(),
            version: "1".into(),
        },
        payload: DocumentJson::Null,
    });
    let before = opaque.clone();
    let PrepareAuthoringResult::Rejected {
        assessment: Some(a),
        ..
    } = prepare_authoring_import(&opaque, &import, &ctx, h.policy)
    else {
        panic!("partial coverage")
    };
    assert_ne!(a.semantics, SemanticCoverage::Complete);
    assert_eq!(opaque, before);
}

#[test]
fn import_separates_legacy_plan_and_command_history_from_authoring() {
    let (h, policy) = draft();
    let strict = h.open();
    let plan = h.defaults(&strict);
    let legacy = h.prepared(&strict, &plan);
    let import = command(&legacy, "import", edit(vec![]));
    let defs = h.ctx();
    let ctx = context(&defs, from_ref(&h.f.rule), Some(&policy));
    let PrepareAuthoringResult::Prepared { mut candidate, .. } =
        prepare_authoring_import(&legacy.checkpoint, &import, &ctx, h.policy)
    else {
        panic!("expected import after legacy defaults")
    };
    let alias = DocumentCommand {
        id: "alias".into(),
        ..plan.clone()
    };
    let later = DocumentCommand {
        id: "next".into(),
        expected_revision: import.next_revision.clone(),
        next_revision: ModelRevision::new("next").unwrap(),
        ..import.clone()
    };
    let binding = candidate.checkpoint.binding.clone();
    let reject = |s: &AuthoringSession<DocumentJson>, command, code| {
        let before = s.clone();
        let request = AuthoringCommand {
            command,
            binding: binding.clone(),
        };
        let PrepareAuthoringResult::Rejected { diagnostics, .. } =
            prepare_authoring_command(s, &request, &ctx, h.policy)
        else {
            panic!("expected {code}")
        };
        assert_eq!(diagnostics[0].code, code);
        assert_eq!(diagnostics[0].location.path, vec!["admission".into()]);
        assert_eq!(*s, before);
    };
    reject(&candidate, plan, "authoring.legacy-replay");
    reject(&candidate, alias, "authoring.legacy-replay");
    candidate.history.undo.push(import.id);
    reject(&candidate, later, "authoring.history-boundary");
}
