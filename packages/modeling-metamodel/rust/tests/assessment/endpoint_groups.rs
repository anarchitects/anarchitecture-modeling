use super::*;

// Keep the mandatory element key in the same model as the relationship binding.
fn paired() -> Fixture {
    let mut f = fixture();
    let model = &mut f.snapshot.model;
    let link = &model.relationships[0];
    let mut target = vec![];
    for id in ["other-tenant", "other-number"] {
        let id = MemberId::new(id).unwrap();
        model.members.push(ModelMember {
            id: id.clone(),
            owner: link.target.clone(),
            ..model.members[0].clone()
        });
        target.push(MemberReference {
            model_id: model.id.clone(),
            id,
        });
    }
    let source = f.snapshot.constraints[0].instance.roles[0]
        .group
        .members
        .clone();
    let rule = RuleReference {
        id: "data:pair".into(),
        version: "1".into(),
        operator: identity(ENDPOINT_MEMBER_GROUPS_OPERATOR.0),
    };
    let definition = ConstraintReference {
        pack: pin(),
        id: "data:pairing".into(),
    };
    let role = |id: &str| MemberRole {
        id: id.into(),
        cardinality: Cardinality {
            min: 1,
            max: Some(2),
        },
        ..f.pack.constraints[0].roles[0].clone()
    };
    f.pack
        .types
        .iter_mut()
        .find(|ty| ty.id == "data:link")
        .unwrap()
        .constraints
        .push(definition.clone());
    f.pack.constraints.push(ConstraintDefinition {
        member_reference: None,
        id: definition.id.clone(),
        mandatory: true,
        roles: vec![role("foundation:source"), role("foundation:target")],
        rule: rule.clone(),
    });
    f.rules.push(RuleRegistration { pack: pin(), rule });
    let group = |role: &str, members| BoundRole {
        role: role.into(),
        group: MemberReferenceGroup { members },
    };
    f.snapshot.constraints.push(ConstraintBinding {
        subject: ModelEntityReference::Relationship(RelationshipReference {
            model_id: model.id.clone(),
            id: link.id.clone(),
        }),
        instance: ConstraintInstance {
            definition,
            roles: vec![
                group("foundation:target", target),
                group("foundation:source", source),
            ],
            parameters: ModelProperties::default(),
        },
    });
    f
}

#[test]
fn exact_endpoints_even_when_another_owner_has_the_same_type() {
    let mut f = paired();
    let history = AssessmentHistory::default();
    assert!(f.assess(&history).allows_strict_candidate());
    let archive = element(&f.snapshot.model, "archive");
    let model = &mut f.snapshot.model;
    model.elements.push(ModelElement {
        id: archive.id.clone(),
        ..model.elements[1].clone()
    });
    model.members[3].owner = archive;
    let result = f.assess(&history);
    assert!(!result.allows_strict_candidate());
    let [error] = result.semantics.diagnostics.as_slice() else {
        panic!("{result:?}")
    };
    assert_eq!(error.code, "validation.member-owner");
    assert_eq!(
        error.location.entity.as_ref(),
        Some(&f.snapshot.constraints[1].subject)
    );
    assert_eq!(
        error.location.path,
        vec![
            "constraints".into(),
            1.into(),
            "instance".into(),
            "roles".into(),
            0.into(),
            "group".into(),
            "members".into(),
            1.into()
        ]
    );
    assert_eq!(
        error.provenance.as_ref().unwrap().rule.as_ref(),
        Some(&f.rules[1].rule)
    );
}

#[test]
fn registration_and_order_are_required_even_for_equal_groups() {
    let mut f = paired();
    let history = AssessmentHistory::default();
    f.pack.constraints[1].roles[0].ordered = false;
    let report = f.assess(&history);
    assert_eq!(report.status, AssessmentStatus::Invalid);
    assert_eq!(
        report.semantics.diagnostics[0].code,
        "validation.endpoint-roles"
    );
    f.pack.constraints[1].roles[0].ordered = true;
    f.rules.pop();
    let report = f.assess(&history);
    assert_eq!(report.status, AssessmentStatus::Unsupported);
    assert_eq!(report.semantics.semantics, SemanticCoverage::Partial);
    assert_eq!(
        report.semantics.diagnostics[0].code,
        "validation.unsupported-rule"
    );
}

