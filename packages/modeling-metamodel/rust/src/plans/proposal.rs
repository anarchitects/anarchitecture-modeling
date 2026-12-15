use super::*;
use std::collections::HashSet;

pub struct DefaultProposalInput<'a> {
    pub state: &'a ChangeState,
    pub subject: &'a ElementReference,
    pub plan_id: &'a str,
    pub next_revision: &'a ModelRevision,
    pub source: &'a ChangeSource,
    pub rules: &'a [DefaultRule],
}
struct Proposal<'a> {
    state: &'a ChangeState,
    source: &'a ChangeSource,
    diagnostics: Diagnostics<'a>,
    claimed: HashSet<String>,
    comparisons: Vec<GenerationComparison>,
    operations: Vec<PlannedChange>,
    updates: Vec<BaselineUpdate>,
}
fn decide(
    target: &ChangeTarget,
    current: &ChangeSnapshot,
    proposed: &ChangeSnapshot,
    previous: Option<&GeneratedBaseline>,
) -> GenerationDecision {
    use GenerationDecision::*;
    let Some(b) = previous else {
        return match (target, current) {
            (_, ChangeSnapshot::Absent) => Add,
            (ChangeTarget::Property { .. }, _) => PreserveAuthored,
            _ => Conflict,
        };
    };
    if current == proposed {
        if current == &b.snapshot {
            Unchanged
        } else {
            Converged
        }
    } else if current == &b.snapshot {
        if *current == ChangeSnapshot::Absent {
            Add
        } else {
            Update
        }
    } else if proposed == &b.snapshot && *current != ChangeSnapshot::Absent {
        PreserveOverride
    } else {
        Conflict
    }
}
impl Proposal<'_> {
    fn output(
        &mut self,
        target: ChangeTarget,
        proposed: ChangeSnapshot,
        origin: &GenerationOrigin,
    ) {
        let key = target.key();
        let change_origin = ChangeOrigin::Generated(origin.clone());
        if !self.claimed.insert(key.clone()) {
            self.diagnostics.error(
                "plan.overlapping-output",
                vec!["outputs".into(), key.as_str().into()],
                "Two rules claim the same target; resolve ownership explicitly.",
                Some(&change_origin),
            );
            return;
        }
        let mut baselines = self.state.baselines.iter().filter(|b| b.target == target);
        let previous = baselines.next();
        let current = target.current(&self.state.model);
        let decision = if baselines.next().is_some()
            || previous.is_some_and(|b| {
                b.origin.pack.id != origin.pack.id || b.origin.rule.id != origin.rule.id
            }) {
            GenerationDecision::Conflict
        } else {
            decide(&target, &current, &proposed, previous)
        };
        self.comparisons.push(GenerationComparison {
            target: target.clone(),
            baseline: previous.map(|b| b.snapshot.clone()),
            current: current.clone(),
            proposed: proposed.clone(),
            decision,
        });
        match decision {
            GenerationDecision::Conflict => {
                self.diagnostics.error(
                    "plan.manual-conflict",
                    vec!["outputs".into(),key.as_str().into()],
                    "Current state diverges from the generated baseline. Keep it or create a separately reviewed resolution; no overwrite is proposed.",
                    Some(&change_origin),
                );
                return;
            }
            GenerationDecision::PreserveAuthored | GenerationDecision::PreserveOverride => return,
            GenerationDecision::Add | GenerationDecision::Update => {
                let change = match (&target, &proposed, current) {
                    (
                        ChangeTarget::Member(_),
                        ChangeSnapshot::Member(m),
                        ChangeSnapshot::Absent,
                    ) => ModelChange::AddMember { member: m.clone() },
                    (
                        ChangeTarget::Member(_),
                        ChangeSnapshot::Member(m),
                        ChangeSnapshot::Member(expected),
                    ) => ModelChange::UpdateMember {
                        member: m.clone(),
                        expected,
                    },
                    (
                        ChangeTarget::Property { subject, property },
                        ChangeSnapshot::Property(v),
                        current,
                    ) => {
                        let expected = match current {
                            ChangeSnapshot::Property(v) => PropertyState::Present(v),
                            ChangeSnapshot::Absent => PropertyState::Absent,
                            _ => unreachable!("property target"),
                        };
                        ModelChange::SetProperty {
                            subject: subject.clone(),
                            property: property.clone(),
                            expected,
                            value: v.clone(),
                        }
                    }
                    _ => unreachable!("generated member or property target"),
                };
                self.operations.push(PlannedChange {
                    change,
                    origin: change_origin,
                });
            }
            GenerationDecision::Unchanged | GenerationDecision::Converged => {}
        }
        self.updates.push(BaselineUpdate {
            expected: previous.cloned(),
            next: GeneratedBaseline {
                target,
                snapshot: proposed,
                origin: origin.clone(),
                source: self.source.clone(),
            },
        });
    }
}
/// Compare each declared output against the original snapshot and its last reviewed baseline.
pub fn propose_default_plan<T>(
    input: &DefaultProposalInput,
    ctx: &ChangeContext<T>,
) -> ProposalResult {
    let DefaultProposalInput {
        state,
        subject,
        plan_id,
        next_revision,
        source,
        rules,
    } = *input;
    let model = &state.model;
    let mut d = Diagnostics::new(model, plan_id);
    let (composition, ordered) = rules::inspect(rules, ctx, &mut d);
    d.subject = Some(subject);
    if [plan_id, &source.id, &source.revision]
        .into_iter()
        .any(crate::checks::blank)
        || next_revision == &model.revision
    {
        d.error(
            "plan.identity",
            vec!["planId".into()],
            "Supply nonblank plan/source identities and a fresh next revision.",
            None,
        );
    }
    d.structural(validate_model_structure(model).diagnostics, None);
    let entity = ModelEntityReference::Element(subject.clone());
    d.structural(
        validate_model_reference(
            model,
            &entity,
            ModelLocation {
                model_id: model.id.clone(),
                entity: None,
                path: vec!["subject".into()],
            },
            None,
        ),
        None,
    );
    if !d.items.is_empty() {
        return ProposalResult {
            plan: Err(d.items),
            comparisons: vec![],
        };
    }
    let composition = composition.expect("successful composition");
    let element = model
        .elements
        .iter()
        .find(|e| e.id == subject.id)
        .expect("validated subject");
    let mut p = Proposal {
        state,
        source,
        diagnostics: d,
        claimed: HashSet::new(),
        comparisons: vec![],
        operations: vec![],
        updates: vec![],
    };
    for rule in &ordered {
        let origin = &rule.origin;
        if element.type_id != rule.subject_type.id {
            p.diagnostics.error(
                "plan.inapplicable-rule",
                vec!["rules".into(), origin.rule.id.as_str().into()],
                "Apply the rule only to its exact declared subject type.",
                Some(&ChangeOrigin::Generated(origin.clone())),
            );
            continue;
        }
        if rule.property_defaults {
            let definition = resolve_type_definition(&composition, &rule.subject_type)
                .expect("validated rule type");
            for prop in definition.properties {
                if let Some(value) = prop.default_value {
                    p.output(
                        ChangeTarget::Property {
                            subject: PropertySubject::Element(subject.clone()),
                            property: prop.id,
                        },
                        ChangeSnapshot::Property(value),
                        origin,
                    );
                }
            }
        }
        for m in &rule.members {
            let id = generated_member_identity(
                model.id.as_str(),
                subject.id.as_str(),
                &origin.pack.id,
                &origin.rule.id,
                &m.key,
            );
            let member = ModelMember {
                id: id.clone(),
                type_id: m.member_type.id.clone(),
                name: m.name.clone(),
                owner: subject.clone(),
                properties: m.properties.clone(),
            };
            p.output(
                ChangeTarget::Member(id),
                ChangeSnapshot::Member(member),
                origin,
            );
        }
    }
    for b in &state.baselines {
        let selected = rules
            .iter()
            .any(|r| r.origin.pack.id == b.origin.pack.id && r.origin.rule.id == b.origin.rule.id);
        let belongs = match &b.target {
            ChangeTarget::Property { subject: s, .. } => {
                matches!(s,PropertySubject::Element(e) if e==subject)
            }
            ChangeTarget::Member(_) => {
                matches!(&b.snapshot,ChangeSnapshot::Member(m) if m.owner==*subject)
            }
        };
        let key = b.target.key();
        if selected && belongs && !p.claimed.contains(&key) {
            p.comparisons.push(GenerationComparison {
                target: b.target.clone(),
                baseline: Some(b.snapshot.clone()),
                current: b.target.current(model),
                proposed: ChangeSnapshot::Absent,
                decision: GenerationDecision::Conflict,
            });
            p.diagnostics.error(
                "plan.retired-output",
                vec!["outputs".into(),key.as_str().into()],
                "A selected rule no longer proposes this prior output. Keep or retire it through a separately reviewed change; no automatic deletion is allowed.",
                Some(&ChangeOrigin::Generated(b.origin.clone())),
            );
        }
    }
    let plan = if p.diagnostics.items.is_empty() {
        Ok(ChangePlan {
            id: plan_id.into(),
            model_id: model.id.clone(),
            expected_revision: model.revision.clone(),
            next_revision: next_revision.clone(),
            source: source.clone(),
            rules: ordered.into_iter().cloned().collect(),
            operations: p.operations,
            baseline_updates: p.updates,
        })
    } else {
        Err(p.diagnostics.items)
    };
    ProposalResult {
        plan,
        comparisons: p.comparisons,
    }
}
