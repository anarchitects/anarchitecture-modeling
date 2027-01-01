use super::*;
use crate::guards::subject_reference;

#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub enum DeletionCoverage {
    Complete,
    Partial,
    NotApplicable,
}
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct DeletionImpact {
    pub coverage: DeletionCoverage,
    pub dependents: Vec<EditLocation>,
}

/// One typed reference and the proposed operations that can edit its owner.
/// Zero or multiple candidates require a host decision. Matching does not
/// prove that a replacement actually clears this reference.
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct DeletionDependent {
    pub location: EditLocation,
    pub candidate_indexes: Vec<usize>,
}

/// Advisory inspection of a removal in the original, ordered edit batch.
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct DeletionInspection {
    pub operation_index: usize,
    pub coverage: DeletionCoverage,
    pub dependents: Vec<DeletionDependent>,
}

#[derive(Clone, PartialEq)]
enum Target {
    Entity(ModelEntityReference),
    View(ViewId),
    Occurrence(ViewId, ViewOccurrenceIdentity),
}
enum Removal {
    Target(Target),
    Constraint,
}
fn removal(edit: &DocumentEdit, model: &ModelId) -> Option<Removal> {
    Some(match edit {
        DocumentEdit::Entity(RecordEdit::Remove(e)) => {
            Removal::Target(Target::Entity(e.reference(model)))
        }
        DocumentEdit::RemoveView(v) => Removal::Target(Target::View(v.view.id.clone())),
        DocumentEdit::Occurrence {
            view,
            edit: OccurrenceEdit::Remove { expected, .. },
        } => Removal::Target(Target::Occurrence(view.id.clone(), expected.identity())),
        DocumentEdit::Constraint(RecordEdit::Remove(_)) => Removal::Constraint,
        _ => return None,
    })
}
#[derive(Clone)]
enum Dependent {
    Entity(ModelEntityReference, Option<String>),
    Constraint(usize),
    Occurrence(ViewId, ViewOccurrenceIdentity),
    Binding(ViewId, ViewOccurrenceIdentity),
    Baseline,
}
struct Use {
    target: Target,
    location: EditLocation,
    owner: Dependent,
}
struct References<'a> {
    model: &'a ModelId,
    uses: Vec<Use>,
}
impl References<'_> {
    fn add(&mut self, target: Target, location: EditLocation, owner: &Dependent) {
        self.uses.push(Use {
            target,
            location,
            owner: owner.clone(),
        });
    }
    fn entity(
        &mut self,
        reference: &ModelEntityReference,
        location: EditLocation,
        owner: &Dependent,
    ) {
        let model = match reference {
            ModelEntityReference::Element(r) => &r.model_id,
            ModelEntityReference::Member(r) => &r.model_id,
            ModelEntityReference::Relationship(r) => &r.model_id,
            ModelEntityReference::Model(_) => return,
        };
        if model == self.model {
            self.add(Target::Entity(reference.clone()), location, owner)
        }
    }
    fn value(&mut self, value: &ModelValue, location: EditLocation, owner: &Dependent) {
        match value {
            ModelValue::Reference(r) => self.entity(r, location.child("value"), owner),
            ModelValue::List(items) => {
                for (i, item) in items.iter().enumerate() {
                    self.value(item, location.child("items").child(i), owner)
                }
            }
            ModelValue::Record(fields) => {
                for (k, v) in fields.iter() {
                    self.value(v, location.child("fields").child(k), owner)
                }
            }
            ModelValue::Scalar(_) => {}
        }
    }
    fn properties(&mut self, props: &ModelProperties, location: EditLocation, owner: &Dependent) {
        for (k, v) in props.iter() {
            let field_owner = match owner {
                Dependent::Entity(r, _) => Dependent::Entity(r.clone(), Some(k.into())),
                _ => owner.clone(),
            };
            self.value(v, location.child(k), &field_owner)
        }
    }
}
fn references<T>(s: &DocumentSnapshot<T>, baselines: &[GeneratedBaseline]) -> Vec<Use> {
    let model = &s.model;
    let mut refs = References {
        model: &model.id,
        uses: vec![],
    };
    let root = |section| EditLocation::new(&model.id, section, vec![]);
    let entities = root(EditSection::Model);
    for (i, e) in model.elements.iter().enumerate() {
        let owner = Dependent::Entity(
            ModelEntityReference::Element(ElementReference {
                model_id: model.id.clone(),
                id: e.id.clone(),
            }),
            None,
        );
        let at = entities.child("elements").child(i);
        if let Container::Element(parent) = &e.container {
            refs.entity(
                &ModelEntityReference::Element(parent.clone()),
                at.child("container"),
                &owner,
            )
        }
        refs.properties(&e.properties, at.child("properties"), &owner);
    }
    for (i, m) in model.members.iter().enumerate() {
        let owner = Dependent::Entity(
            ModelEntityReference::Member(MemberReference {
                model_id: model.id.clone(),
                id: m.id.clone(),
            }),
            None,
        );
        let at = entities.child("members").child(i);
        refs.entity(
            &ModelEntityReference::Element(m.owner.clone()),
            at.child("owner"),
            &owner,
        );
        refs.properties(&m.properties, at.child("properties"), &owner);
    }
    for (i, r) in model.relationships.iter().enumerate() {
        let owner = Dependent::Entity(
            ModelEntityReference::Relationship(RelationshipReference {
                model_id: model.id.clone(),
                id: r.id.clone(),
            }),
            None,
        );
        let at = entities.child("relationships").child(i);
        refs.entity(
            &ModelEntityReference::Element(r.source.clone()),
            at.child("source"),
            &owner,
        );
        refs.entity(
            &ModelEntityReference::Element(r.target.clone()),
            at.child("target"),
            &owner,
        );
        refs.properties(&r.properties, at.child("properties"), &owner);
    }
    for (i, b) in s.constraints.iter().enumerate() {
        let owner = Dependent::Constraint(i);
        let at = root(EditSection::Constraints).child(i);
        refs.entity(&b.subject, at.child("subject"), &owner);
        let instance = at.child("instance");
        for (ri, role) in b.instance.roles.iter().enumerate() {
            let members = instance
                .child("roles")
                .child(ri)
                .child("group")
                .child("members");
            for (mi, m) in role.group.members.iter().enumerate() {
                refs.entity(
                    &ModelEntityReference::Member(m.clone()),
                    members.child(mi),
                    &owner,
                )
            }
        }
        refs.properties(&b.instance.parameters, instance.child("parameters"), &owner);
    }
    for (vi, v) in s.views.iter().enumerate() {
        let location = |collection: &str, i, identity| EditLocation {
            view: Some(ViewReference {
                model_id: v.model_id.clone(),
                id: v.id.clone(),
            }),
            occurrence: Some(identity),
            ..root(EditSection::Views)
                .child(vi)
                .child(collection)
                .child(i)
        };
        for (i, o) in v.elements.iter().enumerate() {
            let id = ViewOccurrenceIdentity::Element(o.id.clone());
            let at = location("elements", i, id.clone());
            let owner = Dependent::Occurrence(v.id.clone(), id);
            refs.add(Target::View(v.id.clone()), at.clone(), &owner);
            refs.entity(
                &ModelEntityReference::Element(o.target.clone()),
                at.child("target"),
                &owner,
            );
        }
        for (i, o) in v.connectors.iter().enumerate() {
            let id = ViewOccurrenceIdentity::Connector(o.id.clone());
            let at = location("connectors", i, id.clone());
            let owner = Dependent::Occurrence(v.id.clone(), id);
            refs.add(Target::View(v.id.clone()), at.clone(), &owner);
            refs.entity(
                &ModelEntityReference::Relationship(o.target.clone()),
                at.child("target"),
                &owner,
            );
            for (key, end) in [("source", &o.source), ("destination", &o.destination)] {
                refs.add(
                    Target::Occurrence(
                        end.view.id.clone(),
                        ViewOccurrenceIdentity::Element(end.id.clone()),
                    ),
                    at.child(key),
                    &owner,
                );
            }
        }
    }
    for (i, b) in s.notation_bindings.iter().enumerate() {
        let owner = Dependent::Binding(b.view.id.clone(), b.occurrence.clone());
        let at = EditLocation {
            view: Some(b.view.clone()),
            occurrence: Some(b.occurrence.clone()),
            ..root(EditSection::NotationBindings).child(i)
        };
        refs.add(Target::View(b.view.id.clone()), at.clone(), &owner);
        refs.add(
            Target::Occurrence(b.view.id.clone(), b.occurrence.clone()),
            at,
            &owner,
        );
    }
    for (i, b) in baselines.iter().enumerate() {
        let at = root(EditSection::Baselines).child(i);
        let owner = Dependent::Baseline;
        match &b.target {
            ChangeTarget::Member(id) => refs.entity(
                &ModelEntityReference::Member(MemberReference {
                    model_id: model.id.clone(),
                    id: id.clone(),
                }),
                at.child("target"),
                &owner,
            ),
            ChangeTarget::Property { subject, .. } => refs.entity(
                &subject_reference(subject),
                at.child("target").child("subject"),
                &owner,
            ),
        }
        let value = at.child("snapshot").child("value");
        match &b.snapshot {
            ChangeSnapshot::Property(v) => refs.value(v, value, &owner),
            ChangeSnapshot::Member(m) => {
                refs.entity(
                    &ModelEntityReference::Element(m.owner.clone()),
                    value.child("owner"),
                    &owner,
                );
                refs.properties(&m.properties, value.child("properties"), &owner);
            }
            ChangeSnapshot::Absent => {}
        }
    }
    refs.uses
}

