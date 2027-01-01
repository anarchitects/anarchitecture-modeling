//! Exercise the public preparation entry points using the same definitions as strict assessment.
use super::*;

fn checkpoint(f: &Fixture) -> EditCheckpoint<String> {
    EditCheckpoint {
        snapshot: f.snapshot.clone(),
        commands: vec![],
        applied: vec![],
        baselines: vec![],
    }
}
fn ctx(f: &Fixture) -> AssessmentContext<'_> {
    AssessmentContext {
        packs: std::slice::from_ref(&f.pack),
        validation_rules: &f.rules,
        notations: &f.notations,
        theme: &f.theme,
    }
}
fn command(cp: &EditCheckpoint<String>, id: &str, edits: Vec<DocumentEdit>) -> EditCommand {
    EditCommand {
        id: id.into(),
        model_id: cp.snapshot.model.id.clone(),
        expected_revision: cp.snapshot.model.revision.clone(),
        next_revision: ModelRevision::new(id).unwrap(),
        actor: "author".into(),
        source: ChangeSource {
            id: "review".into(),
            revision: "1".into(),
        },
        edits,
        deletion_reviews: vec![],
    }
}
fn rename(cp: &EditCheckpoint<String>, id: &str, before: &str, after: &str) -> DocumentEdit {
    DocumentEdit::Rename {
        target: PropertySubject::Element(element(&cp.snapshot.model, id)),
        expected: before.into(),
        value: after.into(),
    }
}
fn prepared(result: PrepareEditResult<String>) -> EditCheckpoint<String> {
    match result {
        PrepareEditResult::Prepared {
            candidate,
            assessment,
            expected_revision,
        } => {
            assert_eq!(assessment.status, AssessmentStatus::Valid);
            assert_eq!(assessment.lifecycle, LifecycleStatus::Valid);
            assert_eq!(
                candidate.commands.last().unwrap().before_revision,
                expected_revision
            );
            *candidate
        }
        other => panic!("expected a prepared edit: {other:?}"),
    }
}
fn rejected<T: std::fmt::Debug>(
    result: PrepareEditResult<T>,
    code: &str,
) -> (EditDiagnostic, Option<EditAssessment>) {
    let PrepareEditResult::Rejected {
        diagnostics,
        assessment,
    } = result
    else {
        panic!("expected {code}: {result:?}")
    };
    let d = diagnostics
        .iter()
        .find(|d| d.code == code)
        .unwrap_or_else(|| panic!("missing {code}: {diagnostics:?}"));
    (d.clone(), assessment)
}
#[test]
fn original_guards_make_batches_atomic_and_receipts_replay_only_exact_content() {
    let f = fixture();
    let ctx = ctx(&f);
    let cp = checkpoint(&f);
    let before = cp.clone();
    let mut request = command(
        &cp,
        "first",
        vec![
            rename(&cp, "table", "table", "new table"),
            rename(&cp, "other", "wrong", "new other"),
        ],
    );
    let (d, _) = rejected(
        prepare_semantic_command(&cp, &request, &ctx, None),
        "command.precondition",
    );
    assert_eq!(d.location.path, vec!["edits".into(), 1.into()]);
    assert_eq!(d.command_id, "first");
    assert_eq!(cp, before);
    request.edits[1] = rename(&cp, "other", "other", "new other");
    let first = prepared(prepare_semantic_command(&cp, &request, &ctx, None));
    assert_eq!(first.snapshot.model.elements[0].name, "new table");
    assert_eq!(first.snapshot.model.elements[1].name, "new other");
    assert_eq!(
        first.commands[0].inverse,
        Some(vec![
            rename(&cp, "other", "new other", "other"),
            rename(&cp, "table", "new table", "table")
        ])
    );
    assert_eq!(cp, before);
    let next = command(
        &first,
        "second",
        vec![rename(&first, "table", "new table", "later")],
    );
    let later = prepared(prepare_semantic_command(&first, &next, &ctx, None));
    assert_eq!(
        prepare_semantic_command(&later, &request, &ctx, None),
        PrepareEditResult::Replayed {
            receipt: first.commands[0].clone()
        }
    );
    let mut different = request.clone();
    different.actor = "another".into();
    rejected(
        prepare_semantic_command(&later, &different, &ctx, None),
        "command.identity-conflict",
    );
    different.id = "fresh".into();
    rejected(
        prepare_semantic_command(&later, &different, &ctx, None),
        "command.stale-revision",
    );
    different.expected_revision = later.snapshot.model.revision.clone();
    rejected(
        prepare_semantic_command(&later, &different, &ctx, None),
        "command.reused-revision",
    );
    let mut tampered = later.clone();
    tampered.commands[0].inverse = Some(vec![]);
    rejected(
        prepare_semantic_command(&tampered, &request, &ctx, None),
        "document.lifecycle",
    );
    let mut unavailable = later.clone();
    unavailable.snapshot.extensions.push(ExtensionEnvelope {
        pack: pin(),
        extension: identity("foreign:opaque"),
        payload: "opaque".into(),
    });
    assert!(matches!(
        prepare_semantic_command(&unavailable, &request, &ctx, None),
        PrepareEditResult::Replayed { .. }
    ));
    rejected(
        prepare_semantic_command(
            &unavailable,
            &command(&unavailable, "fresh", vec![]),
            &ctx,
            None,
        ),
        "command.not-editable",
    );
}

