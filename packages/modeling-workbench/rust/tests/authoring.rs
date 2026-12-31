mod support;
use anarchitects_modeling_workbench::*;
use modeling_core::*;
use modeling_metamodel::*;
use support::*;

fn edit(edits: Vec<DocumentEdit>) -> SessionIntent {
    SessionIntent::Edit {
        edits,
        deletion_reviews: vec![],
    }
}

fn request(a: &Authoring<()>, id: &str, intent: SessionIntent) -> DocumentCommand {
    a.command(
        id.into(),
        "author".into(),
        ChangeSource {
            id: "host".into(),
            revision: "1".into(),
        },
        ModelRevision::new(id).unwrap(),
        intent,
    )
}

fn candidate(a: &Authoring<()>, command: &DocumentCommand) -> DocumentSession<()> {
    match a.prepare(command).unwrap() {
        PrepareSessionResult::Prepared {
            candidate,
            assessment,
            ..
        } => {
            assert_eq!(assessment.status, AssessmentStatus::Valid);
            *candidate
        }
        other => panic!("expected preview: {other:?}"),
    }
}

fn reject(a: &Authoring<()>, command: &DocumentCommand, code: &str) -> Option<EditAssessment> {
    let PrepareSessionResult::Rejected {
        diagnostics,
        assessment,
    } = a.prepare(command).unwrap()
    else {
        panic!("expected {code}")
    };
    assert!(
        diagnostics.iter().any(|d| d.code == code),
        "{diagnostics:?}"
    );
    assessment
}

#[test]
fn same_host_edits_both_profiles_and_reconciles_exact_retries() {
    for f in [conceptual(), logical()] {
        let ctx = f.assessment();
        let w = f.workbench(&ctx);
        let empty = w.open(&f.initial).unwrap();
        let create = request(&empty, "create", edit(f.create.clone()));
        let first = candidate(&empty, &create);
        assert!(empty.snapshot().model.elements.is_empty());
        assert!(matches!(
            w.reconcile(&create, &f.initial),
            Err(Refusal::ReceiptMissing)
        ));
        let a = w.reconcile(&create, &first).unwrap();
        let target = ModelEntityReference::Relationship(RelationshipReference {
            model_id: f.left.model_id.clone(),
            id: f.link.id.clone(),
        });
        assert_eq!(
            a.rename(&target, "Title".into()),
            Err(Refusal::UnsupportedTarget)
        );
        let changes = vec![
            a.rename(
                &ModelEntityReference::Element(f.left.clone()),
                "Record".into(),
            )
            .unwrap(),
            a.rename(
                &ModelEntityReference::Member(f.member.clone()),
                "Code".into(),
            )
            .unwrap(),
            DocumentEdit::SetProperty(PropertyEdit {
                target,
                property: "shared:label".into(),
                expected: PropertyState::Absent,
                value: PropertyState::Present(ModelValue::Scalar(Scalar::String(
                    "Describes".into(),
                ))),
            }),
        ];
        let rename = request(&a, "rename", edit(changes));
        let second = candidate(&a, &rename);
        let b = w.reconcile(&create, &second).unwrap();
        assert_eq!(b.snapshot().model.elements[0].name, "Record");
        assert_eq!(b.snapshot().model.members[0].name, "Code");
        assert_eq!(b.snapshot().model.relationships[0].id, f.link.id);
        assert_eq!(
            b.snapshot().model.relationships[0]
                .properties
                .get("shared:label"),
            Some(&ModelValue::Scalar(Scalar::String("Describes".into())))
        );
        assert_eq!(b.snapshot().constraints, a.snapshot().constraints);
        assert!(
            matches!(b.prepare(&create).unwrap(), PrepareSessionResult::Replayed { receipt } if receipt.command == create)
        );
        let mut changed = create.clone();
        changed.actor = "other".into();
        assert!(matches!(
            w.reconcile(&changed, &second),
            Err(Refusal::ReceiptConflict)
        ));
        reject(&b, &changed, "command.identity-conflict");
        changed.id = "new".into();
        reject(&b, &changed, "command.stale-revision");
        assert_eq!(a.snapshot().model.elements[0].name, "left");
    }
}

#[test]
fn connections_use_the_selected_types_and_endpoint_pairs() {
    for f in [conceptual(), logical()] {
        let ctx = f.assessment();
        let w = f.workbench(&ctx);
        let a = w.open(&f.initial).unwrap();
        let denied = |edits, code: &str| {
            let bad = request(&a, "denied", edit(edits));
            let report = reject(&a, &bad, "command.invalid-candidate").unwrap();
            assert!(
                report.semantic_diagnostics.iter().any(|d| d.code == code),
                "{report:?}"
            );
        };
        let with_link = |link| {
            let mut edits = f.create.clone();
            edits[3] = DocumentEdit::Entity(RecordEdit::Create(DocumentEntity::Relationship(link)));
            edits
        };
        let mut invalid = f.link.clone();
        invalid.target = f.left.clone();
        denied(with_link(invalid), "validation.endpoint-pair");
        let mut unknown = f.link.clone();
        unknown.type_id = "other:edge".into();
        denied(with_link(unknown), "validation.missing-type");
        assert!(a.snapshot().model.relationships.is_empty());
    }
}

