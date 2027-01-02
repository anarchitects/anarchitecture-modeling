//! A renderer-free host using only the public authoring and projection contracts.
mod support;
use anarchitects_modeling_workbench::{projection::*, *};
use modeling_core::*;
use modeling_metamodel::*;
use support::*;

fn descriptor(f: &Fixture, label: &str) -> Presentation {
    let element = f.notation.target_type.clone();
    Presentation {
        contract_version: CONTRACT_VERSION,
        profile: f.selected.profile.clone(),
        types: vec![
            TypePresentation {
                target: element.clone(),
                label: label.into(),
                meaning: "Primary subject".into(),
                label_property: None,
            },
            TypePresentation {
                target: TypeReference {
                    pack: element.pack,
                    kind: TypeKind::Relationship,
                    id: f.link.type_id.clone(),
                },
                label: "Link".into(),
                meaning: "Directed connection".into(),
                label_property: Some("shared:label".into()),
            },
        ],
    }
}

fn populate(f: &Fixture, w: &Workbench) -> DocumentSession<()> {
    let empty = w.open(&f.initial).unwrap();
    candidate(&empty, &request(&empty, "create", edit(f.create.clone())))
}

fn edge(f: &Fixture) -> ModelEntityReference {
    ModelEntityReference::Relationship(RelationshipReference {
        model_id: f.left.model_id.clone(),
        id: f.link.id.clone(),
    })
}

#[test]
fn same_host_projects_and_edits_two_profiles() {
    for (f, label) in [(conceptual(), "Concept"), (logical(), "Entity")] {
        let ctx = f.assessment();
        let mut w = f.workbench(&ctx);
        let descriptions = descriptor(&f, label);
        let first = populate(&f, &w);
        let a = w.open(&first).unwrap();
        let scene = a.project(Some(&descriptions)).unwrap();
        assert_eq!(scene.contract_version, 1);
        assert_eq!(scene.profile, &f.selected.profile);
        assert_eq!(scene.revision, &a.snapshot().model.revision);
        let node = scene
            .palette
            .iter()
            .find(|p| p.target == f.notation.target_type)
            .unwrap();
        assert_eq!(node.label, label);
        assert_eq!(node.meaning, Some("Primary subject"));
        assert_eq!(node.action, PaletteAction::CreateElement);
        let member = scene
            .entities
            .iter()
            .find(|e| e.target == ModelEntityReference::Member(f.member.clone()))
            .unwrap();
        assert_eq!(member.links, Links::Member(&f.left));
        let field_type = scene
            .palette
            .iter()
            .find(|p| p.target == member.ty)
            .unwrap();
        assert_eq!(field_type.action, PaletteAction::AddMember);
        assert!(
            matches!(&field_type.shape,TypeShape::Member{owners} if owners.contains(&node.target))
        );
        assert_eq!(field_type.label, member.ty.id);
        assert_eq!(field_type.meaning, None);
        let link = scene
            .entities
            .iter()
            .find(|e| e.target == edge(&f))
            .unwrap();
        assert_eq!(
            link.links,
            Links::Relationship {
                source: &f.left,
                target: &f.link.target
            }
        );
        assert_eq!(link.label, "Link");
        let connector = scene.palette.iter().find(|p| p.target == link.ty).unwrap();
        assert_eq!(connector.action, PaletteAction::Connect);
        assert!(
            matches!(&connector.shape,TypeShape::Relationship{endpoint_pairs} if endpoint_pairs[0].source.types==[node.target.clone()])
        );
        let fields = scene.inspector(&link.target).unwrap();
        let [field] = fields.as_slice() else { panic!() };
        assert_eq!(field.action, FieldAction::SetProperty);
        assert!(matches!(
            field.definition.value,
            ValueDefinition::Scalar {
                value_type: ScalarType::String,
                ..
            }
        ));
        assert!(!field.definition.required);
        assert!(field.current.is_none());
        let value = ModelValue::Scalar(Scalar::String("Uses".into()));
        let write = field.edit(PropertyState::Present(value.clone())).unwrap();
        let next = candidate(&a, &request(&a, "label", edit(vec![write])));
        assert_eq!(link.label, "Link");
        w.capabilities.semantic = false;
        let b = w.open(&next).unwrap();
        let checked = b.project(Some(&descriptions)).unwrap();
        assert!(
            checked
                .palette
                .iter()
                .all(|p| p.action == PaletteAction::ReadOnly)
        );
        assert_eq!(
            checked
                .entities
                .iter()
                .find(|e| e.target == edge(&f))
                .unwrap()
                .label,
            "Uses"
        );
        let field = &checked.inspector(&edge(&f)).unwrap()[0];
        assert_eq!(field.current, Some(&value));
        assert_eq!(field.action, FieldAction::ReadOnly);
        assert!(matches!(
            field.edit(PropertyState::Absent),
            Err(Refusal::Unavailable(_))
        ));
    }
}