#[test]
fn create_forward_references_and_reject_invalid_candidates_conversions_and_overlaps() {
    let f = fixture();
    let ctx = ctx(&f);
    let cp = checkpoint(&f);
    let model = &cp.snapshot.model;
    let mut new_element = model.elements[1].clone();
    new_element.id = ElementId::new("third").unwrap();
    let mut member = model.members[0].clone();
    member.id = MemberId::new("third:field").unwrap();
    member.owner = element(model, "third");
    let mut relationship = model.relationships[0].clone();
    relationship.id = RelationshipId::new("to-third").unwrap();
    relationship.target = member.owner.clone();
    let add = |value| DocumentEdit::Entity(RecordEdit::Create(value));
    let edits = vec![
        add(DocumentEntity::Relationship(relationship.clone())),
        add(DocumentEntity::Member(member.clone())),
        add(DocumentEntity::Element(new_element.clone())),
    ];
    let result = prepared(prepare_semantic_command(
        &cp,
        &command(&cp, "create", edits.clone()),
        &ctx,
        None,
    ));
    assert_eq!(result.snapshot.model.members.last(), Some(&member));
    assert_eq!(
        result.snapshot.model.relationships.last(),
        Some(&relationship)
    );
    let mut partial = edits;
    partial.pop();
    let (_, Some(a)) = rejected(
        prepare_semantic_command(&cp, &command(&cp, "partial", partial), &ctx, None),
        "command.invalid-candidate",
    ) else {
        panic!()
    };
    assert!(
        a.semantic_diagnostics
            .iter()
            .any(|d| d.code == "model.missing-reference")
    );
    let old = model.members[0].clone();
    let mut changed = old.clone();
    changed.owner = element(model, "other");
    let conversion = DocumentEdit::Entity(RecordEdit::Replace {
        expected: DocumentEntity::Member(old),
        value: DocumentEntity::Member(changed),
    });
    rejected(
        prepare_semantic_command(&cp, &command(&cp, "convert", vec![conversion]), &ctx, None),
        "command.conversion",
    );
    let old = DocumentEntity::Element(model.elements[0].clone());
    let replace = DocumentEdit::Entity(RecordEdit::Replace {
        expected: old.clone(),
        value: old,
    });
    let name = rename(&cp, "table", "table", "rename");
    for edits in [vec![replace.clone(), name.clone()], vec![name, replace]] {
        let (d, _) = rejected(
            prepare_semantic_command(&cp, &command(&cp, "overlap", edits), &ctx, None),
            "command.overlap",
        );
        assert_eq!(d.location.path, vec!["edits".into(), 1.into()]);
    }
}
#[test]
fn guarded_properties_and_constraint_replacements_address_original_slots() {
    let mut f = fixture();
    let mut second = f.snapshot.constraints[0].clone();
    second.instance.roles[0].group.members.reverse();
    f.snapshot.constraints.push(second.clone());
    let first = f.snapshot.constraints[0].clone();
    let cp = checkpoint(&f);
    let ctx = ctx(&f);
    let swap = |a: &ConstraintBinding, b: &ConstraintBinding| {
        DocumentEdit::Constraint(RecordEdit::Replace {
            expected: a.clone(),
            value: b.clone(),
        })
    };
    for edits in [
        vec![swap(&first, &second), swap(&second, &first)],
        vec![swap(&second, &first), swap(&first, &second)],
    ] {
        let candidate = prepared(prepare_semantic_command(
            &cp,
            &command(&cp, "swap", edits),
            &ctx,
            None,
        ));
        assert_eq!(
            candidate.snapshot.constraints,
            [second.clone(), first.clone()]
        );
    }
    let table = &cp.snapshot.model.elements[0];
    let remove = DocumentEdit::SetProperty(PropertyEdit {
        target: ModelEntityReference::Element(element(&cp.snapshot.model, "table")),
        property: "data:title".into(),
        expected: PropertyState::Present(table.properties.get("data:title").unwrap().clone()),
        value: PropertyState::Absent,
    });
    let (_, Some(a)) = rejected(
        prepare_semantic_command(
            &cp,
            &command(&cp, "remove-required", vec![remove]),
            &ctx,
            None,
        ),
        "command.invalid-candidate",
    ) else {
        panic!()
    };
    assert!(
        a.semantic_diagnostics
            .iter()
            .any(|d| d.code == "validation.required-property")
    );
    let mut p = scalar("data:note");
    p.required = false;
    f.pack.types[3].properties.push(p);
    let rel = &cp.snapshot.model.relationships[0];
    let set = PropertyEdit {
        target: ModelEntityReference::Relationship(RelationshipReference {
            model_id: cp.snapshot.model.id.clone(),
            id: rel.id.clone(),
        }),
        property: "data:note".into(),
        expected: PropertyState::Absent,
        value: PropertyState::Present(ModelValue::Scalar(Scalar::String("note".into()))),
    };
    let added = prepared(prepare_semantic_command(
        &cp,
        &command(
            &cp,
            "add-note",
            vec![DocumentEdit::SetProperty(set.clone())],
        ),
        &self::ctx(&f),
        None,
    ));
    let inverse = added.commands[0].inverse.clone().unwrap();
    let removed = prepared(prepare_semantic_command(
        &added,
        &command(&added, "remove-note", inverse),
        &self::ctx(&f),
        None,
    ));
    assert_eq!(
        removed.snapshot.model.relationships,
        cp.snapshot.model.relationships
    );
}

