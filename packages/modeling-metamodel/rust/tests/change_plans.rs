#[path = "plans/fixtures.rs"]
mod fixtures;
use anarchitects_modeling_core::*;
use anarchitects_modeling_metamodel::*;
use fixtures::*;
use std::slice::from_ref;

fn has(d: &[ChangeDiagnostic], code: &str) {
    assert!(
        d.iter().any(|e| e.code == code
            && e.severity == Severity::Error
            && !e.location.path.is_empty()),
        "{d:?}"
    )
}
fn set(
    subject: PropertySubject,
    property: &str,
    expected: ModelValue,
    value: ModelValue,
) -> ModelChange {
    ModelChange::SetProperty {
        subject,
        property: property.into(),
        expected: PropertyState::Present(expected),
        value,
    }
}
#[test]
fn vault_generation_override_resolution_and_receipt_replay() {
    let f = vault("1");
    let rules = from_ref(&f.rule);
    let ctx = f.context(rules);
    let first = f.seed();
    assert_eq!(first, f.seed());
    let original = &first.state;
    assert!(f.state.model.members.is_empty());
    assert_eq!(original.model.members.len(), 3);
    assert_eq!(original.baselines.len(), 3);
    assert_eq!(first.record.before_revision.as_str(), "0");
    assert_eq!(first.record.after_revision.as_str(), "generated-1");
    assert_eq!(first.record.plan.source, f.source);
    assert!(
        matches!(&first.record.inverse[0],InverseModelChange::RemoveAddedMember{id,..} if id==&original.model.members[2].id)
    );
    let before = &original.model.members[1];
    assert_eq!(
        before.id.as_str(),
        r#"generated:["vault-proof","hub:customer","vault-fixture","dv:hub-defaults","dv:hash-key"]"#
    );
    let stable = f.propose(original, "generated-2", rules);
    assert!(
        stable
            .comparisons
            .iter()
            .all(|c| c.decision == GenerationDecision::Unchanged)
    );
    let stable = stable.plan.unwrap();
    assert!(stable.operations.is_empty());
    let regenerated = apply_change_plan(original, &stable, &ctx).unwrap();
    assert_eq!(regenerated.state.model.members, original.model.members);
    assert_eq!(regenerated.state.model.revision, stable.next_revision);
    assert_eq!(regenerated.state.applied.len(), 2);

    let manual = f.authored(
        original,
        "manual-1",
        set(
            PropertySubject::Member(MemberReference {
                model_id: original.model.id.clone(),
                id: before.id.clone(),
            }),
            "dv:description",
            text("Generated hub hash key"),
            text("Human reviewed hash description"),
        ),
    );
    let edited = apply_change_plan(original, &manual, &ctx).unwrap().state;
    let retry = apply_change_plan(&edited, &first.record.plan, &ctx).unwrap();
    assert_eq!(retry.status, ApplyStatus::Replayed);
    assert_eq!(retry.state, edited);
    assert_eq!(retry.record, first.record);
    let preserved = f.propose(&edited, "regen", rules);
    assert_eq!(
        preserved.comparisons[1].decision,
        GenerationDecision::PreserveOverride
    );
    assert_eq!(preserved.plan.unwrap().baseline_updates.len(), 2);

    let mut revised = f.rule.clone();
    revised.origin.rule.version = "1.1".into();
    revised.members[1]
        .properties
        .insert("dv:description", text("New template description"));
    let revised = from_ref(&revised);
    let ctx = f.context(revised);
    let conflict = f.propose(&edited, "review", revised);
    has(&conflict.plan.unwrap_err(), "plan.manual-conflict");
    let c = &conflict.comparisons[1];
    assert_eq!(c.baseline, Some(ChangeSnapshot::Member(before.clone())));
    assert_eq!(
        c.current,
        ChangeSnapshot::Member(edited.model.members[1].clone())
    );
    let ChangeSnapshot::Member(proposed) = &c.proposed else {
        panic!("expected member")
    };
    let resolution = f.authored(
        &edited,
        "resolved",
        ModelChange::UpdateMember {
            expected: edited.model.members[1].clone(),
            member: proposed.clone(),
        },
    );
    let resolved = apply_change_plan(&edited, &resolution, &ctx).unwrap().state;
    let next = f.propose(&resolved, "regen", revised);
    assert_eq!(next.comparisons[1].decision, GenerationDecision::Converged);
    let plan = next.plan.unwrap();
    assert!(plan.operations.is_empty());
    let result = apply_change_plan(&resolved, &plan, &ctx).unwrap();
    assert_eq!(result.state.baselines[1].origin.rule.version, "1.1");
    assert_eq!(
        result.state.model.members[1]
            .properties
            .get("dv:description"),
        Some(&text("New template description"))
    );
    assert_eq!(
        edited.model.members[1].properties.get("dv:description"),
        Some(&text("Human reviewed hash description"))
    );
}

