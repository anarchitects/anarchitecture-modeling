//! Headless authoring over a borrowed, strict Metamodel session.
//! The host supplies trusted definitions and canonical state. Only the host can
//! authorize and persist changes. Presentation-only interactions stay outside.
//!
//! [`Authoring::project`] exposes the checked session to a renderer without
//! applying edits or choosing any concrete presentation technology.
pub mod projection;

use modeling_core::*;
use modeling_metamodel::*;

/// Capabilities describe available interaction, never actor authorization.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub struct Capabilities {
    pub semantic: bool,
    pub views: bool,
}

/// Independent host selections, held fixed across preview and reconciliation.
pub struct Workbench<'a> {
    pub model: &'a ModelId,
    pub profile: &'a ComposedProfile,
    pub context: SessionContext<'a>,
    pub capabilities: Capabilities,
    pub history: DocumentHistoryPolicy,
}

#[derive(Debug, PartialEq)]
pub enum Refusal {
    WrongModel,
    Definitions(Vec<Diagnostic>),
    ProfileMismatch,
    Checkpoint(Box<EditAssessment>),
    History(Vec<SessionDiagnostic>),
    MissingTarget,
    UnsupportedTarget,
    Unavailable(Capabilities),
    ReceiptMissing,
    ReceiptConflict,
}

/// Scope and deletion evidence for a proposed action. Inspect before asking for
/// a deletion review. Only preparation tests the complete guarded transaction.
#[derive(Debug, PartialEq)]
pub struct Affordance {
    pub required: Capabilities,
    pub available: bool,
    pub deletions: Vec<(usize, DeletionImpact)>,
}

pub struct Authoring<'a, T> {
    workbench: &'a Workbench<'a>,
    session: &'a DocumentSession<T>,
    assessment: EditAssessment,
}

impl Workbench<'_> {
    /// Check the exact selected definitions, document and live history together.
    pub fn open<'a, T>(
        &'a self,
        session: &'a DocumentSession<T>,
    ) -> Result<Authoring<'a, T>, Refusal> {
        let checkpoint = &session.checkpoint;
        let snapshot = &checkpoint.snapshot;
        if snapshot.model.id != *self.model {
            return Err(Refusal::WrongModel);
        }
        let ctx = self.context.assessment;
        let selected =
            compose_modeling_profile(&snapshot.profile, ctx.packs).map_err(Refusal::Definitions)?;
        if selected != *self.profile {
            return Err(Refusal::ProfileMismatch);
        }
        let assessment = assess_session_checkpoint(checkpoint, ctx, self.context.external_evidence);
        if !assessment.allows_strict_candidate() {
            return Err(Refusal::Checkpoint(Box::new(assessment.into())));
        }
        let diagnostics = history_diagnostics(session);
        if !diagnostics.is_empty() {
            return Err(Refusal::History(diagnostics));
        }
        Ok(Authoring {
            workbench: self,
            session,
            assessment: assessment.into(),
        })
    }

    /// Check an accepted response from the trusted host. A later canonical
    /// revision can include the receipt. Never promote the preview or roll back
    /// later edits to the receipt's after-revision.
    pub fn reconcile<'a, T>(
        &'a self,
        submitted: &DocumentCommand,
        canonical: &'a DocumentSession<T>,
    ) -> Result<Authoring<'a, T>, Refusal> {
        let current = self.open(canonical)?;
        let receipt = canonical
            .checkpoint
            .commands
            .iter()
            .find(|r| r.command.id == submitted.id)
            .ok_or(Refusal::ReceiptMissing)?;
        if receipt.command != *submitted {
            return Err(Refusal::ReceiptConflict);
        }
        Ok(current)
    }
}