#[test]
fn keys_and_endpoint_ports_keep_member_identity_and_cardinality() {
    let f = logical();
    let ctx = f.assessment();
    let w = f.workbench(&ctx);
    let first = populate(&f, &w);
    let a = w.open(&first).unwrap();
    let scene = a.project(None).unwrap();
    let node = scene
        .entities
        .iter()
        .find(|e| e.target == ModelEntityReference::Element(f.left.clone()))
        .unwrap();
    assert_eq!(node.groups[0].roles[0].group.members, [f.member.clone()]);
    assert_eq!(node.ports().count(), 0);
    let link = scene
        .entities
        .iter()
        .find(|e| e.target == edge(&f))
        .unwrap();
    let ports: Vec<_> = link.ports().collect();
    assert_eq!(ports.len(), 2);
    assert_eq!(ports[0].relationship.id, f.link.id);
    assert_eq!(ports[0].role.group.members, [f.member.clone()]);
    assert_ne!(ports[1].role.group.members, ports[0].role.group.members);
    let ty = scene.palette.iter().find(|p| p.target == link.ty).unwrap();
    let (pin, definition) = &ty.constraints[0];
    assert_eq!(ports[0].constraint, pin);
    assert_eq!(ports[0].role.role, definition.roles[0].id);
    assert_eq!(
        definition.roles[0].cardinality,
        Cardinality {
            min: 1,
            max: Some(1)
        }
    );
    assert!(definition.roles[0].ordered);
    // Each role binds exactly one member. Neither end declares instance bounds.
    let bounds = scene.multiplicities(&[]).unwrap();
    assert_eq!(bounds.len(), 1);
    assert_eq!(bounds[0].relationship, ports[0].relationship);
    for end in [bounds[0].source, bounds[0].target] {
        assert_eq!(end.min, Bound::Unspecified);
        assert_eq!(end.max, Bound::Unspecified);
    }
}

#[test]
fn omission_uses_ids_but_invalid_descriptions_never_silently_fall_back() {
    let f = logical();
    let ctx = f.assessment();
    let w = f.workbench(&ctx);
    let a = w.open(&f.initial).unwrap();
    let plain = a.project(None).unwrap();
    assert!(
        plain
            .palette
            .iter()
            .all(|e| e.label == e.target.id && e.meaning.is_none())
    );
    assert!(plain.appearances.is_empty());
    let check = |change: fn(&mut Presentation), expected| {
        let mut p = descriptor(&f, "Record");
        change(&mut p);
        assert_eq!(a.project(Some(&p)).unwrap_err(), expected);
    };
    check(
        |p| p.contract_version = 2,
        ProjectionError::UnsupportedVersion(2),
    );
    check(
        |p| p.profile.identity.version = "2".into(),
        ProjectionError::ProfileMismatch,
    );
    check(
        |p| p.profile.selections[0].pack.version = "2".into(),
        ProjectionError::ProfileMismatch,
    );
    check(
        |p| p.types[0].target.pack.contract_version = "2".into(),
        ProjectionError::UnknownType(0),
    );
    check(
        |p| p.types[0].target.kind = TypeKind::Member,
        ProjectionError::UnknownType(0),
    );
    check(
        |p| p.types.push(p.types[0].clone()),
        ProjectionError::DuplicateType(2),
    );
    check(
        |p| p.types[0].meaning.clear(),
        ProjectionError::MissingText(0),
    );
    check(
        |p| p.types[1].label_property = Some("unknown".into()),
        ProjectionError::UnsupportedLabelProperty(1),
    );
    assert_eq!(a.project(None).unwrap(), plain);
}