#[test]
fn upgrade_compares_retained_outputs_and_refuses_retirement_or_profile_switch() {
    let f = vault("1");
    let seeded = f.seed().state;
    let before = seeded.clone();
    let mut v2 = vault("2");
    let preview = v2.propose(&seeded, "preview", from_ref(&v2.rule));
    has(preview.plan.as_ref().unwrap_err(), "plan.retired-output");
    assert_eq!(preview, v2.propose(&seeded, "preview", from_ref(&v2.rule)));
    assert_eq!(
        preview
            .comparisons
            .iter()
            .map(|c| c.decision)
            .collect::<Vec<_>>(),
        [
            GenerationDecision::Unchanged,
            GenerationDecision::Update,
            GenerationDecision::Conflict
        ]
    );
    for (c, m) in preview.comparisons.iter().zip(&seeded.model.members) {
        assert_eq!(c.target, ChangeTarget::Member(m.id.clone()));
        assert_eq!(c.current, ChangeSnapshot::Member(m.clone()));
    }
    assert_eq!(preview.comparisons[2].proposed, ChangeSnapshot::Absent);
    for (snapshot, expected) in [
        (&preview.comparisons[1].current, "trim"),
        (&preview.comparisons[1].proposed, "trim-uppercase"),
    ] {
        let ChangeSnapshot::Member(hash) = snapshot else {
            panic!("expected hash definition")
        };
        let Some(ModelValue::Record(fields)) = hash.properties.get("dv:derivation") else {
            panic!("expected derivation")
        };
        assert_eq!(fields.get("dv:normalization"), Some(&text(expected)));
        assert_eq!(hash.id, seeded.model.members[1].id);
    }
    let mut overridden = seeded.clone();
    overridden.model.members[1]
        .properties
        .insert("dv:description", text("Human reviewed hash description"));
    let conflicts = v2
        .propose(&overridden, "preview", from_ref(&v2.rule))
        .plan
        .unwrap_err();
    has(&conflicts, "plan.retired-output");
    has(&conflicts, "plan.manual-conflict");

    let mut load = f.rule.members[2].clone();
    load.member_type.pack = v2.pack.pin.clone();
    v2.rule.members.push(load);
    let rules = from_ref(&v2.rule);
    let plan = v2.propose(&seeded, "retain-load", rules).plan.unwrap();
    let rejected = apply_change_plan(&seeded, &plan, &v2.context(rules)).unwrap_err();
    has(&rejected.diagnostics, "plan.invalid-candidate");
    assert!(
        rejected
            .validation
            .unwrap()
            .diagnostics
            .iter()
            .any(|d| d.code == "validation.profile-mismatch")
    );
    assert_eq!(seeded, before);
}