#[test]
fn logical_endpoint_requires_a_member_of_its_own_node() {
    let f = logical();
    let ctx = f.assessment();
    let w = f.workbench(&ctx);
    let a = w.open(&f.initial).unwrap();
    let mut edits = f.create.clone();
    let Some(DocumentEdit::Constraint(RecordEdit::Create(binding))) = edits.last_mut() else {
        panic!("missing endpoint binding")
    };
    binding.instance.roles[1].group.members[0] = f.member.clone();
    let bad = request(&a, "denied", edit(edits));
    let report = reject(&a, &bad, "command.invalid-candidate").unwrap();
    assert!(
        report
            .semantic_diagnostics
            .iter()
            .any(|d| d.code == "validation.member-owner")
    );
}

#[test]
fn refuses_different_definitions_model_and_unassessed_state() {
    let f = logical();
    let ctx = f.assessment();
    let w = f.workbench(&ctx);
    let mut other = f.initial.clone();
    other.checkpoint.snapshot.model.id = ModelId::new("other").unwrap();
    assert!(matches!(w.open(&other), Err(Refusal::WrongModel)));
    let mut wrong = f.initial.clone();
    wrong.checkpoint.snapshot.profile.selections[0].pack.version = "2".into();
    assert!(matches!(w.open(&wrong), Err(Refusal::Definitions(_))));
    let mut replaced = f.selected.packs.clone();
    replaced[0].types[0].constraints.clear();
    let substituted = AssessmentContext {
        packs: &replaced,
        ..f.assessment()
    };
    assert!(matches!(
        f.workbench(&substituted).open(&f.initial),
        Err(Refusal::ProfileMismatch)
    ));
    let mut bad = f.initial.clone();
    bad.checkpoint
        .snapshot
        .model
        .relationships
        .push(f.link.clone());
    assert!(matches!(w.open(&bad), Err(Refusal::Checkpoint(_))));
    let mut ambiguous = f.selected.packs.clone();
    ambiguous.extend(f.selected.packs.clone());
    let duplicate = AssessmentContext {
        packs: &ambiguous,
        ..f.assessment()
    };
    assert!(matches!(
        f.workbench(&duplicate).open(&f.initial),
        Err(Refusal::Definitions(_))
    ));
}

fn reverse(direction: Reversal, id: &str) -> SessionIntent {
    SessionIntent::Reverse {
        direction,
        transaction_id: id.into(),
        deletion_reviews: None,
    }
}

#[test]
fn geometry_undo_and_occurrence_removal_are_view_only() {
    for f in [conceptual(), logical()] {
        let ctx = f.assessment();
        let mut w = f.workbench(&ctx);
        let empty = w.open(&f.initial).unwrap();
        let first = candidate(&empty, &request(&empty, "create", edit(f.create.clone())));
        w.capabilities.semantic = false;
        let a = w.open(&first).unwrap();
        let view = ViewReference {
            model_id: f.left.model_id.clone(),
            id: ViewId::new("map").unwrap(),
        };
        let add_view = DocumentEdit::CreateView(BoundView {
            view: DiagramView {
                id: view.id.clone(),
                model_id: view.model_id.clone(),
                name: "Map".into(),
                elements: vec![],
                connectors: vec![],
            },
            bindings: vec![],
        });
        let occurrence = ElementOccurrence {
            id: ElementOccurrenceId::new("placement").unwrap(),
            target: f.left.clone(),
            bounds: ViewBounds {
                x: 0.,
                y: 0.,
                width: 5.,
                height: 5.,
            },
            overrides: Default::default(),
            accessibility: OccurrenceAccessibility {
                label: "Left".into(),
                description: None,
            },
        };
        let place = |edit| DocumentEdit::Occurrence {
            view: view.clone(),
            edit,
        };
        let add = place(OccurrenceEdit::Add {
            value: occurrence.clone().into(),
            notation: f.notation.reference.clone(),
        });
        let rename = a
            .rename(&ModelEntityReference::Element(f.left.clone()), "X".into())
            .unwrap();
        let mixed = request(&a, "mixed", edit(vec![add_view.clone(), rename]));
        assert!(matches!(
            a.prepare(&mixed),
            Err(Refusal::Unavailable(Capabilities {
                semantic: true,
                views: true
            }))
        ));
        assert!(
            !a.inspect(&reverse(Reversal::Undo, "create"))
                .unwrap()
                .available
        );
        let map = candidate(&a, &request(&a, "map", edit(vec![add_view])));
        let b = w.open(&map).unwrap();
        let placed = candidate(&b, &request(&b, "place", edit(vec![add])));
        let c = w.open(&placed).unwrap();
        let mut moved = occurrence.clone();
        moved.bounds.x = 10.;
        let placement = ElementOccurrenceReference {
            view: view.clone(),
            id: occurrence.id.clone(),
        };
        assert_eq!(
            b.place(&placement, moved.bounds),
            Err(Refusal::MissingTarget)
        );
        let change = c.place(&placement, moved.bounds).unwrap();
        let relocated = candidate(&c, &request(&c, "move", edit(vec![change])));
        let d = w.open(&relocated).unwrap();
        assert_eq!(d.snapshot().views[0].elements[0], moved);
        let undo = request(&d, "undo", reverse(Reversal::Undo, "move"));
        let reverted = candidate(&d, &undo);
        let e = w.reconcile(&undo, &reverted).unwrap();
        assert_eq!(e.snapshot().views[0].elements[0], occurrence);
        assert!(matches!(
            e.prepare(&undo),
            Ok(PrepareSessionResult::Replayed { .. })
        ));
        let redone = candidate(&e, &request(&e, "redo", reverse(Reversal::Redo, "move")));
        let current = w.open(&redone).unwrap();
        let remove = place(OccurrenceEdit::Remove {
            expected: moved.into(),
            notation: f.notation.reference.clone(),
        });
        let mut intent = edit(vec![remove]);
        let impact = current.inspect(&intent).unwrap();
        assert_eq!(impact.required, w.capabilities);
        let [(0, impact)] = impact.deletions.as_slice() else {
            panic!()
        };
        assert_eq!(impact.dependents.len(), 1);
        let SessionIntent::Edit {
            deletion_reviews, ..
        } = &mut intent
        else {
            unreachable!()
        };
        deletion_reviews.push(DeletionReview {
            operation_index: 0,
            dependents: vec![ReviewedDependent {
                location: impact.dependents[0].clone(),
                resolved_by: vec![0],
            }],
        });
        let removed = candidate(&current, &request(&current, "remove", intent));
        let end = &removed.checkpoint.snapshot;
        assert!(end.views[0].elements.is_empty() && end.notation_bindings.is_empty());
        assert_eq!(end.model.elements, a.snapshot().model.elements);
        assert_eq!(end.model.members, a.snapshot().model.members);
        assert_eq!(end.model.relationships, a.snapshot().model.relationships);
        assert_eq!(end.constraints, a.snapshot().constraints);
    }
}