#[test]
fn invalid_connections_have_targeted_indicators_and_leave_the_scene_alone() {
    for f in [conceptual(), logical()] {
        let ctx = f.assessment();
        let w = f.workbench(&ctx);
        let a = w.open(&f.initial).unwrap();
        let mut edits = f.create.clone();
        let bad = edits
            .iter_mut()
            .find_map(|e| match e {
                DocumentEdit::Entity(RecordEdit::Create(DocumentEntity::Relationship(r))) => {
                    Some(r)
                }
                _ => None,
            })
            .unwrap();
        bad.target = f.left.clone();
        let command = request(&a, "invalid", edit(edits));
        let PrepareSessionResult::Rejected {
            diagnostics,
            assessment,
        } = a.prepare(&command).unwrap()
        else {
            panic!()
        };
        let errors = indicators(assessment.as_ref(), &diagnostics);
        assert!(errors.iter().any(|d| d.code == "validation.endpoint-pair"
            && d.target == Some(&edge(&f))
            && matches!(d.location, Location::Semantic(_))));
        assert!(errors.iter().any(|d| matches!(
            d.location,
            Location::Command {
                id: Some("invalid"),
                ..
            }
        )));
        assert!(a.project(None).unwrap().entities.is_empty());
    }
}

fn notations(f: &Fixture) -> Vec<NotationDefinition> {
    let mut node = f.notation.clone();
    node.allowed_overrides
        .insert(PresentationKey::Shape, vec!["rounded".into()]);
    let mut topic = f.notation.clone();
    topic.reference.id = "shared:topic-box".into();
    topic.target_type.id = "shared:topic".into();
    let mut link = f.notation.clone();
    link.reference.id = "shared:arrow".into();
    link.target_type.kind = TypeKind::Relationship;
    link.target_type.id = f.link.type_id.clone();
    link.defaults = PresentationOverrides {
        line_style: Some("solid".into()),
        target_marker: Some("arrow".into()),
        stroke_token: Some("ink".into()),
        text_token: Some("ink".into()),
        ..Default::default()
    };
    vec![node, topic, link]
}

fn diagram(
    f: &Fixture,
    registry: &[NotationDefinition],
    name: &str,
    shape: Option<&str>,
) -> BoundView {
    let view = ViewReference {
        model_id: f.left.model_id.clone(),
        id: ViewId::new(name).unwrap(),
    };
    let accessibility = |label: &str| OccurrenceAccessibility {
        label: label.into(),
        description: None,
    };
    let node = |id: &str, target, x| ElementOccurrence {
        id: ElementOccurrenceId::new(id).unwrap(),
        target,
        bounds: ViewBounds {
            x,
            y: 0.,
            width: 1.,
            height: 1.,
        },
        overrides: Default::default(),
        accessibility: accessibility(id),
    };
    let mut left = node("from", f.left.clone(), 0.);
    left.overrides.shape = shape.map(String::from);
    let right = node("to", f.link.target.clone(), 2.);
    let endpoint = |e: &ElementOccurrence| ElementOccurrenceReference {
        view: view.clone(),
        id: e.id.clone(),
    };
    let connector = ConnectorOccurrence {
        id: ConnectorOccurrenceId::new("line").unwrap(),
        target: RelationshipReference {
            model_id: view.model_id.clone(),
            id: f.link.id.clone(),
        },
        source: endpoint(&left),
        destination: endpoint(&right),
        waypoints: vec![],
        overrides: Default::default(),
        accessibility: accessibility("Directed link"),
    };
    let binding = |occurrence, index: usize| OccurrenceNotationBinding {
        view: view.clone(),
        occurrence,
        notation: registry[index].reference.clone(),
    };
    BoundView {
        bindings: vec![
            binding(ViewOccurrenceIdentity::Element(left.id.clone()), 0),
            binding(ViewOccurrenceIdentity::Element(right.id.clone()), 1),
            binding(ViewOccurrenceIdentity::Connector(connector.id.clone()), 2),
        ],
        view: DiagramView {
            id: view.id,
            model_id: view.model_id,
            name: name.into(),
            elements: vec![left, right],
            connectors: vec![connector],
        },
    }
}

