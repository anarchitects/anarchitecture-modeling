use anarchitects_modeling_core::{ModelProfile, ModelValue, Scalar};
use anarchitects_modeling_metamodel::*;

fn identity(id: &str) -> ModelProfile {
    ModelProfile {
        id: id.into(),
        version: "1".into(),
    }
}
fn pin(id: &str, contract: &str) -> PackReference {
    PackReference {
        id: id.into(),
        version: "1".into(),
        contract_version: contract.into(),
    }
}
fn property(id: &str) -> PropertyDefinition {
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
fn pack(id: &str, contract: &str, dimension: Dimension) -> PackDefinition {
    PackDefinition {
        pin: pin(id, contract),
        display_name: id.into(),
        implementation: Implementation::Scaffold,
        dimensions: vec![dimension],
        requires: vec![],
        conflicts: vec![],
        types: vec![],
        constraints: vec![],
        extensions: vec![],
        additive_profile: None,
    }
}
fn fixture() -> (ProfileDefinition, Vec<PackDefinition>, TypeReference) {
    let mut base = pack("sample:base", "1", Dimension::Method);
    let r = TypeReference {
        pack: base.pin.clone(),
        kind: TypeKind::Element,
        id: "base:item".into(),
    };
    base.types.push(TypeDefinition {
        shape: TypeShape::Element,
        id: r.id.clone(),
        properties: vec![property("base:title")],
        constraints: vec![],
    });
    base.extensions.push(identity("base:note"));
    let mut add = pack("sample:review", "1.1", Dimension::Provenance);
    add.requires.push(base.pin.clone());
    add.additive_profile = Some(AdditiveProfile {
        targets: vec![r.clone()],
        properties: vec![property("review:note")],
    });
    let profile = ProfileDefinition {
        identity: identity("sample:profile"),
        selections: vec![
            Selection {
                dimension: Dimension::Provenance,
                pack: add.pin.clone(),
            },
            Selection {
                dimension: Dimension::Method,
                pack: base.pin.clone(),
            },
        ],
    };
    (profile, vec![base, add], r)
}
fn rejects(p: &ProfileDefinition, r: &[PackDefinition], code: &str, path: &str) {
    let errors = compose_modeling_profile(p, r).unwrap_err();
    assert!(
        errors.iter().any(|e| e.code == code && e.path == path),
        "{errors:?}"
    );
}
fn rule() -> ConstraintDefinition {
    ConstraintDefinition {
        member_reference: None,
        id: "sample:group".into(),
        mandatory: true,
        roles: vec![],
        rule: RuleReference {
            id: "sample:rule".into(),
            version: "1".into(),
            operator: identity("sample:operator"),
        },
    }
}

#[test]
fn additive_resolution_is_deterministic_and_preserves_input_order_and_defaults() {
    let (mut profile, mut packs, r) = fixture();
    let mut nested = property("review:record");
    nested.value = ValueDefinition::List {
        cardinality: Cardinality { min: 0, max: None },
        items: Box::new(ValueDefinition::Record {
            fields: vec![property("r:z"), property("r:a")],
        }),
    };
    let order = ModelValue::List(vec![
        ModelValue::Scalar(Scalar::String("z".into())),
        ModelValue::Scalar(Scalar::String("a".into())),
    ]);
    nested.default_value = Some(order.clone());
    packs[1]
        .additive_profile
        .as_mut()
        .unwrap()
        .properties
        .push(nested);
    packs[1].constraints.push(rule());
    let original = packs.clone();
    let composed = compose_modeling_profile(&profile, &packs).unwrap();
    assert_eq!(packs, original);
    packs.reverse();
    profile.selections.reverse();
    assert_eq!(
        compose_modeling_profile(&profile, &packs).unwrap(),
        composed
    );
    let ty = resolve_type_definition(&composed, &r).unwrap();
    assert_eq!(
        ty.properties
            .iter()
            .map(|p| p.id.as_str())
            .collect::<Vec<_>>(),
        ["base:title", "review:note", "review:record"]
    );
    assert_eq!(
        ty.constraints,
        [ConstraintReference {
            pack: original[1].pin.clone(),
            id: "sample:group".into()
        }]
    );
    let nested = &ty.properties[2];
    let ValueDefinition::List { items, .. } = &nested.value else {
        panic!("list")
    };
    let ValueDefinition::Record { fields } = items.as_ref() else {
        panic!("record")
    };
    assert_eq!(
        [fields[0].id.as_str(), fields[1].id.as_str()],
        ["r:a", "r:z"]
    );
    assert_eq!(nested.default_value, Some(order));
    assert_eq!(composed.packs[0].types[0].properties.len(), 1);
}

#[test]
fn selection_checks_versions_contracts_dimensions_dependencies_and_registration_count() {
    let (p, packs, _) = fixture();
    rejects(
        &p,
        &packs[..1],
        "missing-pack",
        "profile.selections.provenance",
    );
    let mut duplicate = packs.clone();
    duplicate.push(packs[0].clone());
    rejects(
        &p,
        &duplicate,
        "duplicate-pack",
        "profile.selections.method",
    );
    for (version, code) in [
        ("^1", "invalid-definition"),
        ("latest", "invalid-definition"),
        ("1.0", "missing-pack"),
    ] {
        let mut profile = p.clone();
        profile.selections[1].pack.version = version.into();
        rejects(&profile, &packs, code, "profile.selections.method");
    }
    for contract in ["2", "1.2"] {
        let mut profile = p.clone();
        profile.selections[1].pack.contract_version = contract.into();
        rejects(
            &profile,
            &packs,
            "incompatible-contract",
            "profile.selections.method",
        );
    }
    let mut profile = p.clone();
    profile.selections.push(profile.selections[0].clone());
    rejects(
        &profile,
        &packs,
        "incompatible-profile",
        "profile.selections.provenance",
    );
    let mut wrong = packs.clone();
    wrong[1].requires[0].version = "2".into();
    rejects(
        &p,
        &wrong,
        "incompatible-profile",
        "packs.sample:review@1.requires",
    );
    let mut conflict = packs.clone();
    conflict[0].conflicts.push(packs[1].pin.clone());
    rejects(
        &p,
        &conflict,
        "incompatible-profile",
        "packs.sample:base@1.conflicts",
    );
}

#[test]
fn resolution_checks_every_part_of_the_type_reference() {
    let (p, packs, r) = fixture();
    let c = compose_modeling_profile(&p, &packs).unwrap();
    for wrong in [
        TypeReference {
            kind: TypeKind::Member,
            ..r.clone()
        },
        TypeReference {
            id: "base:other".into(),
            ..r.clone()
        },
        TypeReference {
            pack: PackReference {
                version: "2".into(),
                ..r.pack.clone()
            },
            ..r.clone()
        },
        TypeReference {
            pack: PackReference {
                contract_version: "1.2".into(),
                ..r.pack.clone()
            },
            ..r.clone()
        },
        TypeReference {
            pack: packs[1].pin.clone(),
            ..r.clone()
        },
    ] {
        let err = resolve_type_definition(&c, &wrong).unwrap_err();
        assert_eq!(err[0].code, "missing-definition");
        assert_eq!(
            err[0].path,
            format!("types.{}.{}", wrong.kind.as_str(), wrong.id)
        );
    }
}

#[test]
fn no_binding_can_replace_a_property_or_weaken_a_mandatory_constraint() {
    let (p, mut packs, _) = fixture();
    let mut weaker = property("base:title");
    weaker.required = false;
    packs[1]
        .additive_profile
        .as_mut()
        .unwrap()
        .properties
        .push(weaker);
    rejects(
        &p,
        &packs,
        "duplicate-definition",
        "types.element.base:item.properties.base:title",
    );
    packs[1].additive_profile.as_mut().unwrap().properties.pop();
    packs[0].constraints.push(rule());
    packs[1].constraints.push(ConstraintDefinition {
        mandatory: false,
        ..rule()
    });
    rejects(&p, &packs, "duplicate-definition", "constraints");
    let duplicate = packs[0].types[0].clone();
    packs[0].types.push(duplicate);
    rejects(&p, &packs, "duplicate-definition", "types");
}

#[test]
fn cycles_and_undeclared_target_dependencies_reject_the_additive_binding() {
    let (p, mut packs, _) = fixture();
    packs[1].requires.clear();
    rejects(
        &p,
        &packs,
        "incompatible-profile",
        "packs.sample:review@1.additiveProfile.targets.base:item",
    );
    let (p, mut packs, _) = fixture();
    let mut module = pack("sample:library", "1", Dimension::Target);
    let mut profile = p;
    profile.selections.push(Selection {
        dimension: Dimension::Target,
        pack: module.pin.clone(),
    });
    packs[0].requires.push(module.pin.clone());
    module.requires.push(packs[0].pin.clone());
    packs.push(module);
    assert!(compose_modeling_profile(&profile, &packs).is_ok());
    packs[2].requires[0] = packs[1].pin.clone();
    rejects(
        &profile,
        &packs,
        "incompatible-profile",
        "packs.sample:review.requires",
    );
}

#[test]
fn typed_relationships_and_member_roles_resolve_under_their_declared_pins() {
    let (p, mut packs, r) = fixture();
    let member = TypeReference {
        kind: TypeKind::Member,
        id: "base:member".into(),
        ..r.clone()
    };
    packs[0].types.push(TypeDefinition {
        id: member.id.clone(),
        shape: TypeShape::Member {
            owners: vec![r.clone()],
        },
        properties: vec![],
        constraints: vec![],
    });
    let endpoint = EndpointRole {
        role: "base:end".into(),
        types: vec![r.clone()],
    };
    packs[0].types.push(TypeDefinition {
        id: "base:link".into(),
        shape: TypeShape::Relationship {
            endpoint_pairs: vec![EndpointPair {
                source: endpoint.clone(),
                target: endpoint,
            }],
        },
        constraints: vec![],
        properties: vec![],
    });
    let mut constraint = rule();
    constraint.roles.push(MemberRole {
        id: "base:role".into(),
        member_types: vec![member],
        cardinality: Cardinality {
            min: 1,
            max: Some(2),
        },
        distinct: true,
        ordered: true,
    });
    packs[1].constraints.push(constraint);
    let c = compose_modeling_profile(&p, &packs).unwrap();
    assert_eq!(
        resolve_type_definition(
            &c,
            &TypeReference {
                id: "base:link".into(),
                kind: TypeKind::Relationship,
                ..r
            }
        )
        .unwrap(),
        packs[0].types[2]
    );
    packs[1].constraints[0].roles[0].member_types[0]
        .pack
        .version = "2".into();
    rejects(
        &p,
        &packs,
        "missing-definition",
        "packs.sample:review@1.constraints.sample:group.roles.base:role[0]",
    );
}

#[test]
fn registration_borrows_the_opaque_payload_and_never_grants_semantic_coverage() {
    struct UnknownPayload;
    let (p, packs, r) = fixture();
    let c = compose_modeling_profile(&p, &packs).unwrap();
    let mut envelope = ExtensionEnvelope {
        pack: r.pack,
        extension: identity("base:note"),
        payload: UnknownPayload,
    };
    for (version, expected) in [
        ("1", Registration::Supported),
        ("2", Registration::Unsupported),
    ] {
        envelope.extension.version = version.into();
        let support = inspect_extension_support(&envelope, &c);
        assert!(std::ptr::eq(&support.envelope.payload, &envelope.payload));
        assert_eq!(
            support.semantic_validation,
            SemanticValidation::NotPerformed
        );
        assert_eq!(support.status, expected);
    }
    envelope.extension.version = "1".into();
    envelope.pack.contract_version = "1.2".into();
    assert_eq!(
        inspect_extension_support(&envelope, &c).status,
        Registration::Unsupported
    );
}
