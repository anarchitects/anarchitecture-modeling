use super::*;

struct Harness {
    f: Fixture,
    theme: HostTheme,
    policy: DocumentHistoryPolicy,
}
impl Harness {
    fn new() -> Self {
        Self {
            f: catalog(),
            theme: HostTheme {
                id: "test".into(),
                tokens: Default::default(),
            },
            policy: Default::default(),
        }
    }
    fn open(&self) -> DocumentSession<DocumentJson> {
        open_document_session(DocumentCheckpoint {
            snapshot: DocumentSnapshot {
                model: self.f.state.model.clone(),
                profile: self.f.profile.clone(),
                constraints: vec![],
                extensions: vec![],
                views: vec![],
                notation_bindings: vec![],
            },
            applied: vec![],
            baselines: vec![],
            commands: vec![],
        })
    }
    fn ctx(&self) -> AssessmentContext<'_> {
        AssessmentContext {
            packs: from_ref(&self.f.pack),
            validation_rules: &[],
            notations: &[],
            theme: &self.theme,
        }
    }
    fn run(
        &self,
        s: &DocumentSession<DocumentJson>,
        c: &DocumentCommand,
    ) -> PrepareSessionResult<DocumentJson> {
        prepare_session_command(s, c, &self.ctx(), from_ref(&self.f.rule), None, self.policy)
    }
    fn prepared(
        &self,
        s: &DocumentSession<DocumentJson>,
        c: &DocumentCommand,
    ) -> DocumentSession<DocumentJson> {
        let result = self.run(s, c);
        let PrepareSessionResult::Prepared {
            candidate,
            expected_revision,
            command,
            assessment,
        } = result
        else {
            panic!("expected candidate: {result:?}")
        };
        assert_eq!(expected_revision, s.checkpoint.snapshot.model.revision);
        assert_eq!(&command, c);
        assert_eq!(assessment.status, AssessmentStatus::Valid);
        assert_eq!(assessment.lifecycle, LifecycleStatus::Valid);
        *candidate
    }
    fn rejects(&self, s: &DocumentSession<DocumentJson>, c: &DocumentCommand, code: &str) {
        let original = s.clone();
        let PrepareSessionResult::Rejected { diagnostics, .. } = self.run(s, c) else {
            panic!("expected rejection {code}")
        };
        assert_eq!(diagnostics[0].code, code);
        assert_eq!(s, &original);
    }
    fn defaults(&self, s: &DocumentSession<DocumentJson>) -> DocumentCommand {
        let plan = self
            .f
            .propose(&self.f.state, "generated", from_ref(&self.f.rule))
            .plan
            .unwrap();
        DocumentCommand {
            source: plan.source.clone(),
            ..command(s, "generated", SessionIntent::ApplyDefaults(plan))
        }
    }
}
fn command(s: &DocumentSession<DocumentJson>, id: &str, intent: SessionIntent) -> DocumentCommand {
    let model = &s.checkpoint.snapshot.model;
    DocumentCommand {
        id: id.into(),
        actor: "author".into(),
        model_id: model.id.clone(),
        source: ChangeSource {
            id: "review".into(),
            revision: "v1".into(),
        },
        expected_revision: model.revision.clone(),
        next_revision: ModelRevision::new(id).unwrap(),
        intent,
    }
}
fn edit(edits: Vec<DocumentEdit>) -> SessionIntent {
    SessionIntent::Edit {
        edits,
        deletion_reviews: vec![],
    }
}
fn reverse(direction: Reversal, transaction: &str) -> SessionIntent {
    SessionIntent::Reverse {
        direction,
        transaction_id: transaction.into(),
        deletion_reviews: None,
    }
}
fn persist_and_reopen(
    h: &Harness,
    session: &DocumentSession<DocumentJson>,
) -> DocumentSession<DocumentJson> {
    let limits = DOCUMENT_CODEC_LIMITS;
    let ctx = h.ctx();
    let encoded = encode_document(&session.checkpoint, &ctx, None, limits).unwrap();
    let read = decode_document(&encoded.bytes, &ctx, None, limits);
    assert!(std::ptr::eq(read.source, encoded.bytes.as_slice()));
    let decoded = read.result.unwrap();
    assert_eq!(decoded.checkpoint, session.checkpoint);
    assert_eq!(decoded.classification, AssessmentStatus::Valid);
    assert_eq!(decoded.assessment, encoded.assessment);
    assert_eq!(
        encode_document(&decoded.checkpoint, &ctx, None, limits).unwrap(),
        encoded
    );
    open_document_session(decoded.checkpoint)
}

