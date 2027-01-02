use anarchitects_modeling_core::*;
use anarchitects_modeling_metamodel::*;
use std::collections::BTreeMap;

fn identity(id: &str) -> ModelProfile {
    ModelProfile {
        id: id.into(),
        version: "1".into(),
    }
}
fn pin() -> PackReference {
    PackReference {
        id: "example".into(),
        version: "1".into(),
        contract_version: "1".into(),
    }
}
fn element(model: &ModelDocument, id: &str) -> ElementReference {
    ElementReference {
        model_id: model.id.clone(),
        id: ElementId::new(id).unwrap(),
    }
}
fn type_ref(kind: TypeKind, id: &str) -> TypeReference {
    TypeReference {
        pack: pin(),
        kind,
        id: id.into(),
    }
}
fn scalar(id: &str) -> PropertyDefinition {
    PropertyDefinition {
        id: id.into(),
        required: true,
        value: ValueDefinition::Scalar {
            value_type: ScalarType::String,
            permitted_values: None,
        },
        default_value: None,
        external_reference: None,
    }
}
struct Fixture {
    snapshot: DocumentSnapshot<String>,
    pack: PackDefinition,
    rules: Vec<RuleRegistration>,
    notations: Vec<NotationDefinition>,
    theme: HostTheme,
}
impl Fixture {
    fn assess(&self, history: &AssessmentHistory) -> DocumentAssessment<'_, String> {
        assess_document(
            &self.snapshot,
            history,
            &AssessmentContext {
                packs: std::slice::from_ref(&self.pack),
                validation_rules: &self.rules,
                notations: &self.notations,
                theme: &self.theme,
            },
        )
    }
}
fn fixture() -> Fixture {
    let mut model = ModelDocument::new("one", "Catalog", identity("catalog")).unwrap();
    let table = element(&model, "table");
    let other = element(&model, "other");
    let source = type_ref(TypeKind::Element, "data:table");
    let target = type_ref(TypeKind::Element, "data:other");
    let field_type = type_ref(TypeKind::Member, "data:field");
    let constraint = ConstraintReference {
        pack: pin(),
        id: "data:key".into(),
    };
    let rule = RuleReference {
        id: "data:ordered-key".into(),
        version: "1".into(),
        operator: identity("foundation:member-group"),
    };
    let role = MemberRole {
        id: "data:columns".into(),
        member_types: vec![field_type.clone()],
        cardinality: Cardinality {
            min: 2,
            max: Some(2),
        },
        ordered: true,
        distinct: true,
    };
    let end = |r: TypeReference| EndpointRole {
        role: "data:end".into(),
        types: vec![r],
    };
    let types = vec![
        TypeDefinition {
            id: source.id.clone(),
            shape: TypeShape::Element,
            properties: vec![scalar("data:title")],
            constraints: vec![constraint.clone()],
        },
        TypeDefinition {
            id: target.id.clone(),
            shape: TypeShape::Element,
            properties: vec![],
            constraints: vec![],
        },
        TypeDefinition {
            id: field_type.id,
            shape: TypeShape::Member {
                owners: vec![source.clone(), target.clone()],
            },
            properties: vec![],
            constraints: vec![],
        },
        TypeDefinition {
            id: "data:link".into(),
            shape: TypeShape::Relationship {
                endpoint_pairs: vec![EndpointPair {
                    source: end(source.clone()),
                    target: end(target.clone()),
                }],
            },
            properties: vec![],
            constraints: vec![],
        },
    ];
    let pack = PackDefinition {
        pin: pin(),
        display_name: "Example".into(),
        implementation: Implementation::Scaffold,
        dimensions: vec![Dimension::Method],
        requires: vec![],
        conflicts: vec![],
        types,
        constraints: vec![ConstraintDefinition {
            member_reference: None,
            id: constraint.id.clone(),
            mandatory: true,
            roles: vec![role],
            rule: rule.clone(),
        }],
        extensions: vec![identity("data:note")],
        additive_profile: None,
    };
    for (r, ty) in [(&table, source), (&other, target)] {
        model.elements.push(ModelElement {
            id: r.id.clone(),
            type_id: ty.id,
            name: r.id.as_str().into(),
            container: Container::Model(model.id.clone()),
            properties: ModelProperties::default(),
        });
    }
    model.elements[0].properties.insert(
        "data:title",
        ModelValue::Scalar(Scalar::String("original".into())),
    );
    let mut members = vec![];
    for id in ["tenant", "number"] {
        let id = MemberId::new(id).unwrap();
        members.push(MemberReference {
            model_id: model.id.clone(),
            id: id.clone(),
        });
        model.members.push(ModelMember {
            id,
            type_id: "data:field".into(),
            name: "Column".into(),
            owner: table.clone(),
            properties: ModelProperties::default(),
        });
    }
    model.relationships.push(ModelRelationship {
        id: RelationshipId::new("link").unwrap(),
        type_id: "data:link".into(),
        source: table.clone(),
        target: other,
        properties: ModelProperties::default(),
    });
    let binding = ConstraintBinding {
        subject: ModelEntityReference::Element(table),
        instance: ConstraintInstance {
            definition: constraint,
            roles: vec![BoundRole {
                role: "data:columns".into(),
                group: MemberReferenceGroup { members },
            }],
            parameters: ModelProperties::default(),
        },
    };
    Fixture {
        snapshot: DocumentSnapshot {
            profile: ProfileDefinition {
                identity: model.profile.clone(),
                selections: vec![Selection {
                    dimension: Dimension::Method,
                    pack: pin(),
                }],
            },
            model,
            constraints: vec![binding],
            extensions: vec![],
            views: vec![],
            notation_bindings: vec![],
        },
        pack,
        rules: vec![RuleRegistration { pack: pin(), rule }],
        notations: vec![],
        theme: HostTheme {
            id: "host".into(),
            tokens: BTreeMap::new(),
        },
    }
}
#[test]
fn full_partial_and_invalid_coverage_are_distinct_and_repeatable() {
    let mut f = fixture();
    let history = AssessmentHistory::default();
    let snapshot = f.snapshot.clone();
    let report = f.assess(&history);
    assert_eq!(report, f.assess(&history));
    assert_eq!(f.snapshot, snapshot);
    assert_eq!(report.semantics.semantics, SemanticCoverage::Complete);
    assert!(report.allows_strict_candidate());
    f.snapshot.extensions.push(ExtensionEnvelope {
        pack: pin(),
        extension: identity("data:note"),
        payload: "opaque".into(),
    });
    f.rules.clear();
    let partial = f.assess(&history);
    assert_eq!(partial.status, AssessmentStatus::Unsupported);
    assert_eq!(partial.semantics.semantics, SemanticCoverage::Partial);
    assert!(!partial.allows_strict_candidate());
    assert_eq!(partial.semantics.extensions[0].envelope.payload, "opaque");
    let codes: Vec<_> = partial
        .semantics
        .diagnostics
        .iter()
        .map(|d| (&*d.code, d.severity))
        .collect();
    assert_eq!(
        codes,
        [
            ("validation.unvalidated-extension", Severity::Warning),
            ("validation.unsupported-rule", Severity::Warning)
        ]
    );
    f.snapshot.model.members.pop();
    let invalid = f.assess(&history);
    assert_eq!(invalid.status, AssessmentStatus::Invalid);
    assert_eq!(invalid.semantics.structure, StructureStatus::Invalid);
    assert_eq!(invalid.semantics.semantics, SemanticCoverage::NotRun);
    let dangling = &invalid.semantics.diagnostics[0];
    assert_eq!(dangling.code, "model.missing-reference");
    assert_eq!(
        dangling.location.path,
        vec![
            "constraints".into(),
            0.into(),
            "instance".into(),
            "roles".into(),
            0.into(),
            "group".into(),
            "members".into(),
            1.into()
        ]
    );
    assert_eq!(
        dangling
            .provenance
            .as_ref()
            .unwrap()
            .constraint
            .as_ref()
            .unwrap()
            .id,
        "data:key"
    );
    assert!(!invalid.allows_strict_candidate());
}