#[test]
fn deletion_candidates_are_advisory_and_follow_the_whole_batch() {
    let f = fixture();
    let cp = checkpoint(&f);
    let model = &cp.snapshot.model;
    let entity = DocumentEdit::Entity(RecordEdit::Remove(DocumentEntity::Element(
        model.elements[1].clone(),
    )));
    let edge = DocumentEntity::Relationship(model.relationships[0].clone());
    let replace = DocumentEdit::Entity(RecordEdit::Replace {
        expected: edge.clone(),
        value: edge.clone(),
    });
    let unlink = DocumentEdit::Entity(RecordEdit::Remove(edge));
    let name = rename(&cp, "table", "table", "T");
    assert!(inspect_document_deletions(&cp, std::slice::from_ref(&name)).is_empty());
    let missing = inspect_document_deletions(&cp, std::slice::from_ref(&entity));
    assert!(missing[0].dependents[0].candidate_indexes.is_empty());

    let edits = [replace.clone(), name, entity.clone(), unlink];
    let matches = inspect_document_deletions(&cp, &edits);
    assert_eq!(matches.len(), 2);
    assert_eq!(matches[0].operation_index, 2);
    assert_eq!(matches[0].coverage, DeletionCoverage::Complete);
    assert_eq!(matches[0].dependents[0].candidate_indexes, [0, 3]);
    assert_eq!(matches[1].operation_index, 3);
    assert!(matches[1].dependents.is_empty());

    // A replacement touches the right record but still points at the removed element.
    let mut request = command(&cp, "unchanged", vec![entity, replace]);
    request.deletion_reviews = vec![DeletionReview {
        operation_index: 0,
        dependents: vec![ReviewedDependent {
            location: matches[0].dependents[0].location.clone(),
            resolved_by: vec![1],
        }],
    }];
    assert!(
        review_deletion(
            &cp.snapshot,
            &cp.baselines,
            &request.edits,
            &request.deletion_reviews
        )
        .is_empty()
    );
    rejected(
        prepare_semantic_command(&cp, &request, &ctx(&f), None),
        "command.invalid-candidate",
    );
}

