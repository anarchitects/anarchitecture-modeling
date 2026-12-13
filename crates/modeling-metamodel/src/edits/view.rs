use super::stage::{Field, Guard, Owner, Stage, upsert};
use super::*;
pub(super) fn scope(
    edit: &DocumentEdit,
) -> Option<(ViewReference, Option<ViewOccurrenceIdentity>)> {
    match edit {
        DocumentEdit::CreateView(v) | DocumentEdit::RemoveView(v) => Some((v.reference(), None)),
        DocumentEdit::RenameView { view, .. } => Some((view.clone(), None)),
        DocumentEdit::Occurrence { view, edit } => {
            Some((view.clone(), Some(edit.basis().identity())))
        }
        _ => None,
    }
}
const VIEW_OVERLAP: &str = "Use one write per view field/occurrence; whole-view edits cannot overlap other edits to that view.";
const SEMANTIC_OVERLAP: &str =
    "Use one unambiguous write per field; whole-record and field writes cannot overlap.";
impl<T> Stage<'_, T> {
    pub(super) fn view_edit(&mut self, edit: &DocumentEdit, cleanup: bool) -> Guard {
        let Some((reference, _)) = scope(edit) else {
            return Err((
                "command.unsupported-operation",
                "The view executor accepts only view/occurrence edits; semantic changes use their dedicated executor.",
            ));
        };
        if !cleanup && reference.model_id != self.original.model.id {
            return Err((
                "command.precondition",
                "Select a view in the current model.",
            ));
        }
        let owner = Owner::View(reference.clone());
        let overlap = if cleanup {
            SEMANTIC_OVERLAP
        } else {
            VIEW_OVERLAP
        };
        let original = self
            .original
            .views
            .iter()
            .find(|v| v.id == reference.id && v.model_id == reference.model_id);
        if let DocumentEdit::CreateView(bound) = edit {
            if original.is_some()
                || crate::checks::blank(&bound.view.name)
                || bound.bindings.iter().any(|b| b.view != reference)
            {
                return Err((
                    "command.precondition",
                    "Create an absent named view with only its own explicit notation bindings.",
                ));
            }
            self.touch(owner, Field::Whole, overlap)?;
            self.candidate.views.push(bound.view.clone());
            self.candidate
                .notation_bindings
                .extend_from_slice(&bound.bindings);
            return Ok(());
        }
        let missing = match edit {
            DocumentEdit::RemoveView(_) if cleanup => {
                "Review the exact view and its complete notation bindings before removing it."
            }
            DocumentEdit::Occurrence { .. } if cleanup => {
                "Review one exact occurrence and its notation binding."
            }
            _ => {
                "Resolve one view in the original checkpoint; a newly created view must include its complete initial content."
            }
        };
        let original = original.ok_or(("command.precondition", missing))?;
        let index = self
            .candidate
            .views
            .iter()
            .position(|v| v.id == reference.id);
        if !cleanup && index.is_none() {
            return Err((
                "command.overlap",
                "A removed view cannot receive another edit in the same batch.",
            ));
        }
        match edit {
            DocumentEdit::RemoveView(expected) => {
                let bindings = self
                    .original
                    .notation_bindings
                    .iter()
                    .filter(|b| b.view == reference)
                    .cloned()
                    .collect();
                if &(BoundView {
                    view: original.clone(),
                    bindings,
                }) != expected
                {
                    return Err((
                        "command.precondition",
                        if cleanup {
                            missing
                        } else {
                            "Review the complete view, including its connectors and exact notation bindings."
                        },
                    ));
                }
                self.touch(owner, Field::Whole, overlap)?;
                self.candidate.views.remove(index.expect("guarded view"));
                self.candidate
                    .notation_bindings
                    .retain(|b| b.view != reference);
            }
            DocumentEdit::RenameView {
                expected, value, ..
            } => {
                if &original.name != expected || crate::checks::blank(value) {
                    return Err((
                        "command.precondition",
                        "Guard the exact original view name and supply a nonblank replacement.",
                    ));
                }
                self.touch(owner, Field::Name, overlap)?;
                self.candidate.views[index.expect("guarded view")].name = value.clone();
            }
            DocumentEdit::Occurrence { edit, .. } => {
                let basis = edit.basis();
                let identity = basis.identity();
                let found = match &identity {
                    ViewOccurrenceIdentity::Element(id) => original
                        .elements
                        .iter()
                        .find(|o| o.id == *id)
                        .cloned()
                        .map(DocumentOccurrence::from),
                    ViewOccurrenceIdentity::Connector(id) => original
                        .connectors
                        .iter()
                        .find(|o| o.id == *id)
                        .cloned()
                        .map(DocumentOccurrence::from),
                };
                let expected = match edit {
                    OccurrenceEdit::Add { .. } => None,
                    _ => Some(basis),
                };
                if found.as_ref() != expected {
                    return Err((
                        "command.precondition",
                        if cleanup {
                            missing
                        } else {
                            "Use an absent occurrence identity or guard the exact original occurrence in this view and kind."
                        },
                    ));
                }
                if let OccurrenceEdit::Replace { value, .. } = edit
                    && (value.identity() != identity || value.target() != basis.target())
                {
                    return Err((
                        "command.conversion",
                        "Keep occurrence kind, identity and semantic target; replacement only changes presentation and corresponding endpoint occurrences.",
                    ));
                }
                let matches =
                    |b: &OccurrenceNotationBinding| b.view == reference && b.occurrence == identity;
                if let OccurrenceEdit::Remove { notation, .. } = edit {
                    let mut bindings = self
                        .original
                        .notation_bindings
                        .iter()
                        .filter(|b| matches(b));
                    if bindings.next().map(|b| &b.notation) != Some(notation)
                        || bindings.next().is_some()
                    {
                        return Err((
                            "command.precondition",
                            if cleanup {
                                missing
                            } else {
                                "Guard the exact notation binding when removing this occurrence."
                            },
                        ));
                    }
                }
                self.touch(owner, Field::Occurrence(identity.clone()), overlap)?;
                let dest = &mut self.candidate.views[index.expect("guarded occurrence view")];
                match edit {
                    OccurrenceEdit::Add { value, .. } | OccurrenceEdit::Replace { value, .. } => {
                        match value {
                            DocumentOccurrence::Element(e) => {
                                upsert(&mut dest.elements, |o| o.id == e.id, e)
                            }
                            DocumentOccurrence::Connector(c) => {
                                upsert(&mut dest.connectors, |o| o.id == c.id, c)
                            }
                        }
                    }
                    OccurrenceEdit::Remove { .. } => match &identity {
                        ViewOccurrenceIdentity::Element(id) => {
                            dest.elements.retain(|o| o.id != *id)
                        }
                        ViewOccurrenceIdentity::Connector(id) => {
                            dest.connectors.retain(|o| o.id != *id)
                        }
                    },
                }
                match edit {
                    OccurrenceEdit::Add { notation, .. } => {
                        self.candidate
                            .notation_bindings
                            .push(OccurrenceNotationBinding {
                                view: reference,
                                occurrence: identity,
                                notation: notation.clone(),
                            })
                    }
                    OccurrenceEdit::Remove { .. } => {
                        self.candidate.notation_bindings.retain(|b| !matches(b))
                    }
                    _ => {}
                }
            }
            _ => unreachable!("supported view edit"),
        }
        Ok(())
    }
}