#[test]
fn catalog_baseline_tracks_assertion_across_rename_override_and_removal() {
    let f = catalog();
    let rules = from_ref(&f.rule);
    let ctx = f.context(rules);
    let mut state = f.seed().state;
    let baseline = state.baselines[0].clone();
    assert_eq!(
        baseline.target,
        ChangeTarget::Property {
            subject: PropertySubject::Element(f.subject.clone()),
            property: "catalog:state".into()
        }
    );
    assert_eq!(baseline.snapshot, ChangeSnapshot::Property(text("draft")));
    assert_eq!(
        baseline.source,
        ChangeSource {
            id: "catalog-import".into(),
            revision: "batch-7".into()
        }
    );
    assert_eq!(baseline.origin, f.rule.origin);
    let mut other_claim = catalog();
    other_claim.source.revision = "another-batch".into();
    let other = other_claim.seed().state;
    assert_eq!(other.model, state.model);
    assert_ne!(other.baselines[0].source, baseline.source);
    assert_ne!(other.applied[0].plan.source, state.applied[0].plan.source);
    state.model.elements[0].name = "Renamed".into();
    let edit = f.authored(
        &state,
        "reviewed",
        set(
            PropertySubject::Element(f.subject.clone()),
            "catalog:state",
            text("draft"),
            text("reviewed"),
        ),
    );
    let mut edited = apply_change_plan(&state, &edit, &ctx).unwrap().state;
    assert_eq!(edited.baselines.as_slice(), from_ref(&baseline));
    assert_eq!(
        edited.applied[1].plan.operations[0].origin,
        ChangeOrigin::Authored {
            actor: "synthetic-reviewer".into()
        }
    );
    let preserved = f.propose(&edited, "regen", rules);
    assert_eq!(
        preserved.comparisons[0].decision,
        GenerationDecision::PreserveOverride
    );
    let plan = preserved.plan.unwrap();
    assert!(plan.operations.is_empty() && plan.baseline_updates.is_empty());
    edited.model.elements[0].properties = ModelProperties::default();
    let missing = f.propose(&edited, "removed", rules);
    has(&missing.plan.unwrap_err(), "plan.manual-conflict");
    assert_eq!(missing.comparisons[0].current, ChangeSnapshot::Absent);
    assert_eq!(edited.baselines, [baseline]);
    let mut authored = f.state.clone();
    authored.model.elements[0]
        .properties
        .insert("catalog:state", text("draft"));
    let p = f.propose(&authored, "regen", rules);
    assert_eq!(
        p.comparisons[0].decision,
        GenerationDecision::PreserveAuthored
    );
    assert!(p.plan.unwrap().baseline_updates.is_empty());
}

#[test]
fn rule_batch_uses_exact_registration_and_dependency_then_utf16_order() {
    let f = catalog();
    let mut first = f.rule.clone();
    first.property_defaults = false;
    first.origin.rule.id = "rule:\u{10000}".into();
    let mut second = first.clone();
    second.origin.rule.id = "rule:\u{e000}".into();
    let mut dependent = first.clone();
    dependent.origin.rule.id = "rule:a".into();
    dependent.depends_on = vec![second.origin.rule.id.clone(), first.origin.rule.id.clone()];
    let rules = [dependent.clone(), second.clone(), first.clone()];
    let ordered = f.propose(&f.state, "next", &rules).plan.unwrap();
    assert_eq!(
        ordered.rules,
        [first.clone(), second.clone(), dependent.clone()]
    );
    assert_eq!(
        f.propose(
            &f.state,
            "next",
            &[first.clone(), dependent.clone(), second.clone()]
        )
        .plan
        .unwrap(),
        ordered
    );

    for (modify, code) in [
        ("cycle", "plan.rule-cycle"),
        ("missing", "plan.missing-rule"),
        ("conflict", "plan.rule-conflict"),
        ("operator", "plan.unsupported-operator"),
        ("pin", "plan.incompatible-rule"),
        ("duplicate", "plan.duplicate-rule"),
    ] {
        let mut batch = rules.to_vec();
        match modify {
            "cycle" => batch[1].depends_on.push(dependent.origin.rule.id.clone()),
            "missing" => batch[0].depends_on.push("rule:missing".into()),
            "conflict" => batch[0].conflicts.push(first.origin.rule.id.clone()),
            "operator" => batch[1].origin.rule.operator.version = "2".into(),
            "pin" => batch[0].subject_type.pack.contract_version = "1.1".into(),
            _ => batch.push(first.clone()),
        }
        let rejected = f.propose(&f.state, "next", &batch);
        has(&rejected.plan.unwrap_err(), code);
        let mut plan = ordered.clone();
        plan.rules = batch.clone();
        has(
            &apply_change_plan(&f.state, &plan, &f.context(&batch))
                .unwrap_err()
                .diagnostics,
            code,
        );
    }
    let mut modified = ordered.clone();
    modified.rules[0].property_defaults = true;
    has(
        &apply_change_plan(&f.state, &modified, &f.context(&rules))
            .unwrap_err()
            .diagnostics,
        "plan.unregistered-rule",
    );
    let mut other = f.rule.clone();
    other.origin.rule.id = "catalog:other".into();
    has(
        &f.propose(&f.state, "next", &[other, f.rule.clone()])
            .plan
            .unwrap_err(),
        "plan.overlapping-output",
    );
    assert_eq!(
        generated_member_identity("a,\"b", "c\\d", "☃", "a\n", "\0").as_str(),
        r#"generated:["a,\"b","c\\d","☃","a\n","\u0000"]"#
    );
}