#[test]
fn deletion_requires_exact_locations_and_same_batch_resolvers() {
    let mut f = fixture();
    let cp = checkpoint(&f);
    let model = &cp.snapshot.model;
    let ctx = ctx(&f);
    let remove = DocumentEdit::Entity(RecordEdit::Remove(DocumentEntity::Element(
        model.elements[1].clone(),
    )));
    let unlink = DocumentEdit::Entity(RecordEdit::Remove(DocumentEntity::Relationship(
        model.relationships[0].clone(),
    )));
    let impact = inspect_document_deletion(&cp, &remove);
    assert_eq!(impact.coverage, DeletionCoverage::Complete);
    assert_eq!(impact.dependents.len(), 1);
    assert_eq!(
        impact.dependents[0].path,
        vec!["relationships".into(), 0.into(), "target".into()]
    );
    let mut request = command(&cp, "remove", vec![remove.clone(), unlink.clone()]);
    rejected(
        prepare_semantic_command(&cp, &request, &ctx, None),
        "command.deletion-review",
    );
    request.deletion_reviews = vec![
        DeletionReview {
            operation_index: 0,
            dependents: vec![ReviewedDependent {
                location: impact.dependents[0].clone(),
                resolved_by: vec![0],
            }],
        },
        DeletionReview {
            operation_index: 1,
            dependents: vec![],
        },
    ];
    let (d, _) = rejected(
        prepare_semantic_command(&cp, &request, &ctx, None),
        "command.deletion-review",
    );
    assert_eq!(d.location, impact.dependents[0]);
    request.deletion_reviews[0].dependents[0].resolved_by = vec![1];
    let candidate = prepared(prepare_semantic_command(&cp, &request, &ctx, None));
    assert_eq!(candidate.snapshot.model.elements.len(), 1);
    assert!(candidate.snapshot.model.relationships.is_empty());
    assert_eq!(cp.snapshot.model.relationships.len(), 1);
    add_view(&mut f);
    let mut cp = checkpoint(&f);
    let mref = ModelEntityReference::Member(MemberReference {
        model_id: model.id.clone(),
        id: model.members[0].id.clone(),
    });
    let mut fields = ModelProperties::default();
    fields.insert("ref", ModelValue::Reference(mref.clone()));
    cp.snapshot.model.elements[1]
        .properties
        .insert("nested", ModelValue::List(vec![ModelValue::Record(fields)]));
    let member = DocumentEdit::Entity(RecordEdit::Remove(DocumentEntity::Member(
        model.members[0].clone(),
    )));
    let uses = inspect_document_deletion(&cp, &member).dependents;
    assert_eq!(
        uses[0].path,
        vec![
            "elements".into(),
            1.into(),
            "properties".into(),
            "nested".into(),
            "items".into(),
            0.into(),
            "fields".into(),
            "ref".into(),
            "value".into()
        ]
    );
    assert_eq!(uses[1].section, EditSection::Constraints);
    cp.baselines.push(GeneratedBaseline {
        target: ChangeTarget::Member(model.members[0].id.clone()),
        snapshot: ChangeSnapshot::Property(ModelValue::Reference(mref)),
        origin: GenerationOrigin {
            pack: pin(),
            rule: f.rules[0].rule.clone(),
        },
        source: ChangeSource {
            id: "review".into(),
            revision: "1".into(),
        },
    });
    cp.snapshot.extensions.push(ExtensionEnvelope {
        pack: pin(),
        extension: identity("foreign:opaque"),
        payload: "opaque".into(),
    });
    let clear = |field: &str| {
        DocumentEdit::SetProperty(PropertyEdit {
            target: ModelEntityReference::Element(ElementReference {
                model_id: model.id.clone(),
                id: model.elements[1].id.clone(),
            }),
            property: field.into(),
            expected: cp.snapshot.model.elements[1]
                .properties
                .get(field)
                .cloned()
                .map_or(PropertyState::Absent, PropertyState::Present),
            value: PropertyState::Absent,
        })
    };
    let edits = [clear("other"), member.clone(), clear("nested")];
    let batch = inspect_document_deletions(&cp, &edits);
    assert_eq!(batch[0].coverage, DeletionCoverage::Partial);
    assert_eq!(batch[0].dependents[0].candidate_indexes, [2]);
    assert!(
        batch[0]
            .dependents
            .iter()
            .skip(1)
            .all(|d| d.candidate_indexes.is_empty())
    );
    let with_evidence = inspect_document_deletion(&cp, &member);
    assert_eq!(with_evidence.coverage, DeletionCoverage::Partial);
    assert_eq!(
        batch[0]
            .dependents
            .iter()
            .map(|d| d.location.clone())
            .collect::<Vec<_>>(),
        with_evidence.dependents
    );
    assert_eq!(
        with_evidence
            .dependents
            .iter()
            .filter(|l| l.section == EditSection::Baselines)
            .count(),
        2
    );
    assert_eq!(
        inspect_document_deletion(&cp, &rename(&cp, "table", "table", "T")).coverage,
        DeletionCoverage::NotApplicable
    );
}