#[test]
fn generated_receipt_replays_after_undo_and_reopen_without_resurrection() {
    let h = Harness::new();
    let initial = h.open();
    let c = h.defaults(&initial);
    let first = h.prepared(&initial, &c);
    assert_eq!(h.prepared(&initial, &c), first);
    let baseline = &first.checkpoint.baselines[0];
    assert_eq!(baseline.origin, h.f.rule.origin);
    assert_eq!(baseline.source, h.f.source);
    let original = &first.checkpoint.commands[0];
    assert_eq!(original.command.source, h.f.source);
    let preview = inspect_document_reversal(&first, Reversal::Undo, &c.id).unwrap();
    assert_eq!(
        preview.execution.baselines[0].before.as_ref(),
        Some(baseline)
    );
    let undo = command(&first, "undone", reverse(Reversal::Undo, &c.id));
    let undone = h.prepared(&first, &undo);
    assert!(
        undone.checkpoint.snapshot.model.elements[0]
            .properties
            .get("catalog:state")
            .is_none()
    );
    assert!(undone.checkpoint.baselines.is_empty());
    assert_eq!(undone.checkpoint.applied, first.checkpoint.applied);
    let persisted = persist_and_reopen(&h, &first);
    assert_eq!(&persisted.checkpoint.baselines[0], baseline);
    assert_eq!(
        h.run(&persisted, &c),
        PrepareSessionResult::Replayed {
            receipt: original.clone()
        }
    );
    let reopened = persist_and_reopen(&h, &undone);
    let at_capacity = DocumentCodecLimits {
        max_receipts: 2,
        ..Default::default()
    };
    let encoded = encode_document(&reopened.checkpoint, &h.ctx(), None, at_capacity).unwrap();
    assert!(
        decode_document(&encoded.bytes, &h.ctx(), None, at_capacity)
            .result
            .is_ok()
    );
    let below = DocumentCodecLimits {
        max_receipts: 1,
        ..at_capacity
    };
    for error in [
        encode_document(&reopened.checkpoint, &h.ctx(), None, below).unwrap_err(),
        decode_document(&encoded.bytes, &h.ctx(), None, below)
            .result
            .unwrap_err(),
    ] {
        assert_eq!(error.reason, CodecFailureReason::ResourceLimit);
        assert_eq!(
            error.path,
            [PathSegment::from("checkpoint"), "commands".into()]
        );
    }
    assert_eq!(reopened.history, DocumentHistory::default());
    for s in [&undone, &reopened] {
        assert_eq!(
            h.run(s, &c),
            PrepareSessionResult::Replayed {
                receipt: original.clone()
            }
        );
        let mut alias = c.clone();
        alias.id = "another".into();
        assert_eq!(
            h.run(s, &alias),
            PrepareSessionResult::Replayed {
                receipt: original.clone()
            }
        );
        alias.actor = "changed".into();
        alias.id = c.id.clone();
        h.rejects(s, &alias, "command.identity-conflict");
        alias.id = "new".into();
        let SessionIntent::ApplyDefaults(p) = &mut alias.intent else {
            unreachable!()
        };
        p.source.revision = "changed".into();
        h.rejects(s, &alias, "plan.identity-conflict");
    }
    let redo = command(&undone, "redone", reverse(Reversal::Redo, &c.id));
    h.rejects(&reopened, &redo, "history.empty");
    let redone = h.prepared(&undone, &redo);
    assert_eq!(redone.checkpoint.baselines, first.checkpoint.baselines);
    assert_eq!(redone.checkpoint.applied, first.checkpoint.applied);
    assert_eq!(
        redone.checkpoint.snapshot.model.elements,
        first.checkpoint.snapshot.model.elements
    );
    assert_eq!(redone.history, first.history);
}
#[test]
fn live_limits_never_discard_durable_receipts_or_repopulate_stacks() {
    let mut h = Harness::new();
    h.policy = DocumentHistoryPolicy {
        max_transactions: 1,
        max_receipts: 3,
    };
    let initial = h.open();
    let c = command(&initial, "one", edit(vec![]));
    let first = h.prepared(&initial, &c);
    let second = h.prepared(&first, &command(&first, "two", edit(vec![])));
    assert_eq!(second.history.undo, ["two"]);
    h.rejects(
        &second,
        &command(&second, "old", reverse(Reversal::Undo, "one")),
        "history.order",
    );
    let undone = h.prepared(
        &second,
        &command(&second, "undo-two", reverse(Reversal::Undo, "two")),
    );
    assert_eq!(undone.history.redo, ["two"]);
    h.rejects(
        &undone,
        &command(&undone, "four", edit(vec![])),
        "history.receipt-capacity",
    );
    let pruned = prune_document_history(undone.clone(), 0);
    assert_eq!(pruned.history, DocumentHistory::default());
    assert_eq!(pruned.checkpoint, undone.checkpoint);
    assert_eq!(
        h.run(&pruned, &c),
        PrepareSessionResult::Replayed {
            receipt: first.checkpoint.commands[0].clone()
        }
    );
    h.policy.max_transactions = 0;
    h.policy.max_receipts = 4;
    let branched = h.prepared(&undone, &command(&undone, "fresh", edit(vec![])));
    assert_eq!(branched.history, DocumentHistory::default());
    assert_eq!(branched.checkpoint.commands.len(), 4);
}
#[test]
fn defaults_can_repair_required_values_and_reversal_checks_the_entire_candidate() {
    let mut h = Harness::new();
    h.f.pack.types[0].properties[0].required = true;
    let initial = h.open();
    let request = h.defaults(&initial);
    let s = h.prepared(&initial, &request);
    h.rejects(
        &s,
        &command(&s, "undo", reverse(Reversal::Undo, &request.id)),
        "command.invalid-candidate",
    );
    for mutation in 0..4 {
        let mut corrupt = s.clone();
        match mutation {
            0 => corrupt.checkpoint.baselines[0].source.revision = "forged".into(),
            1 => corrupt.checkpoint.commands[0].inverse = Some(vec![]),
            2 => corrupt.checkpoint.applied[0].inverse.clear(),
            _ => corrupt.checkpoint.commands[0]
                .execution
                .as_mut()
                .unwrap()
                .baselines
                .clear(),
        }
        h.rejects(&corrupt, &request, "document.lifecycle");
    }
}
#[test]
fn one_group_reverses_view_and_model_edits_and_preserves_a_later_unrelated_change() {
    let h = Harness::new();
    let mut initial = h.open();
    let model = &initial.checkpoint.snapshot.model;
    let view = ViewReference {
        id: ViewId::new("view").unwrap(),
        model_id: model.id.clone(),
    };
    initial.checkpoint.snapshot.views.push(DiagramView {
        id: view.id.clone(),
        model_id: view.model_id.clone(),
        name: "Before".into(),
        elements: vec![],
        connectors: vec![],
    });
    let target = PropertySubject::Element(h.f.subject.clone());
    let c = command(
        &initial,
        "group",
        edit(vec![
            DocumentEdit::RenameView {
                view,
                expected: "Before".into(),
                value: "After".into(),
            },
            DocumentEdit::Rename {
                target,
                expected: "Entry".into(),
                value: "Item".into(),
            },
        ]),
    );
    let mut s = h.prepared(&initial, &c);
    assert_eq!(s.history.undo, ["group"]);
    s.checkpoint.snapshot.model.name = "Separate edit".into();
    let undo = command(&s, "undo", reverse(Reversal::Undo, &c.id));
    let restored = h.prepared(&s, &undo);
    assert_eq!(
        restored.checkpoint.snapshot.views,
        initial.checkpoint.snapshot.views
    );
    assert_eq!(
        restored.checkpoint.snapshot.model.elements,
        initial.checkpoint.snapshot.model.elements
    );
    assert_eq!(restored.checkpoint.snapshot.model.name, "Separate edit");
    s.checkpoint.snapshot.views[0].name = "Contended".into();
    h.rejects(&s, &undo, "command.precondition");
}

