use super::*;

#[derive(PartialEq)]
pub(super) enum Owner {
    Entity(ModelEntityReference),
    View(ViewReference),
}
#[derive(PartialEq)]
pub(super) enum Field {
    Whole,
    Name,
    Property(String),
    Occurrence(ViewOccurrenceIdentity),
}
pub(super) struct Stage<'a, T> {
    pub original: &'a DocumentSnapshot<T>,
    pub candidate: DocumentSnapshot<T>,
    touched: Vec<(Owner, Field)>,
    slots: Vec<Option<ConstraintBinding>>,
    added: Vec<ConstraintBinding>,
    changed_slots: Vec<usize>,
}
type Failure = (&'static str, &'static str);
pub(super) type Guard = Result<(), Failure>;

impl<T> Stage<'_, T> {
    pub(super) fn for_editable<'a>(
        snapshot: &'a DocumentSnapshot<T>,
        assessment: &EditAssessment,
    ) -> Option<Stage<'a, T>> {
        if assessment.status != AssessmentStatus::Valid
            || assessment.lifecycle != LifecycleStatus::Valid
            || !snapshot.extensions.is_empty()
        {
            return None;
        }
        Some(Self::after_admission(snapshot))
    }
    pub(super) fn after_admission(snapshot: &DocumentSnapshot<T>) -> Stage<'_, T> {
        debug_assert!(snapshot.extensions.is_empty());
        Stage {
            original: snapshot,
            candidate: DocumentSnapshot {
                model: snapshot.model.clone(),
                profile: snapshot.profile.clone(),
                views: snapshot.views.clone(),
                notation_bindings: snapshot.notation_bindings.clone(),
                constraints: vec![], // Assembled from original slots after all guards have run.
                extensions: vec![],  // An opaque envelope always prevents fresh strict edits.
            },
            touched: vec![],
            slots: snapshot.constraints.iter().cloned().map(Some).collect(),
            added: vec![],
            changed_slots: vec![],
        }
    }
    pub(super) fn touch(&mut self, owner: Owner, field: Field, message: &'static str) -> Guard {
        if self.touched.iter().any(|(o, f)| {
            o == &owner && (f == &Field::Whole || field == Field::Whole || f == &field)
        }) {
            return Err(("command.overlap", message));
        }
        self.touched.push((owner, field));
        Ok(())
    }
    fn entity_touch(&mut self, reference: &ModelEntityReference, field: Field) -> Guard {
        self.touch(
            Owner::Entity(reference.clone()),
            field,
            "Use one unambiguous write per field; whole-record and field writes cannot overlap.",
        )
    }
    pub(super) fn finish(mut self) -> DocumentSnapshot<T> {
        self.candidate.constraints = self.slots.into_iter().flatten().chain(self.added).collect();
        self.candidate
    }
    pub(super) fn semantic(&mut self, edit: &DocumentEdit) -> Guard {
        match edit {
            DocumentEdit::Entity(record) => self.entity(record),
            DocumentEdit::Rename {
                target,
                expected,
                value,
            } => self.rename(target, expected, value),
            DocumentEdit::SetProperty(write) => self.property(write),
            DocumentEdit::Constraint(record) => self.constraint(record),
            DocumentEdit::RemoveView(_)
            | DocumentEdit::Occurrence {
                edit: OccurrenceEdit::Remove { .. },
                ..
            } => self.view_edit(edit, true),
            _ => Err((
                "command.unsupported-operation",
                "This semantic executor supports authored semantic/constraint edits and explicit view removals only; use the later view/default/undo executors for other intent.",
            )),
        }
    }
    fn entity(&mut self, edit: &RecordEdit<DocumentEntity>) -> Guard {
        let model = &self.original.model;
        let basis = edit.basis();
        let reference = basis.reference(&model.id);
        let current = match &reference {
            ModelEntityReference::Element(r) => model
                .elements
                .iter()
                .find(|e| e.id == r.id)
                .cloned()
                .map(DocumentEntity::Element),
            ModelEntityReference::Member(r) => model
                .members
                .iter()
                .find(|e| e.id == r.id)
                .cloned()
                .map(DocumentEntity::Member),
            ModelEntityReference::Relationship(r) => model
                .relationships
                .iter()
                .find(|e| e.id == r.id)
                .cloned()
                .map(DocumentEntity::Relationship),
            ModelEntityReference::Model(_) => unreachable!("entity edit"),
        };
        let expected = match edit {
            RecordEdit::Create(_) => None,
            _ => Some(basis),
        };
        if current.as_ref() != expected {
            return Err((
                "command.precondition",
                "Use the exact existing entity or an absent identity, as reviewed in the original snapshot.",
            ));
        }
        if let RecordEdit::Replace { expected, value } = edit {
            let compatible = match (expected, value) {
                (DocumentEntity::Element(a), DocumentEntity::Element(b)) => {
                    a.id == b.id && a.type_id == b.type_id
                }
                (DocumentEntity::Member(a), DocumentEntity::Member(b)) => {
                    a.id == b.id && a.type_id == b.type_id && a.owner == b.owner
                }
                (DocumentEntity::Relationship(a), DocumentEntity::Relationship(b)) => {
                    a.id == b.id && a.type_id == b.type_id
                }
                _ => false,
            };
            if !compatible {
                return Err((
                    "command.conversion",
                    "Keep identity, type and member owner; conversions require a separate contract.",
                ));
            }
        }
        self.entity_touch(&reference, Field::Whole)?;
        let value = match edit {
            RecordEdit::Create(v) | RecordEdit::Replace { value: v, .. } => Some(v),
            RecordEdit::Remove(_) => None,
        };
        let candidate = &mut self.candidate.model;
        match (reference, value) {
            (ModelEntityReference::Element(r), Some(DocumentEntity::Element(e))) => {
                upsert(&mut candidate.elements, |x| x.id == r.id, e)
            }
            (ModelEntityReference::Member(r), Some(DocumentEntity::Member(e))) => {
                upsert(&mut candidate.members, |x| x.id == r.id, e)
            }
            (ModelEntityReference::Relationship(r), Some(DocumentEntity::Relationship(e))) => {
                upsert(&mut candidate.relationships, |x| x.id == r.id, e)
            }
            (ModelEntityReference::Element(r), None) => candidate.elements.retain(|e| e.id != r.id),
            (ModelEntityReference::Member(r), None) => candidate.members.retain(|e| e.id != r.id),
            (ModelEntityReference::Relationship(r), None) => {
                candidate.relationships.retain(|e| e.id != r.id)
            }
            _ => unreachable!("guarded entity kind"),
        }
        Ok(())
    }
    fn rename(&mut self, target: &PropertySubject, expected: &str, value: &str) -> Guard {
        let model = &self.original.model;
        let name = match target {
            PropertySubject::Element(r) if r.model_id == model.id => model
                .elements
                .iter()
                .find(|e| e.id == r.id)
                .map(|e| &e.name),
            PropertySubject::Member(r) if r.model_id == model.id => {
                model.members.iter().find(|e| e.id == r.id).map(|e| &e.name)
            }
            _ => None,
        }
        .ok_or(UNRESOLVED)?;
        if name != expected || crate::checks::blank(value) {
            return Err((
                "command.precondition",
                "Supply the exact prior name and a nonblank replacement.",
            ));
        }
        self.entity_touch(&crate::guards::subject_reference(target), Field::Name)?;
        let candidate = &mut self.candidate.model;
        let name = match target {
            PropertySubject::Element(r) => candidate
                .elements
                .iter_mut()
                .find(|e| e.id == r.id)
                .map(|e| &mut e.name),
            PropertySubject::Member(r) => candidate
                .members
                .iter_mut()
                .find(|e| e.id == r.id)
                .map(|e| &mut e.name),
        }
        .expect("guarded disjoint edit");
        value.clone_into(name);
        Ok(())
    }
    fn property(&mut self, write: &PropertyEdit) -> Guard {
        let model = &self.original.model;
        let properties = match &write.target {
            ModelEntityReference::Element(r) if r.model_id == model.id => model
                .elements
                .iter()
                .find(|e| e.id == r.id)
                .map(|e| &e.properties),
            ModelEntityReference::Member(r) if r.model_id == model.id => model
                .members
                .iter()
                .find(|e| e.id == r.id)
                .map(|e| &e.properties),
            ModelEntityReference::Relationship(r) if r.model_id == model.id => model
                .relationships
                .iter()
                .find(|e| e.id == r.id)
                .map(|e| &e.properties),
            _ => None,
        }
        .ok_or(UNRESOLVED)?;
        let before = properties
            .get(&write.property)
            .cloned()
            .map_or(PropertyState::Absent, PropertyState::Present);
        if !crate::guards::same_property_state(&before, &write.expected) {
            return Err((
                "command.precondition",
                "Guard the exact prior property presence/value.",
            ));
        }
        self.entity_touch(&write.target, Field::Property(write.property.clone()))?;
        let candidate = &mut self.candidate.model;
        let dest = match &write.target {
            ModelEntityReference::Element(r) => candidate
                .elements
                .iter_mut()
                .find(|e| e.id == r.id)
                .map(|e| &mut e.properties),
            ModelEntityReference::Member(r) => candidate
                .members
                .iter_mut()
                .find(|e| e.id == r.id)
                .map(|e| &mut e.properties),
            ModelEntityReference::Relationship(r) => candidate
                .relationships
                .iter_mut()
                .find(|e| e.id == r.id)
                .map(|e| &mut e.properties),
            _ => None,
        }
        .expect("guarded disjoint edit");
        match &write.value {
            PropertyState::Present(v) => {
                dest.insert(&write.property, v.clone());
            }
            PropertyState::Absent => {
                let old = std::mem::take(dest);
                for (k, v) in old.iter() {
                    if k != write.property {
                        dest.insert(k, v.clone());
                    }
                }
            }
        }
        Ok(())
    }
    fn constraint(&mut self, edit: &RecordEdit<ConstraintBinding>) -> Guard {
        let slot = self
            .original
            .constraints
            .iter()
            .position(|c| c == edit.basis());
        const GUARD: Failure = (
            "command.precondition",
            "Identify exactly one existing constraint binding or add an absent binding.",
        );
        const OVERLAP: Failure = (
            "command.overlap",
            "Use one unambiguous write per field; whole-record and field writes cannot overlap.",
        );
        match edit {
            RecordEdit::Create(v) => {
                if slot.is_some() {
                    return Err(GUARD);
                }
                if self.added.contains(v) {
                    return Err(OVERLAP);
                }
                self.added.push(v.clone());
            }
            _ => {
                let i = slot.ok_or(GUARD)?;
                if self.changed_slots.contains(&i) {
                    return Err(OVERLAP);
                }
                self.changed_slots.push(i);
                self.slots[i] = match edit {
                    RecordEdit::Replace { value, .. } => Some(value.clone()),
                    _ => None,
                };
            }
        }
        Ok(())
    }
}
pub(super) fn upsert<T: Clone>(values: &mut Vec<T>, matches: impl Fn(&T) -> bool, value: &T) {
    if let Some(slot) = values.iter_mut().find(|v| matches(v)) {
        *slot = value.clone()
    } else {
        values.push(value.clone())
    }
}
const UNRESOLVED: Failure = (
    "command.precondition",
    "Resolve one same-model subject in the original snapshot.",
);