fn coverage<T>(snapshot: &DocumentSnapshot<T>) -> DeletionCoverage {
    if snapshot.extensions.is_empty() {
        DeletionCoverage::Complete
    } else {
        DeletionCoverage::Partial
    }
}

fn dependents<'a>(removal: &'a Removal, uses: &'a [Use]) -> impl Iterator<Item = &'a Use> {
    uses.iter()
        .filter(|u| matches!(removal, Removal::Target(t) if u.target == *t))
}

/// Inspect all removals against the same checkpoint, in input order. Each
/// candidate index refers to the full batch, including non-removal edits.
/// Uses the same owner matching as [`review_deletion`]. No edit is selected,
/// validated or applied. Recompute after changing the revision or edit order.
pub fn inspect_document_deletions<T, R>(
    checkpoint: &EditCheckpoint<T, R>,
    edits: &[DocumentEdit],
) -> Vec<DeletionInspection> {
    let snapshot = &checkpoint.snapshot;
    let mut uses = None;
    edits
        .iter()
        .enumerate()
        .filter_map(|(operation_index, edit)| {
            let target = removal(edit, &snapshot.model.id)?;
            let uses = uses.get_or_insert_with(|| references(snapshot, &checkpoint.baselines));
            let dependents = dependents(&target, uses)
                .map(|u| DeletionDependent {
                    location: u.location.clone(),
                    candidate_indexes: edits
                        .iter()
                        .enumerate()
                        .filter_map(|(i, op)| covers(op, &u.owner, snapshot).then_some(i))
                        .collect(),
                })
                .collect();
            Some(DeletionInspection {
                operation_index,
                coverage: coverage(snapshot),
                dependents,
            })
        })
        .collect()
}

