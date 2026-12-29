use super::{profile, source};
use anarchitects_modeling_core::{ModelEntityReference, ModelValue, RelationshipId};
use anarchitects_modeling_metamodel::*;

const PACK: &str = include_str!("member-reference.json");
const DOCUMENT: &[u8] = include_bytes!("member-reference-document.json");

#[test]
fn member_reference_requires_the_exact_relationship_binding_and_role() {
    let profile = profile();
    let input = MethodPackSource {
        definition: PACK.as_bytes(),
        ..source(&profile)
    };
    let composed = load_method_packs(&profile, &[input]).unwrap();
    let pack = &composed.packs[0];
    let rules: Vec<_> = pack
        .constraints
        .iter()
        .map(|d| RuleRegistration {
            pack: pack.pin.clone(),
            rule: d.rule.clone(),
        })
        .collect();
    let mut context = AssessmentContext {
        packs: &composed.packs,
        validation_rules: &rules,
        notations: &[],
        theme: &HostTheme {
            id: "host".into(),
            tokens: Default::default(),
        },
    };
    let decoded = decode_document(DOCUMENT, &context, None, DOCUMENT_CODEC_LIMITS)
        .result
        .unwrap();
    let snapshot = decoded.checkpoint.snapshot;
    let history = AssessmentHistory::default();
    assert!(assess_document(&snapshot, &history, &context).allows_strict_candidate());

    // Both links have the same endpoints. The other link even contains this
    // member, but in the target role only.
    let redirect = |id: &str| {
        let mut copy = snapshot.clone();
        let ModelEntityReference::Relationship(mut link) = copy.constraints[1].subject.clone()
        else {
            unreachable!()
        };
        link.id = RelationshipId::new(id).unwrap();
        copy.model.members[1].properties.insert(
            "demo:via",
            ModelValue::Reference(ModelEntityReference::Relationship(link)),
        );
        copy
    };
    let crossed = redirect("ref-ordered");
    let report = assess_document(&crossed, &history, &context);
    assert_eq!(report.status, AssessmentStatus::Invalid);
    let diagnostics = &report.semantics.diagnostics;
    assert_eq!(diagnostics.len(), 1);
    let error = &diagnostics[0];
    assert_eq!(error.code, "validation.member-reference-role");
    assert_eq!(
        error.location.entity.as_ref(),
        Some(&snapshot.constraints[3].subject)
    );
    assert_eq!(
        error.location.path,
        vec![
            "model".into(),
            "members".into(),
            1.into(),
            "properties".into(),
            "demo:via".into()
        ]
    );
    assert_eq!(
        error.provenance.as_ref().unwrap().rule.as_ref(),
        Some(&rules[1].rule)
    );

    let mut missing = snapshot.clone();
    missing.constraints.remove(1);
    let mut ambiguous = snapshot.clone();
    let mut other = snapshot.constraints[1].clone();
    other.instance.roles[1].group.members = snapshot.constraints[0].instance.roles[1]
        .group
        .members
        .clone();
    ambiguous.constraints.insert(0, other);
    let mut absent_role = snapshot.clone();
    absent_role.constraints[1].instance.roles.pop();
    for (case, code) in [
        (missing, "validation.missing-reference-binding"),
        (ambiguous, "validation.ambiguous-reference-binding"),
        (absent_role, "validation.missing-role"),
        (redirect("absent"), "model.missing-reference"),
    ] {
        let result = assess_document(&case, &history, &context);
        assert_eq!(result.status, AssessmentStatus::Invalid);
        assert!(
            result.semantics.diagnostics.iter().any(|d| d.code == code),
            "{result:?}"
        );
    }
    context.validation_rules = &rules[..1];
    let unchecked = assess_document(&crossed, &history, &context);
    assert_eq!(unchecked.status, AssessmentStatus::Unsupported);
    assert_eq!(unchecked.semantics.semantics, SemanticCoverage::Partial);
}

#[test]
fn portable_loader_rejects_bad_reference_configuration_and_unknown_versions() {
    let profile = profile();
    let (prefix, suffix) = PACK.split_once("foundation:member-reference-role").unwrap();
    let future = format!(
        "{prefix}foundation:member-reference-role{}",
        suffix.replacen("\"version\": \"1\"", "\"version\": \"2\"", 1)
    );
    for (definition, code) in [
        (future, "unsupported-operator"),
        (
            PACK.replace(
                "foundation:member-reference-role",
                "foundation:member-group",
            ),
            "invalid-definition",
        ),
        (
            PACK.replace(
                "\"property\": \"demo:via\"",
                "\"property\": \"demo:missing\"",
            ),
            "invalid-definition",
        ),
        (
            PACK.replace(
                "\"role\": \"foundation:source\"",
                "\"role\": \"foundation:missing\"",
            ),
            "missing-definition",
        ),
        (
            PACK.replace("\"property\": \"demo:via\"", "\"unknown\": \"demo:via\""),
            "codec.unknown-field",
        ),
    ] {
        let input = MethodPackSource {
            definition: definition.as_bytes(),
            ..source(&profile)
        };
        let errors = load_method_packs(&profile, &[input]).unwrap_err();
        assert_eq!(errors[0].code, code, "{errors:?}");
    }
}
