use super::*;
use std::slice::from_ref;

fn input(f: &Fixture) -> SemanticComparisonInput<'_, String> {
    SemanticComparisonInput {
        snapshot: &f.snapshot,
        packs: from_ref(&f.pack),
        rules: &f.rules,
        external_evidence: None,
        unclassified: &[],
    }
}
fn compare(left: &Fixture, right: &Fixture) -> SemanticComparisonResult {
    compare_document_snapshots(
        SEMANTIC_COMPARISON_CONTRACT_VERSION,
        SEMANTIC_MODEL_SCOPE,
        &input(left),
        &input(right),
    )
}

#[test]
fn match_identity_preserve_order_and_detach_the_report() {
    let before = fixture();
    let mut after = fixture();
    after.snapshot.model.elements.reverse();
    after.snapshot.model.members.reverse();
    after.snapshot.model.revision = ModelRevision::new("after").unwrap();
    after.pack.types.reverse();
    add_view(&mut after);
    let unchanged = compare(&before, &after);
    assert_eq!(unchanged.status, ComparisonStatus::Equivalent);
    assert_eq!(unchanged.coverage.status, SemanticCoverage::Complete);
    assert_eq!(unchanged.after.revision, after.snapshot.model.revision);
    assert_ne!(unchanged.before.revision, unchanged.after.revision);
    after.snapshot.model.members[0].name = "Renamed".into();
    after.snapshot.constraints[0].instance.roles[0]
        .group
        .members
        .reverse();
    let original = (
        before.snapshot.clone(),
        after.snapshot.clone(),
        after.pack.clone(),
        after.rules.clone(),
    );
    let mut report = compare(&before, &after);
    assert_eq!(report, compare(&before, &after));
    assert_eq!(report.status, ComparisonStatus::Different);
    assert_eq!(report.differences.len(), 2);
    let renamed = report
        .differences
        .iter_mut()
        .find(|d| d.location.section == ComparisonSection::Model)
        .unwrap();
    assert_eq!(
        renamed.location.path,
        ["members", "number", "name"].map(PathSegment::from)
    );
    assert_eq!(renamed.after, Some(DocumentJson::String("Renamed".into())));
    renamed.after.take();
    report.after.profile.identity.version.clear();
    assert_eq!(
        original,
        (before.snapshot, after.snapshot, after.pack, after.rules)
    );
}

#[test]
fn unordered_roles_are_multisets_and_same_pin_definition_drift_is_incompatible() {
    let mut before = fixture();
    before.pack.constraints[0].roles[0].ordered = false;
    let mut after = fixture();
    after.pack = before.pack.clone();
    after.snapshot.constraints[0].instance.roles[0]
        .group
        .members
        .reverse();
    assert_eq!(
        compare(&before, &after).status,
        ComparisonStatus::Equivalent
    );
    after
        .snapshot
        .constraints
        .push(after.snapshot.constraints[0].clone());
    let r = compare(&before, &after);
    assert_eq!(r.status, ComparisonStatus::Different);
    let diff = &r.differences[0];
    assert_eq!(diff.location.section, ComparisonSection::Constraints);
    assert_eq!(
        diff.location.path,
        ["element", "table", "example", "1", "1", "data:key"].map(PathSegment::from)
    );
    assert!(matches!(&diff.after,Some(DocumentJson::Array(bindings)) if bindings.len()==2));
    after.pack.constraints[0].roles[0].ordered = true;
    let r = compare(&before, &after);
    assert_eq!(r.status, ComparisonStatus::Incompatible);
    assert_eq!(r.coverage.status, SemanticCoverage::NotRun);
    assert_eq!(r.diagnostics[0].code, "comparison.definitions");
}

#[test]
fn opaque_and_invalid_inputs_keep_distinct_coverage() {
    let before = fixture();
    let mut after = fixture();
    after.snapshot.extensions.push(ExtensionEnvelope {
        pack: pin(),
        extension: identity("data:note"),
        payload: "opaque".into(),
    });
    after.snapshot.model.name = "Changed".into();
    let r = compare(&before, &after);
    assert_eq!(r.status, ComparisonStatus::Incomplete);
    assert_eq!(r.coverage.status, SemanticCoverage::Partial);
    assert_eq!(r.differences.len(), 1);
    assert_eq!(r.diagnostics[0].side, ComparisonSide::After);
    assert_eq!(r.diagnostics[0].code, "comparison.unsupported-extension");
    after.snapshot.model.members.clear();
    let r = compare(&after, &after);
    assert_eq!(r.status, ComparisonStatus::Incomplete);
    assert_eq!(r.coverage.status, SemanticCoverage::NotRun);
    assert!(r.differences.is_empty());
    assert!(
        r.diagnostics
            .iter()
            .any(|d| d.code == "model.missing-reference")
    );
}

#[test]
fn numeric_property_sign_and_utf16_difference_order_are_observable() {
    let make = |n: f64| {
        let mut f = fixture();
        let member_type = f
            .pack
            .types
            .iter_mut()
            .find(|t| t.id == "data:field")
            .unwrap();
        member_type.properties.push(PropertyDefinition {
            id: "data:weight".into(),
            required: false,
            value: ValueDefinition::Scalar {
                value_type: ScalarType::Number,
                permitted_values: None,
            },
            default_value: None,
            external_reference: None,
        });
        for id in ["\u{e000}", "\u{10000}"] {
            let mut member = f.snapshot.model.members[0].clone();
            member.id = MemberId::new(id).unwrap();
            member
                .properties
                .insert("data:weight", ModelValue::Scalar(Scalar::Number(n)));
            f.snapshot.model.members.push(member);
        }
        f
    };
    let before = make(-0.0);
    let after = make(0.);
    let r = compare(&before, &after);
    assert_eq!(r.status, ComparisonStatus::Different, "{:?}", r.diagnostics);
    assert_eq!(r.differences.len(), 2);
    for (d, suffix) in r.differences.iter().zip(["\u{10000}", "\u{e000}"]) {
        assert_eq!(
            d.location.path,
            ["members", suffix, "properties", "data:weight"].map(PathSegment::from)
        );
        let Some(DocumentJson::Number(v)) = d.before.as_ref().and_then(|v| v.get("value")) else {
            panic!("expected a scalar number")
        };
        assert_eq!(v.to_bits(), (-0.0f64).to_bits());
    }
}