#[test]
fn apply_checks_the_whole_candidate_and_rejects_stale_ambiguous_or_unowned_writes() {
    let f = vault("1");
    let rules = from_ref(&f.rule);
    let ctx = f.context(rules);
    let initial = f.propose(&f.state, "generated-1", rules).plan.unwrap();
    let before = f.state.clone();
    let mut forward = initial.clone();
    forward.operations.swap(0, 1);
    let generated = apply_change_plan(&before, &forward, &ctx).unwrap();
    assert_eq!(generated.state.model.members[0].type_id, "dv:hash-key");
    // Omit the business key, leaving the hash derivation's otherwise well-typed reference dangling.
    let mut dangling = initial.clone();
    dangling.operations.remove(0);
    dangling.baseline_updates.remove(0);
    let failure = apply_change_plan(&before, &dangling, &ctx).unwrap_err();
    has(&failure.diagnostics, "plan.invalid-candidate");
    assert!(
        failure
            .validation
            .unwrap()
            .diagnostics
            .iter()
            .any(|d| d.code == "model.missing-reference")
    );
    let mut missing = initial.clone();
    missing.baseline_updates.clear();
    has(
        &apply_change_plan(&before, &missing, &ctx)
            .unwrap_err()
            .diagnostics,
        "plan.missing-baseline",
    );
    let mut spoof = initial.clone();
    spoof.baseline_updates[0].next.source.revision = "other".into();
    has(
        &apply_change_plan(&before, &spoof, &ctx)
            .unwrap_err()
            .diagnostics,
        "plan.baseline-output",
    );
    let mut unknown_origin = initial.clone();
    let ChangeOrigin::Generated(origin) = &mut unknown_origin.operations[0].origin else {
        unreachable!()
    };
    origin.pack.version = "99".into();
    has(
        &apply_change_plan(&before, &unknown_origin, &ctx)
            .unwrap_err()
            .diagnostics,
        "plan.origin",
    );
    assert_eq!(f.state, before);
    let state = &generated.state;
    let mut reused = forward.clone();
    reused.source.revision = "changed".into();
    has(
        &apply_change_plan(state, &reused, &ctx)
            .unwrap_err()
            .diagnostics,
        "plan.identity-conflict",
    );
    let mut stale = forward.clone();
    stale.id = "other".into();
    let failure = apply_change_plan(state, &stale, &ctx).unwrap_err();
    has(&failure.diagnostics, "plan.stale-revision");
    has(&failure.diagnostics, "plan.reused-revision");
    let mut refresh = f.propose(state, "again", rules).plan.unwrap();
    refresh.baseline_updates[0]
        .expected
        .as_mut()
        .unwrap()
        .source
        .id = "old".into();
    has(
        &apply_change_plan(state, &refresh, &ctx)
            .unwrap_err()
            .diagnostics,
        "plan.baseline-conflict",
    );
    let member = &state.model.members[0];
    let write = set(
        PropertySubject::Member(MemberReference {
            model_id: state.model.id.clone(),
            id: member.id.clone(),
        }),
        "dv:description",
        member.properties.get("dv:description").unwrap().clone(),
        text("manual"),
    );
    let mut manual = f.authored(state, "manual", write);
    manual.operations.push(PlannedChange {
        change: ModelChange::UpdateMember {
            expected: member.clone(),
            member: member.clone(),
        },
        origin: manual.operations[0].origin.clone(),
    });
    for _ in 0..2 {
        has(
            &apply_change_plan(state, &manual, &ctx)
                .unwrap_err()
                .diagnostics,
            "plan.overlapping-write",
        );
        manual.operations.reverse();
    }
    let mut changed = member.clone();
    changed.type_id = "dv:load-date".into();
    let conversion = f.authored(
        state,
        "convert",
        ModelChange::UpdateMember {
            expected: member.clone(),
            member: changed,
        },
    );
    has(
        &apply_change_plan(state, &conversion, &ctx)
            .unwrap_err()
            .diagnostics,
        "plan.incompatible-change",
    );
    let mut removed = member.clone();
    removed.properties = ModelProperties::default();
    let removal = f.authored(
        state,
        "drop",
        ModelChange::UpdateMember {
            expected: member.clone(),
            member: removed,
        },
    );
    has(
        &apply_change_plan(state, &removal, &ctx)
            .unwrap_err()
            .diagnostics,
        "plan.destructive-change",
    );
}