#[test]
fn diagnostics_follow_entity_and_constraint_order_with_field_and_role_locations() {
    let mut f = fixture();
    let history = AssessmentHistory::default();
    f.snapshot.model.elements[0].properties = ModelProperties::default();
    f.snapshot.model.elements[0]
        .properties
        .insert("wrong.key", ModelValue::Scalar(Scalar::Null));
    f.snapshot.model.relationships[0].target = f.snapshot.model.relationships[0].source.clone();
    f.snapshot.model.members[1].owner = element(&f.snapshot.model, "other");
    let report = f.assess(&history);
    let ds = &report.semantics.diagnostics;
    assert_eq!(
        ds.iter().map(|d| d.code.as_str()).collect::<Vec<_>>(),
        [
            "validation.required-property",
            "validation.unsupported-property",
            "validation.endpoint-pair",
            "validation.member-owner"
        ]
    );
    assert_eq!(
        ds[1].location.path,
        vec![
            "model".into(),
            "elements".into(),
            0.into(),
            "properties".into(),
            "wrong.key".into()
        ]
    );
    assert_eq!(ds[3].location.path.last(), Some(&1.into()));
    assert_eq!(
        ds[3].provenance.as_ref().unwrap().rule.as_ref().unwrap().id,
        "data:ordered-key"
    );
    assert_eq!(report, f.assess(&history));
    assert!(!report.allows_strict_candidate());
}

