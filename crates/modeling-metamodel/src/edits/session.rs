//! Strict, host-independent transaction preparation and live undo/redo.
use super::*;
use std::collections::{HashMap, HashSet};
mod execution;
mod history;
mod prepare;
pub use history::{assess_session_checkpoint, history_diagnostics, inspect_document_reversal};
pub(crate) use prepare::prepare_transaction;
pub use prepare::{prepare_session_command, replay_conflict};

/// Caller-supplied definitions and evidence for coordinated document transactions.
pub struct SessionContext<'a> {
    pub assessment: &'a AssessmentContext<'a>,
    pub default_rules: &'a [DefaultRule],
    pub external_evidence: Option<&'a ExternalEvidence>,
}

#[derive(Clone, Debug, PartialEq)]
pub struct DocumentCommand {
    pub id: String,
    pub model_id: ModelId,
    pub expected_revision: ModelRevision,
    pub next_revision: ModelRevision,
    pub actor: String,
    pub source: ChangeSource,
    pub intent: SessionIntent,
}
#[derive(Clone, Debug, PartialEq)]
pub enum SessionIntent {
    Edit {
        edits: Vec<DocumentEdit>,
        deletion_reviews: Vec<DeletionReview>,
    },
    ApplyDefaults(ChangePlan),
    Reverse {
        direction: Reversal,
        transaction_id: String,
        deletion_reviews: Option<Vec<DeletionReview>>,
    },
}
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Reversal {
    Undo,
    Redo,
}
#[derive(Clone, Debug, PartialEq)]
pub struct BaselineChange {
    pub target: ChangeTarget,
    pub before: Option<GeneratedBaseline>,
    pub after: Option<GeneratedBaseline>,
}
#[derive(Clone, Debug, PartialEq)]
pub struct DocumentExecution {
    pub edits: Vec<DocumentEdit>,
    pub baselines: Vec<BaselineChange>,
}
#[derive(Clone, Debug, PartialEq)]
pub struct DocumentCommandReceipt {
    pub command: DocumentCommand,
    pub before_revision: ModelRevision,
    pub after_revision: ModelRevision,
    pub execution: Option<DocumentExecution>,
    pub inverse: Option<Vec<DocumentEdit>>,
}
pub type DocumentCheckpoint<T> = EditCheckpoint<T, DocumentCommandReceipt>;

impl From<EditCommand> for DocumentCommand {
    fn from(command: EditCommand) -> Self {
        Self {
            id: command.id,
            model_id: command.model_id,
            expected_revision: command.expected_revision,
            next_revision: command.next_revision,
            actor: command.actor,
            source: command.source,
            intent: SessionIntent::Edit {
                edits: command.edits,
                deletion_reviews: command.deletion_reviews,
            },
        }
    }
}
impl<T> From<EditCheckpoint<T>> for DocumentCheckpoint<T> {
    fn from(cp: EditCheckpoint<T>) -> Self {
        Self {
            snapshot: cp.snapshot,
            applied: cp.applied,
            baselines: cp.baselines,
            commands: cp
                .commands
                .into_iter()
                .map(|r| DocumentCommandReceipt {
                    command: r.command.into(),
                    before_revision: r.before_revision,
                    after_revision: r.after_revision,
                    execution: None,
                    inverse: r.inverse,
                })
                .collect(),
        }
    }
}

#[derive(Clone, Debug, PartialEq, Eq, Default)]
pub struct DocumentHistory {
    pub undo: Vec<String>,
    pub redo: Vec<String>,
}
impl DocumentHistory {
    pub fn retained_undo_length(length: usize, keep_undo: usize) -> usize {
        length.min(keep_undo)
    }

    pub fn prune(&mut self, keep_undo: usize) {
        self.undo
            .drain(..self.undo.len() - Self::retained_undo_length(self.undo.len(), keep_undo));
        self.redo.clear();
    }
}
#[derive(Clone, Debug, PartialEq)]
pub struct DocumentSession<T> {
    pub checkpoint: DocumentCheckpoint<T>,
    pub history: DocumentHistory,
}
/// Start fresh live stacks around a trusted checkpoint. Preparation assesses the retained evidence.
pub fn open_document_session<T>(checkpoint: DocumentCheckpoint<T>) -> DocumentSession<T> {
    DocumentSession {
        checkpoint,
        history: DocumentHistory::default(),
    }
}
/// Forget live eligibility only. Checkpoint receipts remain available for exact retries.
pub fn prune_document_history<T>(
    mut session: DocumentSession<T>,
    keep_undo: usize,
) -> DocumentSession<T> {
    session.history.prune(keep_undo);
    session
}
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct DocumentHistoryPolicy {
    pub max_transactions: usize,
    pub max_receipts: usize,
}
impl Default for DocumentHistoryPolicy {
    fn default() -> Self {
        Self {
            max_transactions: 100,
            max_receipts: 10000,
        }
    }
}
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct SessionDiagnostic {
    pub command_id: Option<String>,
    pub code: String,
    pub severity: Severity,
    pub message: String,
    pub location: EditLocation,
}
impl SessionDiagnostic {
    pub(crate) fn error(
        model: &ModelId,
        id: Option<&str>,
        code: &str,
        message: &str,
        path: Vec<PathSegment>,
    ) -> Self {
        Self {
            command_id: id.map(str::to_owned),
            code: code.into(),
            message: message.into(),
            severity: Severity::Error,
            location: EditLocation::new(model, EditSection::Command, path),
        }
    }
}
#[derive(Debug, PartialEq)]
pub struct ReversalPreview {
    pub transaction_id: String,
    pub execution: DocumentExecution,
    pub deletions: Vec<(usize, DeletionImpact)>,
}
#[derive(Debug, PartialEq)]
pub enum PrepareSessionResult<T> {
    Prepared {
        command: DocumentCommand,
        expected_revision: ModelRevision,
        candidate: Box<DocumentSession<T>>,
        assessment: EditAssessment,
    },
    Replayed {
        receipt: DocumentCommandReceipt,
    },
    Rejected {
        diagnostics: Vec<SessionDiagnostic>,
        assessment: Option<EditAssessment>,
    },
}