#[test]
fn reversal_of_generated_members_reviews_dependencies_after_its_baselines_transition() {
    let h = Harness {
        f: vault("1"),
        ..Harness::new()
    };
    let initial = h.open();
    let generation = h.defaults(&initial);
    let s = h.prepared(&initial, &generation);
    let preview = inspect_document_reversal(&s, Reversal::Undo, &generation.id).unwrap();
    assert_eq!(preview.deletions.len(), 3);
    assert_eq!(preview.execution.baselines.len(), 3);
    let mut undo = command(&s, "undo", reverse(Reversal::Undo, &generation.id));
    h.rejects(&s, &undo, "command.deletion-review");
    let mut reviews = vec![];
    for (operation_index, impact) in preview.deletions {
        assert_eq!(impact.coverage, DeletionCoverage::Complete);
        let mut dependents = vec![];
        for location in impact.dependents {
            assert_eq!(location.section, EditSection::Model);
            let [PathSegment::Key(collection), PathSegment::Index(index), ..] =
                location.path.as_slice()
            else {
                panic!("expected member reference")
            };
            assert_eq!(collection, "members");
            let owner = &s.checkpoint.snapshot.model.members[*index];
            let resolver=preview.execution.edits.iter().position(|e|matches!(e,DocumentEdit::Entity(RecordEdit::Remove(DocumentEntity::Member(m))) if m.id==owner.id)).unwrap();
            dependents.push(ReviewedDependent {
                location,
                resolved_by: vec![resolver],
            });
        }
        reviews.push(DeletionReview {
            operation_index,
            dependents,
        });
    }
    let SessionIntent::Reverse {
        deletion_reviews, ..
    } = &mut undo.intent
    else {
        unreachable!()
    };
    *deletion_reviews = Some(reviews);
    let undone = h.prepared(&s, &undo);
    assert!(undone.checkpoint.snapshot.model.members.is_empty());
    assert!(undone.checkpoint.baselines.is_empty());
    assert_eq!(undone.checkpoint.applied, s.checkpoint.applied);
    let redone = h.prepared(
        &undone,
        &command(&undone, "redo", reverse(Reversal::Redo, &generation.id)),
    );
    assert_eq!(
        redone.checkpoint.snapshot.model.members,
        s.checkpoint.snapshot.model.members
    );
    assert_eq!(redone.checkpoint.baselines, s.checkpoint.baselines);
}

