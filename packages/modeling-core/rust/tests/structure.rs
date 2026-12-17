//! Native public-entry regressions for the pinned TS core and view contracts.
use anarchitects_modeling_core::*;

fn model() -> ModelDocument {
    ModelDocument::new(
        "local",
        "Document",
        ModelProfile {
            id: "synthetic".into(),
            version: "7".into(),
        },
    )
    .unwrap()
}

fn element_ref(model: &ModelDocument, id: &str) -> ElementReference {
    ElementReference {
        model_id: model.id.clone(),
        id: ElementId::new(id).unwrap(),
    }
}

fn element(model: &ModelDocument, id: &str) -> ModelElement {
    ModelElement {
        id: ElementId::new(id).unwrap(),
        type_id: "type".into(),
        name: "Original".into(),
        container: Container::Model(model.id.clone()),
        properties: ModelProperties::default(),
    }
}

fn location(model: &ModelDocument) -> ModelLocation {
    ModelLocation {
        model_id: model.id.clone(),
        entity: None,
        path: vec!["proof".into()],
    }
}

#[test]
fn identities_are_exact_and_revisions_are_opaque() {
    // Includes both differences between Rust White_Space and ECMAScript trim.
    macro_rules! check {
        ($id:ty,$kind:literal) => {{
            for blank in ["", " \t\n", "\u{a0}\u{feff}"] {
                assert_eq!(
                    <$id>::new(blank).unwrap_err().to_string(),
                    concat!($kind, " identity must be non-empty.")
                );
            }
            for exact in [" e\u{301}/01 ", "00042", "\u{85}", " A "] {
                assert_eq!(<$id>::new(exact).unwrap().as_str(), exact);
            }
        }};
    }
    check!(ModelId, "model");
    check!(ElementId, "element");
    check!(MemberId, "member");
    check!(RelationshipId, "relationship");
    check!(ModelRevision, "revision");
    check!(ViewId, "view");
    check!(ElementOccurrenceId, "element-occurrence");
    check!(ConnectorOccurrenceId, "connector-occurrence");
    assert_ne!(ElementId::new("é"), ElementId::new("e\u{301}"));
}

#[test]
fn model_defaults_and_invalid_headers_match_reference_order() {
    let mut m = model();
    assert_eq!(
        (
            m.format_version,
            m.revision.as_str(),
            m.profile.version.as_str()
        ),
        (2, "0", "7")
    );
    assert!(validate_model_structure(&m).valid);
    assert_eq!(
        ModelDocument::new(" ", "example", m.profile.clone())
            .unwrap_err()
            .to_string(),
        "Model identity, name and profile must be non-empty."
    );
    m.format_version = 3;
    m.name = String::new();
    m.profile.version = "\u{feff}".into();
    let result = validate_model_structure(&m);
    assert!(!result.valid);
    let diagnostics: Vec<_> = result
        .diagnostics
        .iter()
        .map(|d| (d.code, d.location.path.clone()))
        .collect();
    assert_eq!(
        diagnostics,
        [
            (
                "model.unsupported-format",
                vec!["model".into(), "formatVersion".into()]
            ),
            (
                "model.invalid-identity",
                vec!["model".into(), "name".into()]
            ),
            (
                "model.invalid-profile",
                vec!["model".into(), "profile".into()]
            ),
        ]
    );
}

#[test]
fn scoped_reference_resolution_distinguishes_kind_scope_absence_and_ambiguity() {
    let mut m = model();
    let e = element(&m, "same");
    m.elements.push(e.clone());
    let owner = element_ref(&m, "same");
    let member = MemberReference {
        model_id: m.id.clone(),
        id: MemberId::new("same").unwrap(),
    };
    m.members.push(ModelMember {
        id: member.id.clone(),
        name: "".into(),
        type_id: "field".into(),
        owner: owner.clone(),
        properties: Default::default(),
    });
    assert!(validate_model_structure(&m).valid);
    m.elements.push(e);
    let foreign = ElementReference {
        model_id: ModelId::new("foreign").unwrap(),
        ..owner.clone()
    };
    let at = location(&m);
    for (r, allowed, code) in [
        (
            ModelEntityReference::Element(owner),
            None,
            "model.ambiguous-reference",
        ),
        (
            ModelEntityReference::Element(element_ref(&m, "absent")),
            None,
            "model.missing-reference",
        ),
        (
            ModelEntityReference::Element(foreign),
            None,
            "model.foreign-reference",
        ),
        (
            ModelEntityReference::Member(member.clone()),
            Some(&[EntityKind::Element][..]),
            "model.wrong-reference-kind",
        ),
    ] {
        let d = validate_model_reference(&m, &r, at.clone(), allowed);
        assert_eq!(d.len(), 1);
        assert_eq!(
            (d[0].code, &d[0].location, d[0].severity),
            (code, &at, Severity::Error)
        );
    }
    assert!(
        validate_model_reference(&m, &ModelEntityReference::Member(member), at, None).is_empty()
    );
    let ds = validate_model_structure(&m).diagnostics;
    assert_eq!(
        ds.iter().map(|d| d.code).collect::<Vec<_>>(),
        ["model.duplicate-id", "model.ambiguous-reference"]
    );
    assert_eq!(
        ds[1].location.path,
        vec!["model".into(), "members".into(), 0.into(), "owner".into()]
    );
}