fn table_notation() -> NotationDefinition {
    let reference = NotationReference {
        pack: pin(),
        id: "data:box".into(),
        version: "1".into(),
    };
    NotationDefinition {
        reference,
        target_type: type_ref(TypeKind::Element, "data:table"),
        defaults: PresentationOverrides {
            shape: Some("box".into()),
            fill_token: Some("fill".into()),
            stroke_token: Some("ink".into()),
            text_token: Some("ink".into()),
            ..Default::default()
        },
        allowed_overrides: BTreeMap::from([(PresentationKey::FillToken, vec!["highlight".into()])]),
        accessibility: NotationAccessibility {
            label_required: true,
            non_color_cue_required: true,
            minimum_text_contrast: 4.5,
            minimum_graphic_contrast: 3.0,
        },
    }
}

#[test]
fn registry_checks_unused_definitions_and_all_permitted_theme_tokens_without_a_view() {
    let f = fixture();
    let composition = compose_modeling_profile(&f.snapshot.profile, &[f.pack]).unwrap();
    let mut defs = vec![table_notation()];
    assert_eq!(validate_notation_registry(&composition, &[], None), Ok(()));
    assert_eq!(
        validate_notation_registry(&composition, &defs, None),
        Ok(())
    );
    let mut theme = HostTheme {
        id: "host".into(),
        tokens: BTreeMap::from([
            ("fill".into(), "white".into()),
            ("ink".into(), "black".into()),
        ]),
    };
    let errors = validate_notation_registry(&composition, &defs, Some(&theme)).unwrap_err();
    assert_eq!(errors.len(), 1);
    assert_eq!(errors[0].code, "notation.missing-theme-token");
    assert_eq!(errors[0].notation, defs[0].reference);
    assert_eq!(
        errors[0].path,
        vec![
            "registry".into(),
            0.into(),
            "allowedOverrides".into(),
            "fillToken".into(),
            0.into()
        ]
    );
    theme.tokens.insert("highlight".into(), "orange".into());
    assert_eq!(
        validate_notation_registry(&composition, &defs, Some(&theme)),
        Ok(())
    );

    defs.push(table_notation());
    let errors = validate_notation_registry(&composition, &defs, None).unwrap_err();
    assert_eq!(errors[0].code, "notation.duplicate-definition");
    assert_eq!(
        errors[0].path,
        vec!["registry".into(), 1.into(), "reference".into()]
    );
    defs[1].reference.version = "2".into();
    assert_eq!(
        validate_notation_registry(&composition, &defs, None),
        Ok(())
    );
    defs[1].target_type.kind = TypeKind::Member;
    let errors = validate_notation_registry(&composition, &defs, None).unwrap_err();
    assert_eq!(errors[0].code, "notation.incompatible-type");
    assert_eq!(errors[0].notation, defs[1].reference);
}