#[test]
fn views_keep_independent_appearances_and_reject_invalid_overrides() {
    for f in [conceptual(), logical()] {
        let registry = notations(&f);
        let ctx = AssessmentContext {
            notations: &registry,
            ..f.assessment()
        };
        let w = f.workbench(&ctx);
        let first = populate(&f, &w);
        let a = w.open(&first).unwrap();
        let create = |id, shape| DocumentEdit::CreateView(diagram(&f, &registry, id, shape));
        let views = edit(vec![
            create("overview", None),
            create("detail", Some("rounded")),
        ]);
        let placed = candidate(&a, &request(&a, "views", views));
        let b = w.open(&placed).unwrap();
        let descriptions = descriptor(&f, "Subject");
        let scene = b.project(Some(&descriptions)).unwrap();
        assert_eq!(
            scene.entities,
            a.project(Some(&descriptions)).unwrap().entities
        );
        assert_eq!(scene.appearances.len(), 6);
        for (view, expected) in scene.views.iter().zip(["box", "rounded"]) {
            let appearance = |id| {
                scene
                    .appearances
                    .iter()
                    .find(|p| p.binding.view.id == view.id && p.binding.occurrence == id)
                    .unwrap()
            };
            let node = appearance(ViewOccurrenceIdentity::Element(view.elements[0].id.clone()));
            assert_eq!(view.elements[0].target, f.left);
            assert_eq!(node.notation.appearance.shape.as_deref(), Some(expected));
            assert_eq!(node.allowed_overrides[&PresentationKey::Shape], ["rounded"]);
            assert_eq!(
                node.notation.accessibility_assessment,
                AccessibilityAssessment::PendingHostVerification
            );
            let edge = &view.connectors[0];
            assert_eq!(edge.target.id, f.link.id);
            assert_eq!(edge.source.view.id, view.id);
            assert_eq!(edge.destination.id, view.elements[1].id);
            let line = appearance(ViewOccurrenceIdentity::Connector(edge.id.clone()));
            assert_eq!(
                line.notation.appearance.target_marker.as_deref(),
                Some("arrow")
            );
        }
        let invalid = request(&b, "bad", edit(vec![create("third", Some("forbidden"))]));
        let PrepareSessionResult::Rejected {
            diagnostics,
            assessment,
        } = b.prepare(&invalid).unwrap()
        else {
            panic!()
        };
        let issues = indicators(assessment.as_ref(), &diagnostics);
        let issue = issues
            .iter()
            .find(|d| d.code == "notation.forbidden-override")
            .unwrap();
        assert_eq!(
            issue.target,
            Some(&ModelEntityReference::Element(f.left.clone()))
        );
        let Location::Notation(at) = issue.location else {
            panic!()
        };
        assert_eq!(at.view_id.as_str(), "third");
        assert_eq!(
            at.occurrence_id,
            ViewOccurrenceIdentity::Element(ElementOccurrenceId::new("from").unwrap())
        );
        assert_eq!(scene, b.project(Some(&descriptions)).unwrap());
        let mut wrong = registry.clone();
        wrong[0].reference.version = "2".into();
        let mismatch = AssessmentContext {
            notations: &wrong,
            ..f.assessment()
        };
        let Err(Refusal::Checkpoint(report)) = f.workbench(&mismatch).open(&placed) else {
            panic!()
        };
        assert!(
            indicators(Some(&report), &[])
                .iter()
                .any(|d| d.code == "notation.missing-definition")
        );
    }
}