/// Inspect active typed references at this revision, including generated baselines.
/// Historical receipts and opaque extension payloads are never traversed.
pub fn inspect_document_deletion<T, R>(
    checkpoint: &EditCheckpoint<T, R>,
    edit: &DocumentEdit,
) -> DeletionImpact {
    inspect(&checkpoint.snapshot, &checkpoint.baselines, edit)
}
pub(super) fn inspect<T>(
    snapshot: &DocumentSnapshot<T>,
    baselines: &[GeneratedBaseline],
    edit: &DocumentEdit,
) -> DeletionImpact {
    let Some(removal) = removal(edit, &snapshot.model.id) else {
        return DeletionImpact {
            coverage: DeletionCoverage::NotApplicable,
            dependents: vec![],
        };
    };
    let dependents = match removal {
        Removal::Target(target) => references(snapshot, baselines)
            .into_iter()
            .filter(|u| u.target == target)
            .map(|u| u.location)
            .collect(),
        Removal::Constraint => vec![],
    };
    DeletionImpact {
        coverage: coverage(snapshot),
        dependents,
    }
}
fn covers<T>(edit: &DocumentEdit, owner: &Dependent, s: &DocumentSnapshot<T>) -> bool {
    match owner {
        Dependent::Baseline => false,
        Dependent::Constraint(i) => {
            matches!(edit,DocumentEdit::Constraint(RecordEdit::Remove(e)|RecordEdit::Replace{expected:e,..}) if e==&s.constraints[*i])
        }
        Dependent::Entity(r, property) => match edit {
            DocumentEdit::Entity(
                RecordEdit::Remove(e) | RecordEdit::Replace { expected: e, .. },
            ) => e.reference(&s.model.id) == *r,
            DocumentEdit::SetProperty(write) => {
                write.target == *r && Some(&write.property) == property.as_ref()
            }
            _ => false,
        },
        Dependent::Binding(view, id) | Dependent::Occurrence(view, id) => match edit {
            DocumentEdit::RemoveView(v) => v.view.id == *view,
            DocumentEdit::Occurrence {
                view: v,
                edit: OccurrenceEdit::Remove { expected, .. },
            } => v.id == *view && expected.identity() == *id,
            DocumentEdit::Occurrence {
                view: v,
                edit: OccurrenceEdit::Replace { expected, .. },
            } => {
                matches!(owner, Dependent::Occurrence(..))
                    && v.id == *view
                    && expected.identity() == *id
            }
            _ => false,
        },
    }
}
pub(super) fn review<T>(
    snapshot: &DocumentSnapshot<T>,
    baselines: &[GeneratedBaseline],
    command_id: &str,
    edits: &[DocumentEdit],
    reviews: &[DeletionReview],
) -> Vec<EditDiagnostic> {
    review_deletion(snapshot, baselines, edits, reviews)
        .into_iter()
        .map(|issue| {
            let index = match issue.position {
                ReviewPosition::Edit(i) => i,
                ReviewPosition::Review(i) => reviews[i].operation_index,
            };
            EditDiagnostic {
                command_id: command_id.into(),
                code: "command.deletion-review",
                severity: Severity::Error,
                message: issue.message,
                location: issue.location.unwrap_or_else(|| {
                    EditLocation::new(
                        &snapshot.model.id,
                        EditSection::Command,
                        vec!["deletionReviews".into(), index.into()],
                    )
                }),
            }
        })
        .collect()
}