fn with_views() -> Fixture {
    let mut f = fixture();
    add_view(&mut f);
    let source = f.snapshot.views[0].elements[0].clone();
    let mut dest = source.clone();
    dest.id = ElementOccurrenceId::new("other here").unwrap();
    dest.target = element(&f.snapshot.model, "other");
    let binding = f.snapshot.notation_bindings[0].clone();
    let view = binding.view.clone();
    let mut other = f.notations[0].clone();
    other.reference.id = "data:other-box".into();
    other.target_type = type_ref(TypeKind::Element, "data:other");
    let mut link = f.notations[0].clone();
    link.reference.id = "data:line".into();
    link.target_type = type_ref(TypeKind::Relationship, "data:link");
    link.defaults = PresentationOverrides {
        line_style: Some("solid".into()),
        stroke_token: Some("ink".into()),
        text_token: Some("ink".into()),
        ..Default::default()
    };
    link.allowed_overrides.clear();
    let end = |id| ElementOccurrenceReference {
        view: view.clone(),
        id,
    };
    let conn = ConnectorOccurrence {
        id: ConnectorOccurrenceId::new("link here").unwrap(),
        target: RelationshipReference {
            model_id: view.model_id.clone(),
            id: f.snapshot.model.relationships[0].id.clone(),
        },
        source: end(source.id),
        destination: end(dest.id.clone()),
        waypoints: vec![],
        overrides: Default::default(),
        accessibility: dest.accessibility.clone(),
    };
    f.snapshot.notation_bindings.extend([
        OccurrenceNotationBinding {
            view: view.clone(),
            occurrence: ViewOccurrenceIdentity::Element(dest.id.clone()),
            notation: other.reference.clone(),
        },
        OccurrenceNotationBinding {
            view: view.clone(),
            occurrence: ViewOccurrenceIdentity::Connector(conn.id.clone()),
            notation: link.reference.clone(),
        },
    ]);
    f.notations.extend([other, link]);
    f.snapshot.views[0].elements.push(dest);
    f.snapshot.views[0].connectors.push(conn);
    f
}
#[test]
fn view_edits_keep_semantics_and_sibling_views_and_guard_the_shared_revision() {
    let f = with_views();
    let ctx = ctx(&f);
    let cp = checkpoint(&f);
    let base = &cp.snapshot.views[0];
    let view = cp.snapshot.notation_bindings[0].view.clone();
    let mut second = base.clone();
    second.id = ViewId::new("detail").unwrap();
    second.connectors.clear();
    second.elements.truncate(1);
    let mut binding = cp.snapshot.notation_bindings[0].clone();
    binding.view.id = second.id.clone();
    let create = DocumentEdit::CreateView(BoundView {
        view: second.clone(),
        bindings: vec![binding],
    });
    let created = prepared(prepare_view_command(
        &cp,
        &command(&cp, "create-view", vec![create]),
        &ctx,
        None,
    ));
    let before = created.clone();
    let original = base.elements[0].clone();
    let mut moved = original.clone();
    moved.bounds.x = 34.;
    moved.accessibility.label = "Moved".into();
    let occurrence = |edit| DocumentEdit::Occurrence {
        view: view.clone(),
        edit,
    };
    let replace = occurrence(OccurrenceEdit::Replace {
        expected: original.clone().into(),
        value: moved.clone().into(),
    });
    let mut routed = base.connectors[0].clone();
    routed.waypoints = vec![ViewPoint { x: 20., y: 30. }];
    let request = command(
        &created,
        "layout",
        vec![
            replace.clone(),
            DocumentEdit::RenameView {
                view: view.clone(),
                expected: base.name.clone(),
                value: "Updated view".into(),
            },
            occurrence(OccurrenceEdit::Replace {
                expected: base.connectors[0].clone().into(),
                value: routed.clone().into(),
            }),
        ],
    );
    let updated = prepared(prepare_view_command(&created, &request, &ctx, None));
    let after = &updated.snapshot.views[0];
    assert_eq!(after.name, "Updated view");
    assert_eq!(after.elements[0], moved);
    assert_eq!(after.connectors[0], routed);
    assert_eq!(updated.snapshot.views[1], second);
    let mut expected = cp.snapshot.model.clone();
    expected.revision = request.next_revision.clone();
    assert_eq!(updated.snapshot.model, expected);
    assert_eq!(
        updated.snapshot.notation_bindings,
        created.snapshot.notation_bindings
    );
    assert_eq!(before, created);
    let stale = command(
        &created,
        "semantic-edit",
        vec![rename(&cp, "table", "table", "new")],
    );
    rejected(
        prepare_semantic_command(&updated, &stale, &ctx, None),
        "command.stale-revision",
    );
    rejected(
        prepare_view_command(&created, &stale, &ctx, None),
        "command.unsupported-operation",
    );
    rejected(
        prepare_semantic_command(&created, &request, &ctx, None),
        "command.unsupported-operation",
    );
    let mut wrong = moved;
    wrong.target = element(&cp.snapshot.model, "other");
    let bad = command(
        &created,
        "bad",
        vec![occurrence(OccurrenceEdit::Replace {
            expected: original.clone().into(),
            value: wrong.into(),
        })],
    );
    let (d, _) = rejected(
        prepare_view_command(&created, &bad, &ctx, None),
        "command.conversion",
    );
    assert_eq!(d.location.view, Some(view.clone()));
    assert_eq!(
        d.location.occurrence,
        Some(ViewOccurrenceIdentity::Element(original.id.clone()))
    );
    let mut signed = original.clone();
    signed.bounds.x = -0.0;
    let bad = command(
        &created,
        "signed",
        vec![occurrence(OccurrenceEdit::Replace {
            expected: signed.into(),
            value: original.into(),
        })],
    );
    rejected(
        prepare_view_command(&created, &bad, &ctx, None),
        "command.precondition",
    );
    let duplicate = command(&created, "dup", vec![replace.clone(), replace]);
    rejected(
        prepare_view_command(&created, &duplicate, &ctx, None),
        "command.overlap",
    );
}