#[test]
fn signed_zero_guards_and_foreign_baselines_cannot_claim_local_properties() {
    let mut f = catalog();
    let num = |n| ModelValue::Scalar(Scalar::Number(n));
    let def = &mut f.pack.types[0].properties[0];
    def.value = ValueDefinition::Scalar {
        value_type: ScalarType::Number,
        permitted_values: None,
    };
    def.default_value = Some(num(-0.0));
    let rules = from_ref(&f.rule);
    let ctx = f.context(rules);
    let seeded = f.seed();
    let state = &seeded.state;
    let mut foreign = seeded.record.plan.clone();
    let ChangeTarget::Property {
        subject: PropertySubject::Element(r),
        ..
    } = &mut foreign.baseline_updates[0].next.target
    else {
        panic!()
    };
    r.model_id = ModelId::new("other").unwrap();
    has(
        &apply_change_plan(&f.state, &foreign, &ctx)
            .unwrap_err()
            .diagnostics,
        "plan.baseline-output",
    );

    let write = |expected| {
        f.authored(
            state,
            "manual",
            set(
                PropertySubject::Element(f.subject.clone()),
                "catalog:state",
                num(expected),
                num(1.0),
            ),
        )
    };
    has(
        &apply_change_plan(state, &write(0.0), &ctx)
            .unwrap_err()
            .diagnostics,
        "plan.precondition",
    );
    let manual = apply_change_plan(state, &write(-0.0), &ctx).unwrap().state;
    has(
        &apply_change_plan(&manual, &write(0.0), &ctx)
            .unwrap_err()
            .diagnostics,
        "plan.identity-conflict",
    );
    let mut claimed_admin = write(-0.0);
    claimed_admin.id = "stale-admin".into();
    claimed_admin.operations[0].origin = ChangeOrigin::Authored {
        actor: "administrator".into(),
    };
    has(
        &apply_change_plan(&manual, &claimed_admin, &ctx)
            .unwrap_err()
            .diagnostics,
        "plan.stale-revision",
    );
}

#[path = "plans/sessions.rs"]
mod sessions;