fn add_view(f: &mut Fixture) {
    let target = element(&f.snapshot.model, "table");
    let view = ViewReference {
        id: ViewId::new("overview").unwrap(),
        model_id: target.model_id.clone(),
    };
    let id = ElementOccurrenceId::new("table here").unwrap();
    let notation = table_notation();
    let reference = notation.reference.clone();
    f.notations.push(notation);
    f.theme.tokens = BTreeMap::from([
        ("highlight".into(), "orange".into()),
        ("ink".into(), "black".into()),
    ]);
    f.snapshot
        .notation_bindings
        .push(OccurrenceNotationBinding {
            view: view.clone(),
            occurrence: ViewOccurrenceIdentity::Element(id.clone()),
            notation: reference,
        });
    f.snapshot.views.push(DiagramView {
        id: view.id,
        model_id: view.model_id,
        name: "Overview".into(),
        connectors: vec![],
        elements: vec![ElementOccurrence {
            id,
            target,
            bounds: ViewBounds {
                x: 0.,
                y: 0.,
                width: 1.,
                height: 1.,
            },
            overrides: PresentationOverrides {
                fill_token: Some("highlight".into()),
                ..Default::default()
            },
            accessibility: OccurrenceAccessibility {
                label: "Table".into(),
                description: None,
            },
        }],
    });
}
#[test]
fn occurrence_notation_retains_semantic_target_theme_and_separate_view_location() {
    let mut f = fixture();
    add_view(&mut f);
    let history = AssessmentHistory::default();
    let report = f.assess(&history);
    assert!(report.allows_strict_candidate());
    let resolved = report.notation[0].result.as_ref().unwrap();
    assert_eq!(resolved.token_values["highlight"], "orange");
    assert_eq!(
        resolved.validated.accessibility_assessment,
        AccessibilityAssessment::PendingHostVerification
    );
    f.theme.tokens.clear();
    let no_theme = f.assess(&history);
    assert_eq!(no_theme.notation[0].result.as_ref().unwrap_err().len(), 3);
    f.snapshot.views[0].elements[0].overrides.shape = Some("unknown".into());
    let report = f.assess(&history);
    let err = &report.notation[0].result.as_ref().unwrap_err()[0];
    assert_eq!(report.semantics.status, AssessmentStatus::Valid);
    assert_eq!(err.code, "notation.forbidden-override");
    assert_eq!(err.location.view_id, f.snapshot.views[0].id);
    assert_eq!(
        err.location.path,
        vec![
            "elements".into(),
            0.into(),
            "overrides".into(),
            "shape".into()
        ]
    );
    assert_eq!(
        err.semantic_target,
        Some(ModelEntityReference::Element(element(
            &f.snapshot.model,
            "table"
        )))
    );
    assert!(!report.allows_strict_candidate());
    f.snapshot.notation_bindings[0].occurrence =
        ViewOccurrenceIdentity::Element(ElementOccurrenceId::new("absent").unwrap());
    let report = f.assess(&history);
    assert_eq!(
        report
            .diagnostics
            .iter()
            .map(|d| (d.code, d.location.section))
            .collect::<Vec<_>>(),
        [
            ("document.notation-coverage", DocumentSection::Views),
            (
                "document.dangling-notation",
                DocumentSection::NotationBindings
            )
        ]
    );
}

#[test]
fn strict_assessment_checks_receipt_chain_and_refuses_unchecked_lifecycle() {
    let f = fixture();
    let revision = |id: &str| ModelRevision::new(id).unwrap();
    let header = ReceiptHeader {
        id: "edit".into(),
        model_id: f.snapshot.model.id.clone(),
        actor: "author".into(),
        source_id: "tool".into(),
        source_revision: "1".into(),
        expected_revision: revision("before"),
        next_revision: f.snapshot.model.revision.clone(),
        before_revision: revision("before"),
        after_revision: f.snapshot.model.revision.clone(),
    };
    let mut h = AssessmentHistory {
        commands: vec![AssessmentReceipt::AuthoredEdit(header.clone())],
        has_generated_metadata: false,
    };
    assert!(f.assess(&h).allows_strict_candidate());
    h.commands[0] = AssessmentReceipt::RequiresReplay(header.clone());
    let unchecked = f.assess(&h);
    assert_eq!(unchecked.lifecycle, LifecycleStatus::NotChecked);
    assert_eq!(unchecked.status, AssessmentStatus::Unsupported);
    assert!(!unchecked.allows_strict_candidate());
    h.commands
        .push(AssessmentReceipt::AuthoredEdit(ReceiptHeader {
            after_revision: revision("wrong"),
            ..header
        }));
    let invalid = f.assess(&h);
    assert_eq!(invalid.lifecycle, LifecycleStatus::Invalid);
    assert_eq!(
        invalid
            .diagnostics
            .iter()
            .map(|d| d.code)
            .collect::<Vec<_>>(),
        [
            "document.invalid-receipt",
            "document.receipt-chain",
            "document.receipt-head"
        ]
    );
}