#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub enum ReviewPosition {
    Edit(usize),
    Review(usize),
}
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct DeletionReviewIssue {
    pub position: ReviewPosition,
    pub message: &'static str,
    pub location: Option<EditLocation>,
}
/// Review positions retain the source of a malformed operation index for language bindings.
pub fn review_deletion<T>(
    snapshot: &DocumentSnapshot<T>,
    baselines: &[GeneratedBaseline],
    edits: &[DocumentEdit],
    reviews: &[DeletionReview],
) -> Vec<DeletionReviewIssue> {
    let model = &snapshot.model.id;
    let removals: Vec<_> = edits
        .iter()
        .enumerate()
        .filter_map(|(i, e)| removal(e, model).map(|r| (i, r)))
        .collect();
    let mut errors = Vec::new();
    let mut report = |position, message, location| {
        errors.push(DeletionReviewIssue {
            position,
            message,
            location,
        })
    };
    for (i, r) in reviews.iter().enumerate() {
        if !removals.iter().any(|(i, _)| *i == r.operation_index) {
            report(
                ReviewPosition::Review(i),
                "Attach a deletion review only to an actual removal operation.",
                None,
            )
        }
    }
    if removals.is_empty() {
        return errors;
    }
    let uses = references(snapshot, baselines);
    for (i, removal) in removals {
        let mut reviews = reviews.iter().filter(|r| r.operation_index == i);
        let first = reviews.next();
        let Some(review) = first.filter(|_| reviews.next().is_none()) else {
            report(
                ReviewPosition::Edit(i),
                "Supply exactly one complete deletion-impact review, including an empty review when there are no dependents.",
                None,
            );
            continue;
        };
        let expected: Vec<_> = dependents(&removal, &uses).collect();
        if review.dependents.len() != expected.len() {
            report(
                ReviewPosition::Edit(i),
                "Recompute every dependent location against the reviewed revision; impact is missing or duplicated.",
                None,
            );
            continue;
        }
        for u in expected {
            let mut matching = review
                .dependents
                .iter()
                .filter(|r| r.location == u.location);
            let first = matching.next();
            let Some(declared) = first.filter(|_| matching.next().is_none()) else {
                report(
                    ReviewPosition::Edit(i),
                    "Include this exact dependent reference once in the deletion review.",
                    Some(u.location.clone()),
                );
                continue;
            };
            let mut seen = std::collections::HashSet::new();
            if declared.resolved_by.is_empty()
                || declared.resolved_by.iter().any(|j| {
                    !seen.insert(j)
                        || !edits
                            .get(*j)
                            .is_some_and(|edit| covers(edit, &u.owner, snapshot))
                })
            {
                report(
                    ReviewPosition::Edit(i),
                    "List explicit same-batch operations that edit or remove this dependent; no cascade or guessed resolution is allowed.",
                    Some(u.location.clone()),
                );
            }
        }
    }
    errors
}