#[test]
fn endpoint_operator_cannot_replace_the_single_owner_rule() {
    let mut f = fixture();
    let operator = identity(ENDPOINT_MEMBER_GROUPS_OPERATOR.0);
    f.pack.constraints[0].rule.operator = operator.clone();
    f.rules[0].rule.operator = operator;
    let history = AssessmentHistory::default();
    let report = f.assess(&history);
    assert_eq!(report.status, AssessmentStatus::Invalid);
    assert_eq!(
        report.semantics.diagnostics[0].code,
        "validation.rule-subject"
    );
}

fn selected_target() -> Fixture {
    let mut f = paired();
    let mut target = f.snapshot.constraints[0].clone();
    target.subject =
        ModelEntityReference::Element(f.snapshot.model.relationships[0].target.clone());
    target.instance.roles[0].group = f.snapshot.constraints[1].instance.roles[0].group.clone();
    f.pack.types[1]
        .constraints
        .push(target.instance.definition.clone());
    f.snapshot.constraints.push(target);
    f.pack.constraints[1].rule.operator = identity(TARGET_MEMBER_GROUP_OPERATOR.0);
    f.rules[1].rule = f.pack.constraints[1].rule.clone();
    let params = &mut f.snapshot.constraints[1].instance.parameters;
    for (name, value) in [
        ("foundation:targetConstraint", "data:key"),
        ("foundation:targetRole", "data:columns"),
    ] {
        params.insert(name, ModelValue::Scalar(Scalar::String(value.into())));
    }
    f
}

#[test]
fn target_group_matches_the_exact_sequence_by_reference() {
    let mut f = selected_target();
    let history = AssessmentHistory::default();
    assert!(f.assess(&history).allows_strict_candidate());
    // Reordering the named roles is immaterial. Reordering the members is not.
    f.snapshot.constraints[1].instance.roles.reverse();
    assert!(f.assess(&history).allows_strict_candidate());
    f.snapshot.constraints[1].instance.roles[1]
        .group
        .members
        .reverse();
    let result = f.assess(&history);
    assert_eq!(result.status, AssessmentStatus::Invalid);
    let error = &result.semantics.diagnostics[0];
    assert_eq!(error.code, "validation.target-group");
    assert_eq!(
        error.provenance.as_ref().unwrap().rule.as_ref(),
        Some(&f.rules[1].rule)
    );
    assert_eq!(
        error.location.entity.as_ref(),
        Some(&f.snapshot.constraints[1].subject)
    );
}

#[test]
fn target_group_requires_an_unambiguous_ordered_binding_and_exact_parameters() {
    let history = AssessmentHistory::default();
    for change in [
        |f: &mut Fixture| {
            f.snapshot.constraints.pop();
        },
        |f: &mut Fixture| {
            f.snapshot
                .constraints
                .push(f.snapshot.constraints[2].clone());
        },
        |f: &mut Fixture| f.pack.constraints[0].roles[0].ordered = false,
        |f: &mut Fixture| f.pack.constraints[0].roles[0].distinct = false,
        |f: &mut Fixture| {
            f.snapshot.constraints[1].instance.parameters = ModelProperties::default()
        },
        |f: &mut Fixture| {
            f.snapshot.constraints[1].instance.parameters.insert(
                "foundation:targetConstraint",
                ModelValue::Scalar(Scalar::String("data:other".into())),
            );
        },
        |f: &mut Fixture| {
            f.snapshot.constraints[1].instance.parameters.insert(
                "foundation:targetRole",
                ModelValue::Scalar(Scalar::Boolean(true)),
            );
        },
        |f: &mut Fixture| {
            f.snapshot.constraints[1]
                .instance
                .parameters
                .insert("data:extra", ModelValue::Scalar(Scalar::Null));
        },
    ] {
        let mut f = selected_target();
        change(&mut f);
        let result = f.assess(&history);
        assert_eq!(result.status, AssessmentStatus::Invalid);
        assert!(
            result
                .semantics
                .diagnostics
                .iter()
                .any(|d| d.code == "validation.target-selection"),
            "{result:?}"
        );
    }
}