#[test]
fn additive_fields_report_the_declaring_pack_and_check_unused_nested_defaults() {
    let mut f = fixture();
    let mut add = f.pack.clone();
    add.pin = PackReference {
        id: "audit:notes".into(),
        version: "1".into(),
        contract_version: "1.1".into(),
    };
    add.dimensions = vec![Dimension::Provenance];
    add.requires = vec![pin()];
    add.types.clear();
    add.constraints.clear();
    add.extensions.clear();
    let mut nested = scalar("audit:description");
    nested.default_value = Some(ModelValue::Scalar(Scalar::Boolean(false)));
    let mut property = scalar("audit:entries");
    property.value = ValueDefinition::List {
        cardinality: Cardinality {
            min: 1,
            max: Some(1),
        },
        items: Box::new(ValueDefinition::Record {
            fields: vec![nested],
        }),
    };
    add.additive_profile = Some(AdditiveProfile {
        targets: vec![type_ref(TypeKind::Element, "data:table")],
        properties: vec![property],
    });
    f.snapshot.profile.selections.push(Selection {
        dimension: Dimension::Provenance,
        pack: add.pin.clone(),
    });
    f.snapshot.model.elements[0]
        .properties
        .insert("audit:entries", ModelValue::List(vec![]));
    let packs = [f.pack.clone(), add.clone()];
    let context = AssessmentContext {
        packs: &packs,
        validation_rules: &f.rules,
        theme: &f.theme,
        notations: &[],
    };
    let report = assess_document(&f.snapshot, &AssessmentHistory::default(), &context);
    let diagnostics = &report.semantics.diagnostics;
    assert_eq!(
        diagnostics
            .iter()
            .map(|d| d.code.as_str())
            .collect::<Vec<_>>(),
        ["validation.scalar-value", "validation.cardinality"]
    );
    assert_eq!(
        diagnostics[0].location.path,
        vec![
            "definitions".into(),
            "example".into(),
            "element".into(),
            "data:table".into(),
            "properties".into(),
            "audit:entries".into(),
            "fields".into(),
            "audit:description".into(),
            "defaultValue".into()
        ]
    );
    assert!(
        diagnostics
            .iter()
            .all(|d| d.provenance.as_ref().unwrap().pack == add.pin)
    );
    assert!(!report.allows_strict_candidate());
}