#[test]
fn earlier_authored_checkpoints_keep_retries_and_legacy_plans_require_coordination() {
    let h = Harness::new();
    let initial = h.open();
    let checkpoint = EditCheckpoint {
        snapshot: initial.checkpoint.snapshot,
        commands: vec![],
        applied: vec![],
        baselines: vec![],
    };
    let cmd = EditCommand {
        id: "edit".into(),
        expected_revision: checkpoint.snapshot.model.revision.clone(),
        next_revision: ModelRevision::new("one").unwrap(),
        actor: "author".into(),
        source: h.f.source.clone(),
        model_id: checkpoint.snapshot.model.id.clone(),
        edits: vec![],
        deletion_reviews: vec![],
    };
    let PrepareEditResult::Prepared { candidate, .. } =
        prepare_semantic_command(&checkpoint, &cmd, &h.ctx(), None)
    else {
        panic!("expected legacy edit")
    };
    let mut session = open_document_session((*candidate).into());
    let c = DocumentCommand::from(cmd);
    assert_eq!(
        h.run(&session, &c),
        PrepareSessionResult::Replayed {
            receipt: session.checkpoint.commands[0].clone()
        }
    );
    // A live writer can retain eligibility for an earlier authored command that included an inverse.
    session.history.undo.push(c.id.clone());
    let undo = command(&session, "two", reverse(Reversal::Undo, &c.id));
    assert!(h.prepared(&session, &undo).history.undo.is_empty());
    session.checkpoint.commands[0].inverse = None;
    h.rejects(&session, &undo, "history.missing-inverse");

    let first = h.f.seed().state;
    let rules = from_ref(&h.f.rule);
    let next = h.f.propose(&first, "again", rules).plan.unwrap();
    let legacy = apply_change_plan(&first, &next, &h.f.context(rules))
        .unwrap()
        .state;
    let mut session = h.open();
    session.checkpoint.snapshot.model = legacy.model;
    session.checkpoint.baselines = legacy.baselines;
    session.checkpoint.applied = legacy.applied;
    assert_eq!(
        assess_session_checkpoint(&session.checkpoint, &h.ctx(), None).lifecycle,
        LifecycleStatus::NotChecked
    );
    // A legacy journal's applied-plan limit also applies with no command receipts.
    assert!(session.checkpoint.commands.is_empty());
    assert_eq!(session.checkpoint.applied.len(), 2);
    let limits = DocumentCodecLimits {
        max_receipts: 2,
        ..Default::default()
    };
    let encoded = encode_document(&session.checkpoint, &h.ctx(), None, limits).unwrap();
    let decoded = decode_document(&encoded.bytes, &h.ctx(), None, limits)
        .result
        .unwrap();
    assert_eq!(decoded.classification, AssessmentStatus::Unsupported);
    assert_eq!(decoded.checkpoint, session.checkpoint);
    let below = DocumentCodecLimits {
        max_receipts: 1,
        ..limits
    };
    assert_eq!(
        encode_document(&session.checkpoint, &h.ctx(), None, below)
            .unwrap_err()
            .reason,
        CodecFailureReason::ResourceLimit
    );
    assert_eq!(
        decode_document(&encoded.bytes, &h.ctx(), None, below)
            .result
            .unwrap_err()
            .reason,
        CodecFailureReason::ResourceLimit
    );
    h.rejects(
        &session,
        &command(&session, "fresh", edit(vec![])),
        "command.not-editable",
    );
}

#[path = "authoring.rs"]
mod authoring;
