use super::*;
use std::collections::HashSet;

fn check_origin(
    plan: &ChangePlan,
    origin: &ChangeOrigin,
    path: Vec<PathSegment>,
    d: &mut Diagnostics,
) {
    match origin {
        ChangeOrigin::Authored { actor } if crate::checks::blank(actor) => d.error(
            "plan.origin",
            path,
            "Identify the author of the reviewed operation.",
            Some(origin),
        ),
        ChangeOrigin::Generated(g) if !plan.rules.iter().any(|r| r.origin == *g) => d.error(
            "plan.origin",
            path,
            "Pin generated provenance to an exact rule in the reviewed registered batch.",
            Some(origin),
        ),
        _ => {}
    }
}

#[derive(Default)]
struct Writes {
    targets: HashSet<String>,
    members: HashSet<MemberId>,
    member_properties: HashSet<MemberId>,
}
impl Writes {
    fn claim(&mut self, t: &ChangeTarget) -> bool {
        let key = t.key();
        if self.targets.contains(&key) {
            return false;
        }
        match t {
            ChangeTarget::Member(id) => {
                if self.member_properties.contains(id) {
                    return false;
                }
                self.members.insert(id.clone());
            }
            ChangeTarget::Property {
                subject: PropertySubject::Member(r),
                ..
            } => {
                if self.members.contains(&r.id) {
                    return false;
                }
                self.member_properties.insert(r.id.clone());
            }
            _ => {}
        }
        self.targets.insert(key)
    }
}
fn apply_write(
    model: &ModelDocument,
    candidate: &mut ModelDocument,
    op: &PlannedChange,
    t: &ChangeTarget,
    path: Vec<PathSegment>,
    d: &mut Diagnostics,
) -> Option<InverseModelChange> {
    let origin = Some(&op.origin);
    let current = t.current(model);
    match &op.change {
        ModelChange::AddMember { member } => {
            if current != ChangeSnapshot::Absent {
                d.error(
                    "plan.precondition",
                    path,
                    "The proposed member identity must be absent; never overwrite an existing member.",
                    origin,
                );
                return None;
            }
            candidate.members.push(member.clone());
            Some(InverseModelChange::RemoveAddedMember {
                id: member.id.clone(),
                expected: member.clone(),
            })
        }
        ModelChange::UpdateMember { member, expected } => {
            if current != ChangeSnapshot::Member(expected.clone()) {
                d.error(
                    "plan.precondition",
                    path,
                    "The member changed after review; preserve it and resolve the conflict.",
                    origin,
                );
                return None;
            }
            if member.id != expected.id
                || member.owner != expected.owner
                || member.type_id != expected.type_id
            {
                d.error(
                    "plan.incompatible-change",
                    path,
                    "Changing member identity, type or owner requires a separate conversion contract.",
                    origin,
                );
                return None;
            }
            if expected
                .properties
                .iter()
                .any(|(k, _)| member.properties.get(k).is_none())
            {
                d.error(
                    "plan.destructive-change",
                    path,
                    "Removing member properties is outside this bounded contract.",
                    origin,
                );
                return None;
            }
            *candidate
                .members
                .iter_mut()
                .find(|m| m.id == member.id)
                .expect("guarded member") = member.clone();
            Some(InverseModelChange::RestoreMember {
                expected: member.clone(),
                value: expected.clone(),
            })
        }
        ModelChange::SetProperty {
            subject,
            property,
            expected,
            value,
        } => {
            let mut reference_path = path.clone();
            reference_path.push("subject".into());
            let errors = validate_model_reference(
                model,
                &crate::guards::subject_reference(subject),
                d.location(reference_path),
                None,
            );
            if !errors.is_empty() {
                d.structural(errors, origin);
                return None;
            }
            if current != ChangeSnapshot::from(expected) {
                d.error(
                    "plan.precondition",
                    path,
                    "The property no longer matches its reviewed presence/value precondition.",
                    origin,
                );
                return None;
            }
            if crate::checks::blank(property) {
                d.error(
                    "plan.property",
                    path,
                    "Supply a nonblank property identifier.",
                    None,
                );
                return None;
            }
            let props = match subject {
                PropertySubject::Element(r) => candidate
                    .elements
                    .iter_mut()
                    .find(|e| e.id == r.id)
                    .map(|e| &mut e.properties),
                PropertySubject::Member(r) => candidate
                    .members
                    .iter_mut()
                    .find(|m| m.id == r.id)
                    .map(|m| &mut m.properties),
            }
            .expect("validated property subject");
            props.insert(property, value.clone());
            Some(InverseModelChange::RestoreProperty {
                subject: subject.clone(),
                property: property.clone(),
                expected: value.clone(),
                value: expected.clone(),
            })
        }
    }
}

