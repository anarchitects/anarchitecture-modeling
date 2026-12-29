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