impl<T> Authoring<'_, T> {
    pub fn snapshot(&self) -> &DocumentSnapshot<T> {
        &self.session.checkpoint.snapshot
    }

    /// Resolve a selection to a guarded rename on the displayed revision.
    /// Relationships have no intrinsic name. Use a pack-defined property there.
    pub fn rename(
        &self,
        target: &ModelEntityReference,
        value: String,
    ) -> Result<DocumentEdit, Refusal> {
        let model = &self.snapshot().model;
        let (target, expected) = match target {
            ModelEntityReference::Element(r) if r.model_id == model.id => (
                PropertySubject::Element(r.clone()),
                model
                    .elements
                    .iter()
                    .find(|e| e.id == r.id)
                    .map(|e| &e.name),
            ),
            ModelEntityReference::Member(r) if r.model_id == model.id => (
                PropertySubject::Member(r.clone()),
                model.members.iter().find(|m| m.id == r.id).map(|m| &m.name),
            ),
            ModelEntityReference::Element(_) | ModelEntityReference::Member(_) => {
                return Err(Refusal::WrongModel);
            }
            _ => return Err(Refusal::UnsupportedTarget),
        };
        Ok(DocumentEdit::Rename {
            target,
            expected: expected.ok_or(Refusal::MissingTarget)?.clone(),
            value,
        })
    }

    /// Turn a completed drag into a durable occurrence edit. Selection,
    /// pointer movement and intermediate positions stay with the host.
    pub fn place(
        &self,
        target: &ElementOccurrenceReference,
        bounds: ViewBounds,
    ) -> Result<DocumentEdit, Refusal> {
        if target.view.model_id != self.snapshot().model.id {
            return Err(Refusal::WrongModel);
        }
        let current = self
            .snapshot()
            .views
            .iter()
            .find(|v| v.id == target.view.id)
            .and_then(|v| v.elements.iter().find(|e| e.id == target.id))
            .ok_or(Refusal::MissingTarget)?;
        let value = ElementOccurrence {
            bounds,
            ..current.clone()
        };
        Ok(DocumentEdit::Occurrence {
            view: target.view.clone(),
            edit: OccurrenceEdit::Replace {
                expected: current.clone().into(),
                value: value.into(),
            },
        })
    }

    /// Bind an intent once. Retain the returned command unchanged for retries.
    pub fn command(
        &self,
        id: String,
        actor: String,
        source: ChangeSource,
        next_revision: ModelRevision,
        intent: SessionIntent,
    ) -> DocumentCommand {
        let model = &self.snapshot().model;
        DocumentCommand {
            id,
            actor,
            source,
            model_id: model.id.clone(),
            expected_revision: model.revision.clone(),
            next_revision,
            intent,
        }
    }

    /// A reversal needs the capabilities of its actual inverse edits.
    pub fn inspect(&self, intent: &SessionIntent) -> Result<Affordance, Refusal> {
        let mut required = Capabilities::default();
        let reversal;
        let (edits, deletions) = match intent {
            SessionIntent::Edit { edits, .. } => {
                let deletions = edits
                    .iter()
                    .enumerate()
                    .filter_map(|(i, edit)| {
                        let impact = inspect_document_deletion(&self.session.checkpoint, edit);
                        (impact.coverage != DeletionCoverage::NotApplicable).then_some((i, impact))
                    })
                    .collect();
                (edits.as_slice(), deletions)
            }
            SessionIntent::Reverse {
                direction,
                transaction_id,
                ..
            } => {
                reversal = inspect_document_reversal(self.session, *direction, transaction_id)
                    .map_err(|d| Refusal::History(vec![*d]))?;
                required.semantic = !reversal.execution.baselines.is_empty();
                (reversal.execution.edits.as_slice(), reversal.deletions)
            }
            SessionIntent::ApplyDefaults(_) => {
                required.semantic = true;
                (&[][..], vec![])
            }
        };
        for edit in edits {
            match edit {
                DocumentEdit::CreateView(_)
                | DocumentEdit::RemoveView(_)
                | DocumentEdit::RenameView { .. }
                | DocumentEdit::Occurrence { .. } => required.views = true,
                DocumentEdit::Entity(_)
                | DocumentEdit::Constraint(_)
                | DocumentEdit::Rename { .. }
                | DocumentEdit::SetProperty(_) => required.semantic = true,
            }
        }
        let caps = self.workbench.capabilities;
        let available = (required.semantic || required.views)
            && (!required.semantic || caps.semantic)
            && (!required.views || caps.views);
        Ok(Affordance {
            required,
            available,
            deletions,
        })
    }

    /// Query an exact operation, including connection validity, without adopting
    /// the result. Retained retries go directly to the session identity check:
    /// a previously executed undo may no longer be eligible as a new action.
    pub fn prepare(&self, command: &DocumentCommand) -> Result<PrepareSessionResult<T>, Refusal> {
        let retained = self
            .session
            .checkpoint
            .commands
            .iter()
            .any(|r| r.command.id == command.id);
        if !retained {
            let action = self.inspect(&command.intent)?;
            if !action.available {
                return Err(Refusal::Unavailable(action.required));
            }
        }
        let ctx = &self.workbench.context;
        Ok(prepare_session_command(
            self.session,
            command,
            ctx.assessment,
            ctx.default_rules,
            ctx.external_evidence,
            self.workbench.history,
        ))
    }
}