#[test]
fn containment_checks_only_unambiguous_local_edges_and_reports_cycles_last() {
    let mut m = model();
    for (id, parent) in [
        ("entry", "a"),
        ("a", "b"),
        ("b", "a"),
        ("orphan", "missing"),
    ] {
        let mut e = element(&m, id);
        e.container = Container::Element(element_ref(&m, parent));
        m.elements.push(e);
    }
    let ds = validate_model_structure(&m).diagnostics;
    assert_eq!(ds.len(), 2);
    for (d, i, code) in [
        (&ds[0], 3, "model.missing-reference"),
        (&ds[1], 0, "model.containment-cycle"),
    ] {
        assert_eq!(d.code, code);
        assert_eq!(
            d.location.path,
            vec![
                "model".into(),
                "elements".into(),
                i.into(),
                "container".into()
            ]
        );
        assert_eq!(
            d.location.entity,
            Some(ModelEntityReference::Element(element_ref(
                &m,
                m.elements[i].id.as_str()
            )))
        );
    }
    m.elements[2].container = Container::Model(m.id.clone());
    m.elements.pop();
    m.elements.reverse();
    m.elements[0].name = "Renamed".into();
    assert!(validate_model_structure(&m).valid);
}

#[test]
fn tagged_records_preserve_literal_keys_and_report_in_own_key_order() {
    let mut m = model();
    let mut fields = ModelProperties::default();
    for key in ["z", "10", "2", "01", "fields", "x/y"] {
        fields.insert(key, ModelValue::Scalar(Scalar::Number(f64::INFINITY)));
    }
    fields.insert(
        "z",
        ModelValue::Reference(ModelEntityReference::Element(element_ref(&m, "missing"))),
    );
    let mut e = element(&m, "e");
    e.properties
        .insert("a.b", ModelValue::List(vec![ModelValue::Record(fields)]));
    m.elements.push(e);
    let ds = validate_model_structure(&m).diagnostics;
    assert_eq!(ds.len(), 6);
    for (d, key) in ds.iter().zip(["2", "10", "z", "01", "fields", "x/y"]) {
        let mut path = vec![
            "model".into(),
            "elements".into(),
            0.into(),
            "properties".into(),
            "a.b".into(),
            "items".into(),
            0.into(),
            "fields".into(),
            key.into(),
        ];
        if key == "z" {
            path.push("value".into());
            assert_eq!(d.code, "model.missing-reference")
        } else {
            assert_eq!(d.code, "model.invalid-value")
        }
        assert_eq!(d.location.path, path);
    }
    let mut literal = ModelProperties::default();
    literal.insert("kind", ModelValue::Scalar(Scalar::String("member".into())));
    literal.insert("id", ModelValue::Scalar(Scalar::String("missing".into())));
    assert!(validate_model_value(&m, &ModelValue::Record(literal), location(&m)).is_empty());
    assert_ne!(
        PropertyState::Absent,
        PropertyState::Present(ModelValue::Scalar(Scalar::Null))
    );
}