#[test]
fn supplied_evidence_verifies_only_this_assessment_and_preserves_the_observation() {
    let mut f = fixture();
    f.pack.pin.contract_version = "1.2".into();
    // Use the independent type in a minimal pack so every definition refers to this exact pin.
    f.pack.types = vec![TypeDefinition {
        id: "data:table".into(),
        shape: TypeShape::Element,
        constraints: vec![],
        properties: vec![external_reference_property("data:asset", true)],
    }];
    f.pack.constraints.clear();
    f.snapshot.profile.selections[0].pack = f.pack.pin.clone();
    f.snapshot.constraints.clear();
    let model = &mut f.snapshot.model;
    model.elements.truncate(1);
    model.members.clear();
    model.relationships.clear();
    let mut fields = ModelProperties::default();
    for (key, value) in [
        ("ref:encoding", "foundation:external-reference/1"),
        ("ref:authority", "asset:inventory"),
        ("ref:id", "001"),
        ("ref:source", "data:import"),
    ] {
        fields.insert(key, ModelValue::Scalar(Scalar::String(value.into())));
    }
    let properties = &mut model.elements[0].properties;
    *properties = ModelProperties::default();
    properties.insert("data:asset", ModelValue::Record(fields));
    let observation = ExternalReferenceObservation {
        authority: "asset:inventory".into(),
        id: "001".into(),
        issuer: "host".into(),
        observed_at: EvidenceTime::new(0).unwrap(),
        outcome: ObservationOutcome::Found(ExternalReferenceTarget {
            authority: "asset:inventory".into(),
            id: "001".into(),
            kind: Some("asset:table".into()),
            type_id: None,
            revision: Some("observed-only".into()),
        }),
    };
    let max = EvidenceTime::new((1 << 53) - 1).unwrap();
    assert!(EvidenceTime::new(1 << 53).is_none());
    let evidence = ExternalEvidence::V1(ExternalEvidenceContext {
        as_of: max,
        policies: vec![ExternalAuthorityPolicy {
            authority: observation.authority.clone(),
            issuer: observation.issuer.clone(),
            max_age: max,
        }],
        observations: vec![observation.clone()],
    });
    let ctx = AssessmentContext {
        packs: std::slice::from_ref(&f.pack),
        validation_rules: &[],
        notations: &[],
        theme: &f.theme,
    };
    let history = AssessmentHistory::default();
    let assess = || assess_document_with_evidence(&f.snapshot, &history, &ctx, Some(&evidence));
    let checked = assess();
    assert!(checked.allows_strict_candidate(), "{checked:?}");
    assert_eq!(checked, assess());
    let reference = &checked.semantics.external_references[0];
    assert_eq!(reference.pack, f.pack.pin);
    assert_eq!(
        reference.outcome,
        ExternalReferenceOutcome::Verified {
            observation: Box::new(observation)
        }
    );
    let input = ModelValidationInput {
        model: &f.snapshot.model,
        profile: &f.snapshot.profile,
        registry: ctx.packs,
        constraints: &[],
        extensions: &f.snapshot.extensions,
        rules: &[],
    };
    assert_eq!(
        validate_model_with_evidence(&input, Some(&evidence)),
        checked.semantics
    );
    let absent = assess_document(&f.snapshot, &history, &ctx);
    assert!(!absent.allows_strict_candidate());
    assert_eq!(absent.semantics, validate_model(&input));
    assert_eq!(
        absent.semantics.external_references[0].outcome,
        ExternalReferenceOutcome::MissingContext
    );
}

#[path = "assessment/edits.rs"]
mod edits;

#[test]
fn codec_bounds_total_entities_and_occurrences_across_collections() {
    let mut f = fixture();
    add_view(&mut f);
    let mut second_view = f.snapshot.views[0].clone();
    second_view.id = ViewId::new("other view").unwrap();
    let mut binding = f.snapshot.notation_bindings[0].clone();
    binding.view.id = second_view.id.clone();
    f.snapshot.views.push(second_view);
    f.snapshot.notation_bindings.push(binding);
    let snapshot = f.snapshot;
    let ctx = AssessmentContext {
        packs: std::slice::from_ref(&f.pack),
        validation_rules: &f.rules,
        notations: &f.notations,
        theme: &f.theme,
    };
    let m = &snapshot.model;
    let limits = DocumentCodecLimits {
        max_entities: m.elements.len() + m.relationships.len() + m.members.len(),
        max_occurrences: 2,
        ..Default::default()
    };
    let checkpoint = DocumentCheckpoint {
        snapshot: DocumentSnapshot {
            model: snapshot.model,
            profile: snapshot.profile,
            views: snapshot.views,
            constraints: snapshot.constraints,
            extensions: vec![],
            notation_bindings: snapshot.notation_bindings,
        },
        commands: vec![],
        applied: vec![],
        baselines: vec![],
    };
    let encoded = encode_document(&checkpoint, &ctx, None, limits).unwrap();
    assert_eq!(
        decode_document(&encoded.bytes, &ctx, None, limits)
            .result
            .unwrap()
            .checkpoint,
        checkpoint
    );
    for (below, section) in [
        (
            DocumentCodecLimits {
                max_entities: limits.max_entities - 1,
                ..limits
            },
            "model",
        ),
        (
            DocumentCodecLimits {
                max_occurrences: 1,
                ..limits
            },
            "views",
        ),
    ] {
        for failure in [
            encode_document(&checkpoint, &ctx, None, below).unwrap_err(),
            decode_document(&encoded.bytes, &ctx, None, below)
                .result
                .unwrap_err(),
        ] {
            assert_eq!(failure.reason, CodecFailureReason::ResourceLimit);
            assert_eq!(
                failure.path,
                [
                    PathSegment::from("checkpoint"),
                    "snapshot".into(),
                    section.into()
                ]
            );
        }
    }
}

#[path = "assessment/comparison.rs"]
mod comparison;

#[path = "assessment/endpoint_groups.rs"]
mod endpoint_groups;