fn update_baselines(
    state: &ChangeState,
    plan: &ChangePlan,
    candidate: &ModelDocument,
    d: &mut Diagnostics,
    unknown: &[(usize, ChangeOrigin)],
) -> Vec<GeneratedBaseline> {
    let positions = (0..plan.operations.len() + unknown.len())
        .filter(|i| unknown.binary_search_by_key(i, |(at, _)| *at).is_err());
    for (i, op) in positions.zip(&plan.operations) {
        if let ChangeOrigin::Generated(origin) = &op.origin {
            let t = data::target(&op.change);
            if !plan
                .baseline_updates
                .iter()
                .any(|u| u.next.target == t && u.next.origin == *origin)
            {
                d.error(
                    "plan.missing-baseline",
                    vec!["operations".into(), i.into()],
                    "Every generated write must record its reviewed generated baseline.",
                    Some(&op.origin),
                );
            }
        }
    }
    let mut baselines = state.baselines.clone();
    let mut seen = HashSet::new();
    for (i, u) in plan.baseline_updates.iter().enumerate() {
        let next = &u.next;
        let path = vec!["baselineUpdates".into(), i.into()];
        check_origin(
            plan,
            &ChangeOrigin::Generated(next.origin.clone()),
            vec!["baselineUpdates".into(), i.into(), "origin".into()],
            d,
        );
        if next.snapshot == ChangeSnapshot::Absent {
            d.error(
                "plan.baseline-output",
                path,
                "Generated baselines must describe present output; deletion is not supported.",
                None,
            );
            continue;
        }
        if !seen.insert(next.target.key()) {
            d.error(
                "plan.baseline-conflict",
                path,
                "Update each generated baseline once.",
                None,
            );
            continue;
        }
        let mut existing = state
            .baselines
            .iter()
            .enumerate()
            .filter(|(_, b)| b.target == next.target);
        let previous = existing.next();
        if previous.map(|(_, b)| b) != u.expected.as_ref() || existing.next().is_some() {
            d.error(
                "plan.baseline-conflict",
                path,
                "The generated baseline changed after review.",
                None,
            );
            continue;
        }
        if previous.is_none() && next.target.current(&state.model) != ChangeSnapshot::Absent {
            d.error(
                "plan.baseline-adoption",
                path,
                "Existing authored content cannot silently become generated ownership.",
                None,
            );
            continue;
        }
        if previous.is_some_and(|(_, b)| {
            b.origin.pack.id != next.origin.pack.id || b.origin.rule.id != next.origin.rule.id
        }) {
            d.error(
                "plan.baseline-owner",
                path,
                "A different rule cannot take over an existing generated baseline.",
                None,
            );
            continue;
        }
        if next.source != plan.source || next.target.current(candidate) != next.snapshot {
            d.error(
                "plan.baseline-output",
                path,
                "Record the actual complete candidate output and exact plan source.",
                None,
            );
            continue;
        }
        if let Some((index, _)) = previous {
            baselines[index] = next.clone()
        } else {
            baselines.push(next.clone())
        }
    }
    baselines
}

impl Diagnostics<'_> {
    fn reject<'a, T>(self) -> PlanRejection<'a, T> {
        PlanRejection {
            diagnostics: self.items,
            validation: None,
        }
    }
}
/// Replay an exact receipt against current state, or validate and return one atomic candidate.
pub fn apply_change_plan<'a, T>(
    state: &ChangeState,
    plan: &ChangePlan,
    ctx: &ChangeContext<'a, T>,
) -> Result<AppliedPlan, PlanRejection<'a, T>> {
    apply_for_session(state, plan, ctx, false)
}

// Authoring assesses the coordinated candidate after recording its revision,
// baselines and receipt. Standalone application always validates the plan here.
pub(crate) fn apply_for_session<'a, T>(
    state: &ChangeState,
    plan: &ChangePlan,
    ctx: &ChangeContext<'a, T>,
    coordinated_admission: bool,
) -> Result<AppliedPlan, PlanRejection<'a, T>> {
    apply_reviewed(state, plan, ctx, coordinated_admission, &[])
}