fn layout() -> (ModelDocument, DiagramView) {
    let mut m = model();
    let source = element_ref(&m, "a");
    let destination = element_ref(&m, "b");
    m.elements = vec![element(&m, "a"), element(&m, "b")];
    let rel = RelationshipReference {
        model_id: m.id.clone(),
        id: RelationshipId::new("edge").unwrap(),
    };
    m.relationships.push(ModelRelationship {
        id: rel.id.clone(),
        type_id: "connects".into(),
        source: source.clone(),
        target: destination.clone(),
        properties: Default::default(),
    });
    let view = ViewReference {
        model_id: m.id.clone(),
        id: ViewId::new("view").unwrap(),
    };
    let accessibility = OccurrenceAccessibility {
        label: "Entity".into(),
        description: None,
    };
    let occurrence = |id, target| ElementOccurrence {
        id: ElementOccurrenceId::new(id).unwrap(),
        target,
        bounds: ViewBounds {
            x: 0.,
            y: -10.,
            width: 100.,
            height: 50.,
        },
        overrides: Default::default(),
        accessibility: accessibility.clone(),
    };
    let elements = vec![
        occurrence("first", source.clone()),
        occurrence("other", source),
        occurrence("last", destination),
    ];
    let endpoint = |i: usize| ElementOccurrenceReference {
        view: view.clone(),
        id: elements[i].id.clone(),
    };
    let connector = ConnectorOccurrence {
        id: ConnectorOccurrenceId::new("first").unwrap(),
        target: rel,
        source: endpoint(0),
        destination: endpoint(2),
        waypoints: vec![],
        overrides: Default::default(),
        accessibility,
    };
    let diagram = DiagramView {
        id: view.id,
        model_id: view.model_id,
        name: "view".into(),
        elements,
        connectors: vec![connector],
    };
    (m, diagram)
}

#[test]
fn separate_occurrences_and_views_cannot_delete_semantic_entities() {
    let (m, mut first) = layout();
    let before = m.clone();
    let mut second = first.clone();
    second.id = ViewId::new("second").unwrap();
    second.connectors.clear();
    second.elements[1].bounds.x = 900.;
    assert!(validate_views(&m, &[first.clone(), second]).is_empty());
    first.elements.remove(1);
    assert!(validate_views(&m, std::slice::from_ref(&first)).is_empty());
    first.elements.remove(0);
    let ds = validate_views(&m, &[first]);
    assert_eq!(ds.len(), 1);
    assert_eq!(ds[0].code, "view.invalid-endpoint");
    assert_eq!(
        ds[0].location.path,
        vec!["connectors".into(), 0.into(), "source".into()]
    );
    assert_eq!(m, before);
}

#[test]
fn view_diagnostics_follow_the_occurrence_and_endpoint_order() {
    let (m, mut v) = layout();
    v.elements[0].target = element_ref(&m, "absent");
    v.elements[0].bounds.width = 0.;
    let c = &mut v.connectors[0];
    c.accessibility.label = " ".into();
    c.waypoints.push(ViewPoint { x: f64::NAN, y: 0. });
    c.source.view.model_id = ModelId::new("foreign").unwrap();
    c.destination.id = v.elements[1].id.clone();
    let ds = validate_views(&m, std::slice::from_ref(&v));
    assert_eq!(
        ds.iter().map(|d| d.code).collect::<Vec<_>>(),
        [
            "view.missing-semantic-target",
            "view.invalid-geometry",
            "view.missing-accessible-label",
            "view.invalid-geometry",
            "view.invalid-endpoint",
            "view.endpoint-mismatch"
        ]
    );
    assert_eq!(
        ds[0].semantic_target,
        Some(ModelEntityReference::Element(v.elements[0].target.clone()))
    );
    assert_eq!(
        ds[1].location.path,
        vec!["elements".into(), 0.into(), "bounds".into()]
    );
    assert_eq!(
        ds[3].location.path,
        vec!["connectors".into(), 0.into(), "waypoints".into(), 0.into()]
    );
    assert_eq!(
        ds[4].location.occurrence_id,
        Some(ViewOccurrenceIdentity::Connector(
            v.connectors[0].id.clone()
        ))
    );
    assert_eq!(ds[4].location.view_index, 0);
}

#[test]
fn duplicate_targets_and_occurrences_keep_their_own_scope() {
    let (mut m, mut v) = layout();
    m.elements.push(m.elements[0].clone());
    v.elements[1].id = v.elements[0].id.clone();
    let ds = validate_views(&m, std::slice::from_ref(&v));
    assert_eq!(
        ds.iter().map(|d| d.code).collect::<Vec<_>>(),
        [
            "view.ambiguous-semantic-target",
            "view.duplicate-id",
            "view.ambiguous-semantic-target",
            "view.invalid-endpoint",
        ]
    );
    m.elements.pop();
    v.elements[1].id = ElementOccurrenceId::new("other").unwrap();
    let mut second = v.clone();
    second.model_id = ModelId::new("elsewhere").unwrap();
    second.elements.clear();
    second.connectors.clear();
    let ds = validate_views(&m, &[v, second]);
    assert_eq!(
        ds.iter().map(|d| d.code).collect::<Vec<_>>(),
        ["view.duplicate-id", "view.foreign-model"]
    );
    assert!(
        ds.iter()
            .all(|d| d.location.view_index == 1 && d.location.occurrence_id.is_none())
    );
}