#[test]
fn review_occurrence_dependencies_rewire_to_new_layout_and_remove_only_the_reviewed_view() {
    let f = with_views();
    let ctx = ctx(&f);
    let cp = checkpoint(&f);
    let base = &cp.snapshot.views[0];
    let binding = &cp.snapshot.notation_bindings[0];
    let view = binding.view.clone();
    let first = base.elements[0].clone();
    let mut replacement = first.clone();
    replacement.id = ElementOccurrenceId::new("second placement").unwrap();
    let mut rerouted = base.connectors[0].clone();
    rerouted.source.id = replacement.id.clone();
    let op = |edit| DocumentEdit::Occurrence {
        view: view.clone(),
        edit,
    };
    let remove = op(OccurrenceEdit::Remove {
        expected: first.into(),
        notation: binding.notation.clone(),
    });
    let rewire = op(OccurrenceEdit::Replace {
        expected: base.connectors[0].clone().into(),
        value: rerouted.clone().into(),
    });
    let add = op(OccurrenceEdit::Add {
        value: replacement.clone().into(),
        notation: binding.notation.clone(),
    });
    let impact = inspect_document_deletion(&cp, &remove);
    assert_eq!(impact.dependents.len(), 2);
    assert_eq!(
        impact.dependents[0].path,
        vec![0.into(), "connectors".into(), 0.into(), "source".into()]
    );
    assert_eq!(
        impact.dependents[0].occurrence,
        Some(ViewOccurrenceIdentity::Connector(rerouted.id.clone()))
    );
    assert_eq!(impact.dependents[1].section, EditSection::NotationBindings);
    let mut request = command(&cp, "reroute", vec![rewire, remove, add]);
    request.deletion_reviews = vec![DeletionReview {
        operation_index: 1,
        dependents: impact
            .dependents
            .iter()
            .enumerate()
            .map(|(i, loc)| ReviewedDependent {
                location: loc.clone(),
                resolved_by: vec![i],
            })
            .collect(),
    }];
    let next = prepared(prepare_view_command(&cp, &request, &ctx, None));
    assert_eq!(next.snapshot.views[0].connectors, [rerouted]);
    assert_eq!(next.snapshot.views[0].elements.last(), Some(&replacement));
    let mut missing = request.clone();
    missing.deletion_reviews[0].dependents[0].resolved_by = vec![2];
    let (d, _) = rejected(
        prepare_view_command(&cp, &missing, &ctx, None),
        "command.deletion-review",
    );
    assert_eq!(d.location, impact.dependents[0]);
    let mut broken = request.clone();
    broken.edits.pop();
    rejected(
        prepare_view_command(&cp, &broken, &ctx, None),
        "command.invalid-candidate",
    );
    let remove = DocumentEdit::RemoveView(BoundView {
        view: next.snapshot.views[0].clone(),
        bindings: next.snapshot.notation_bindings.clone(),
    });
    let uses = inspect_document_deletion(&next, &remove);
    assert_eq!(uses.dependents.len(), 6);
    let mut cleanup = command(&next, "drop-view", vec![remove]);
    cleanup.deletion_reviews = vec![DeletionReview {
        operation_index: 0,
        dependents: uses
            .dependents
            .into_iter()
            .map(|location| ReviewedDependent {
                location,
                resolved_by: vec![0],
            })
            .collect(),
    }];
    let removed = prepared(prepare_semantic_command(&next, &cleanup, &ctx, None));
    assert!(removed.snapshot.views.is_empty() && removed.snapshot.notation_bindings.is_empty());
    assert_eq!(
        removed.snapshot.model.relationships,
        cp.snapshot.model.relationships
    );
}