#[test]
fn target_group_requires_pairwise_type_identity_even_when_both_types_are_allowed() {
    let mut f = selected_target();
    let mut extra = f.pack.types[2].clone();
    extra.id = "data:other-field".into();
    f.snapshot.model.members[0].type_id = extra.id.clone();
    for def in &mut f.pack.constraints {
        for role in &mut def.roles {
            role.member_types
                .push(type_ref(TypeKind::Member, &extra.id));
        }
    }
    f.pack.types.push(extra);
    let history = AssessmentHistory::default();
    let result = f.assess(&history);
    let [error] = result.semantics.diagnostics.as_slice() else {
        panic!("{result:?}")
    };
    assert_eq!(error.code, "validation.paired-member-type");
    assert_eq!(error.location.path.last(), Some(&0.into()));
    f.snapshot.model.members[2].type_id = "data:other-field".into();
    assert!(f.assess(&history).allows_strict_candidate());
    f.rules.pop();
    assert_eq!(f.assess(&history).status, AssessmentStatus::Unsupported);
}

fn fixed_target() -> Fixture {
    let mut f = selected_target();
    let mut other = f.pack.types[2].clone();
    other.id = "data:other-field".into();
    let source = type_ref(TypeKind::Member, &other.id);
    f.pack.types.push(other);
    f.pack.constraints[0].roles[0]
        .member_types
        .push(source.clone());
    let pairs = &mut f.pack.constraints[1];
    pairs.rule.operator = identity(FIXED_TARGET_MEMBER_GROUP_OPERATOR.0);
    pairs.roles[0].member_types = vec![source];
    f.rules[1].rule = pairs.rule.clone();
    for m in &mut f.snapshot.model.members[..2] {
        m.type_id = "data:other-field".into();
    }
    f
}

#[test]
fn fixed_pair_checks_every_position_and_retains_target_selection() {
    let history = AssessmentHistory::default();
    let mut f = fixed_target();
    assert!(f.assess(&history).allows_strict_candidate());
    f.snapshot.model.members[1].type_id = "data:field".into();
    let report = f.assess(&history);
    assert_eq!(report.status, AssessmentStatus::Invalid);
    assert_eq!(
        report.semantics.diagnostics[0].code,
        "validation.member-type"
    );
    assert_eq!(
        report.semantics.diagnostics[0].location.path.last(),
        Some(&1.into())
    );
    let mut f = fixed_target();
    f.snapshot.constraints[1].instance.roles[0]
        .group
        .members
        .reverse();
    let report = f.assess(&history);
    assert_eq!(
        report.semantics.diagnostics[0].code,
        "validation.target-group"
    );
    let mut f = fixed_target();
    f.snapshot.constraints[1].instance.roles[1]
        .group
        .members
        .pop();
    let report = f.assess(&history);
    assert_eq!(
        report.semantics.diagnostics[0].code,
        "validation.endpoint-group-length"
    );
}

#[test]
fn fixed_pair_needs_one_declared_type_per_role_and_exact_registration() {
    for index in 0..2 {
        let mut f = fixed_target();
        f.pack.constraints[1].roles[index].member_types =
            f.pack.constraints[0].roles[0].member_types.clone();
        let errors = compose_modeling_profile(&f.snapshot.profile, &[f.pack]).unwrap_err();
        assert_eq!(errors[0].code, "invalid-definition");
    }
    let history = AssessmentHistory::default();
    let mut f = fixed_target();
    f.rules[1].rule.operator.version = "2".into();
    assert_eq!(f.assess(&history).status, AssessmentStatus::Unsupported);
    f.pack.constraints[1].rule = f.rules[1].rule.clone();
    assert_eq!(f.assess(&history).status, AssessmentStatus::Unsupported);
}