/// Keep unrecognized operation positions so a binding can reject the complete
/// plan through the ordinary identity, revision and atomic write checks.
pub fn apply_change_plan_input<'a, T>(
    state: &ChangeState,
    plan: &ChangePlan,
    ctx: &ChangeContext<'a, T>,
    unknown: &[(usize, ChangeOrigin)],
) -> Result<AppliedPlan, PlanRejection<'a, T>> {
    apply_reviewed(state, plan, ctx, false, unknown)
}
/// Shared rejection when a retained plan ID has different or ambiguous content.
pub fn plan_identity_conflict<'a, T>(model: &ModelDocument, plan_id: &str) -> PlanRejection<'a, T> {
    let mut d = Diagnostics::new(model, plan_id);
    d.error(
        "plan.identity-conflict",
        vec!["id".into()],
        "This plan ID already identifies different or ambiguous content; do not reuse it.",
        None,
    );
    d.reject()
}
fn apply_reviewed<'a, T>(
    state: &ChangeState,
    plan: &ChangePlan,
    ctx: &ChangeContext<'a, T>,
    coordinated_admission: bool,
    unknown: &[(usize, ChangeOrigin)],
) -> Result<AppliedPlan, PlanRejection<'a, T>> {
    let model = &state.model;
    let mut d = Diagnostics::new(model, &plan.id);
    if crate::checks::blank(&plan.id) || plan.model_id != model.id {
        d.error(
            "plan.identity",
            vec!["id".into()],
            "Use a nonblank plan identity scoped to the current model.",
            None,
        );
        return Err(d.reject());
    }
    let mut receipts = state.applied.iter().filter(|r| r.plan.id == plan.id);
    if let Some(record) = receipts.next() {
        if unknown.is_empty() && receipts.next().is_none() && record.plan == *plan {
            return Ok(AppliedPlan {
                status: ApplyStatus::Replayed,
                state: state.clone(),
                record: record.clone(),
            });
        }
        return Err(plan_identity_conflict(model, &plan.id));
    }
    if model.revision != plan.expected_revision {
        d.error(
            "plan.stale-revision",
            vec!["expectedRevision".into()],
            "Re-propose against the current revision; this unrecorded plan is stale.",
            None,
        );
    }
    if model.revision == plan.next_revision
        || state.applied.iter().any(|r| {
            r.before_revision == plan.next_revision || r.after_revision == plan.next_revision
        })
    {
        d.error(
            "plan.reused-revision",
            vec!["nextRevision".into()],
            "Supply a fresh, nonblank revision token; never reuse a recorded revision.",
            None,
        );
    }
    if crate::checks::blank(&plan.source.id) || crate::checks::blank(&plan.source.revision) {
        d.error(
            "plan.source",
            vec!["source".into()],
            "Record a nonblank source decision ID and revision.",
            None,
        );
    }
    d.structural(validate_model_structure(model).diagnostics, None);
    rules::inspect(&plan.rules, ctx, &mut d);
    if !d.items.is_empty() {
        return Err(d.reject());
    }
    let mut candidate = model.clone();
    let mut inverse = vec![];
    let mut touched = Writes::default();
    let mut known = plan.operations.iter();
    let mut unsupported = unknown.iter().peekable();
    for i in 0..plan.operations.len() + unknown.len() {
        if let Some((_, origin)) = unsupported.next_if(|(position, _)| *position == i) {
            check_origin(
                plan,
                origin,
                vec!["operations".into(), i.into(), "origin".into()],
                &mut d,
            );
            d.error(
                "plan.unsupported-operation",
                vec!["operations".into(), i.into()],
                "Only bounded member additions/updates and property writes are supported.",
                Some(origin),
            );
            continue;
        }
        let Some(op) = known.next() else {
            d.error(
                "plan.unsupported-operation",
                vec!["operations".into()],
                "Only bounded member additions/updates and property writes are supported.",
                None,
            );
            return Err(d.reject());
        };
        check_origin(
            plan,
            &op.origin,
            vec!["operations".into(), i.into(), "origin".into()],
            &mut d,
        );
        let path = vec!["operations".into(), i.into()];
        let t = data::target(&op.change);
        if !touched.claim(&t) {
            d.error(
                "plan.overlapping-write",
                path,
                "Use one unambiguous write per target; whole-member and member-property writes cannot overlap.",
                Some(&op.origin),
            );
            continue;
        }
        if let Some(undo) = apply_write(model, &mut candidate, op, &t, path, &mut d) {
            inverse.push(undo)
        }
    }
    let baselines = update_baselines(state, plan, &candidate, &mut d, unknown);
    if !d.items.is_empty() {
        return Err(d.reject());
    }
    candidate.revision = plan.next_revision.clone();
    if !coordinated_admission {
        let validation = validate_model_with_evidence(
            &ModelValidationInput {
                model: &candidate,
                profile: ctx.profile,
                registry: ctx.registry,
                constraints: ctx.constraints,
                extensions: ctx.extensions,
                rules: ctx.validation_rules,
            },
            ctx.external_evidence,
        );
        if validation.status != AssessmentStatus::Valid {
            d.error(
                "plan.invalid-candidate",
                vec!["candidate".into()],
                "The complete candidate must be valid with complete semantic coverage; no operations were applied.",
                None,
            );
            return Err(PlanRejection {
                diagnostics: d.items,
                validation: Some(Box::new(validation)),
            });
        }
    }
    inverse.reverse();
    let record = AppliedChangeRecord {
        plan: plan.clone(),
        inverse,
        before_revision: model.revision.clone(),
        after_revision: candidate.revision.clone(),
    };
    let mut applied = state.applied.clone();
    applied.push(record.clone());
    Ok(AppliedPlan {
        status: ApplyStatus::Applied,
        state: ChangeState {
            model: candidate,
            applied,
            baselines,
        },
        record,
    })
}