#[test]
fn no_cascade_and_no_unreviewed_deletions() {
    for f in [conceptual(), logical()] {
        let ctx = f.assessment();
        let w = f.workbench(&ctx);
        let empty = w.open(&f.initial).unwrap();
        let first = candidate(&empty, &request(&empty, "create", edit(f.create.clone())));
        let a = w.open(&first).unwrap();
        let snapshot = a.snapshot();
        let model = &snapshot.model;
        let remove = |e| DocumentEdit::Entity(RecordEdit::Remove(e));
        let mut edits: Vec<_> = snapshot
            .constraints
            .iter()
            .cloned()
            .map(|c| DocumentEdit::Constraint(RecordEdit::Remove(c)))
            .collect();
        let links = edits.len();
        edits.extend(
            model
                .relationships
                .iter()
                .cloned()
                .map(|r| remove(DocumentEntity::Relationship(r))),
        );
        let members = edits.len();
        edits.extend(
            model
                .members
                .iter()
                .cloned()
                .map(|m| remove(DocumentEntity::Member(m))),
        );
        edits.extend(
            model
                .elements
                .iter()
                .cloned()
                .map(|e| remove(DocumentEntity::Element(e))),
        );
        let mut intent = edit(edits);
        let preview = a.inspect(&intent).unwrap();
        assert_eq!(preview.deletions.len(), f.create.len());
        reject(
            &a,
            &request(&a, "delete", intent.clone()),
            "command.deletion-review",
        );
        // The host chooses the removal batch above. Resolve each location
        // against its explicit operation in the original document order.
        let mut reviews = vec![];
        for (operation_index, impact) in preview.deletions {
            assert_eq!(impact.coverage, DeletionCoverage::Complete);
            let dependents = impact
                .dependents
                .into_iter()
                .map(|location| {
                    let resolver = match (&location.section, location.path.as_slice()) {
                        (EditSection::Constraints, [PathSegment::Index(i), ..]) => *i,
                        (
                            EditSection::Model,
                            [PathSegment::Key(key), PathSegment::Index(i), ..],
                        ) if key == "members" => members + i,
                        (
                            EditSection::Model,
                            [PathSegment::Key(key), PathSegment::Index(i), ..],
                        ) if key == "relationships" => links + i,
                        _ => panic!("{location:?}"),
                    };
                    ReviewedDependent {
                        location,
                        resolved_by: vec![resolver],
                    }
                })
                .collect();
            reviews.push(DeletionReview {
                operation_index,
                dependents,
            });
        }
        let SessionIntent::Edit {
            deletion_reviews, ..
        } = &mut intent
        else {
            unreachable!()
        };
        *deletion_reviews = reviews;
        let removed = candidate(&a, &request(&a, "delete", intent));
        let end = &removed.checkpoint.snapshot;
        assert!(
            end.model.elements.is_empty()
                && end.model.relationships.is_empty()
                && end.model.members.is_empty()
                && end.constraints.is_empty()
        );
        assert_eq!(a.snapshot().model.elements.len(), 2);
    }
}
