use super::*;

pub(super) fn inverse(edits: &[DocumentEdit]) -> Vec<DocumentEdit> {
    edits.iter().rev().map(DocumentEdit::inverse).collect()
}
pub(super) fn plan_execution(plan: &ChangePlan) -> DocumentExecution {
    let edits = plan
        .operations
        .iter()
        .map(|op| match &op.change {
            ModelChange::AddMember { member: m } => {
                DocumentEdit::Entity(RecordEdit::Create(DocumentEntity::Member(m.clone())))
            }
            ModelChange::UpdateMember {
                expected,
                member: m,
            } => DocumentEdit::Entity(RecordEdit::Replace {
                expected: DocumentEntity::Member(expected.clone()),
                value: DocumentEntity::Member(m.clone()),
            }),
            ModelChange::SetProperty {
                subject,
                property,
                expected,
                value,
            } => DocumentEdit::SetProperty(PropertyEdit {
                target: crate::guards::subject_reference(subject),
                property: property.clone(),
                expected: expected.clone(),
                value: PropertyState::Present(value.clone()),
            }),
        })
        .collect();
    let baselines = plan
        .baseline_updates
        .iter()
        .map(|u| BaselineChange {
            target: u.next.target.clone(),
            before: u.expected.clone(),
            after: Some(u.next.clone()),
        })
        .collect();
    DocumentExecution { edits, baselines }
}
pub(super) fn plan_inverse(changes: &[InverseModelChange]) -> Option<Vec<DocumentEdit>> {
    changes
        .iter()
        .map(|op| {
            Some(match op {
                InverseModelChange::RemoveAddedMember { id, expected } if id == &expected.id => {
                    DocumentEdit::Entity(RecordEdit::Remove(DocumentEntity::Member(
                        expected.clone(),
                    )))
                }
                InverseModelChange::RemoveAddedMember { .. } => return None,
                InverseModelChange::RestoreMember { expected, value } => {
                    DocumentEdit::Entity(RecordEdit::Replace {
                        expected: DocumentEntity::Member(expected.clone()),
                        value: DocumentEntity::Member(value.clone()),
                    })
                }
                InverseModelChange::RestoreProperty {
                    subject,
                    property,
                    expected,
                    value,
                } => DocumentEdit::SetProperty(PropertyEdit {
                    target: crate::guards::subject_reference(subject),
                    property: property.clone(),
                    expected: PropertyState::Present(expected.clone()),
                    value: value.clone(),
                }),
            })
        })
        .collect()
}
pub(super) fn reversal(receipt: &DocumentCommandReceipt) -> Option<DocumentExecution> {
    let edits = receipt.inverse.clone()?;
    let baselines = receipt
        .execution
        .iter()
        .flat_map(|e| e.baselines.iter().rev())
        .map(|b| BaselineChange {
            target: b.target.clone(),
            before: b.after.clone(),
            after: b.before.clone(),
        })
        .collect();
    Some(DocumentExecution { edits, baselines })
}
pub(super) fn transition(
    baselines: &[GeneratedBaseline],
    changes: &[BaselineChange],
) -> Option<Vec<GeneratedBaseline>> {
    let mut result = baselines.to_vec();
    for (i, c) in changes.iter().enumerate() {
        let mut matches = result
            .iter()
            .enumerate()
            .filter(|(_, b)| b.target == c.target);
        let prior = matches.next();
        if matches.next().is_some()
            || changes[..i].iter().any(|b| b.target == c.target)
            || prior.map(|(_, b)| b) != c.before.as_ref()
            || c.before.is_none() && c.after.is_none()
            || c.before.iter().chain(&c.after).any(|b| {
                b.target != c.target
                    || b.snapshot == ChangeSnapshot::Absent
                    || crate::checks::blank(&b.source.id)
                    || crate::checks::blank(&b.source.revision)
            })
        {
            return None;
        }
        match (prior.map(|(i, _)| i), &c.after) {
            (Some(i), Some(b)) => result[i] = b.clone(),
            (Some(i), None) => {
                result.remove(i);
            }
            (None, Some(b)) => result.push(b.clone()),
            (None, None) => unreachable!("empty transition rejected"),
        }
    }
    Some(result)
}
pub(super) fn coordinated(c: &DocumentCommand, p: &ChangePlan) -> bool {
    p.model_id == c.model_id
        && p.expected_revision == c.expected_revision
        && p.next_revision == c.next_revision
        && p.source == c.source
}

impl AppliedChangeRecord {
    pub(crate) fn has_exact_inverse(&self) -> bool {
        plan_inverse(&self.inverse) == Some(inverse(&plan_execution(&self.plan).edits))
    }
}
