use super::*;

impl<T> From<DocumentAssessment<'_, T>> for EditAssessment {
    fn from(result: DocumentAssessment<T>) -> Self {
        EditAssessment {
            status: result.status,
            lifecycle: result.lifecycle,
            semantic_status: result.semantics.status,
            structure: result.semantics.structure,
            semantics: result.semantics.semantics,
            semantic_diagnostics: result.semantics.diagnostics,
            external_references: result.semantics.external_references,
            extensions: result
                .semantics
                .extensions
                .into_iter()
                .map(|s| s.status)
                .collect(),
            views: result.views,
            notation: result
                .notation
                .into_iter()
                .map(|n| (n.binding.clone(), n.result))
                .collect(),
            diagnostics: result.diagnostics,
        }
    }
}
fn assess<T>(
    cp: &EditCheckpoint<T>,
    ctx: &AssessmentContext,
    evidence: Option<&ExternalEvidence>,
) -> EditAssessment {
    let history = AssessmentHistory {
        has_generated_metadata: !cp.applied.is_empty() || !cp.baselines.is_empty(),
        commands: cp
            .commands
            .iter()
            .map(|r| {
                let c = &r.command;
                AssessmentReceipt::AuthoredEdit(ReceiptHeader {
                    id: c.id.clone(),
                    model_id: c.model_id.clone(),
                    actor: c.actor.clone(),
                    source_id: c.source.id.clone(),
                    source_revision: c.source.revision.clone(),
                    expected_revision: c.expected_revision.clone(),
                    next_revision: c.next_revision.clone(),
                    before_revision: r.before_revision.clone(),
                    after_revision: r.after_revision.clone(),
                })
            })
            .collect(),
    };
    let result = assess_document_with_evidence(&cp.snapshot, &history, ctx, evidence);
    let mut checked = EditAssessment::from(result);
    if !history.has_generated_metadata {
        for (i, r) in cp.commands.iter().enumerate() {
            if r.inverse.as_ref().is_some_and(|inverse| {
                inverse.len() != r.command.edits.len()
                    || r.command
                        .edits
                        .iter()
                        .rev()
                        .zip(inverse)
                        .any(|(edit, retained)| &edit.inverse() != retained)
            }) {
                checked.status = AssessmentStatus::Invalid;
                checked.lifecycle = LifecycleStatus::Invalid;
                checked.diagnostics.push(DocumentDiagnostic {
                    code: "document.lifecycle",
                    severity: Severity::Error,
                    message: "Authored inverse evidence must match the guarded original command.",
                    location: DocumentLocation {
                        model_id: cp.snapshot.model.id.clone(),
                        section: DocumentSection::Command,
                        path: vec!["receipts".into(), i.into()],
                    },
                });
            }
        }
    }
    checked
}
/// Prepare semantic edits and explicit view cleanup against an immutable checkpoint.
pub fn prepare_semantic_command<T>(
    checkpoint: &EditCheckpoint<T>,
    command: &EditCommand,
    context: &AssessmentContext,
    evidence: Option<&ExternalEvidence>,
) -> PrepareEditResult<T> {
    prepare(checkpoint, command, context, evidence, false)
}
/// Prepare layout and notation edits under the same model revision as semantic writes.
pub fn prepare_view_command<T>(
    checkpoint: &EditCheckpoint<T>,
    command: &EditCommand,
    context: &AssessmentContext,
    evidence: Option<&ExternalEvidence>,
) -> PrepareEditResult<T> {
    prepare(checkpoint, command, context, evidence, true)
}
fn prepare<T>(
    checkpoint: &EditCheckpoint<T>,
    command: &EditCommand,
    ctx: &AssessmentContext,
    evidence: Option<&ExternalEvidence>,
    views: bool,
) -> PrepareEditResult<T> {
    use PrepareEditResult::*;
    let model = &checkpoint.snapshot.model;
    let error = |code, path, message| EditDiagnostic {
        command_id: command.id.clone(),
        code,
        message,
        severity: Severity::Error,
        location: EditLocation::new(&model.id, EditSection::Command, path),
    };
    if [
        &command.id,
        &command.actor,
        &command.source.id,
        &command.source.revision,
    ]
    .into_iter()
    .any(|s| crate::checks::blank(s))
        || command.model_id != model.id
    {
        return Rejected {
            diagnostics: vec![error(
                "command.identity",
                vec!["id".into()],
                "Supply nonblank command/actor/source identities for the current model.",
            )],
            assessment: None,
        };
    }
    let current = assess(checkpoint, ctx, evidence);
    if current.lifecycle == LifecycleStatus::Invalid {
        let diagnostics = current
            .diagnostics
            .iter()
            .map(|d| EditDiagnostic {
                command_id: command.id.clone(),
                code: d.code,
                message: d.message,
                severity: d.severity,
                location: EditLocation::new(
                    &d.location.model_id,
                    match d.location.section {
                        DocumentSection::Constraints => EditSection::Constraints,
                        DocumentSection::Views => EditSection::Views,
                        DocumentSection::NotationBindings => EditSection::NotationBindings,
                        DocumentSection::Command => EditSection::Command,
                    },
                    d.location.path.clone(),
                ),
            })
            .collect();
        return Rejected {
            diagnostics,
            assessment: Some(current),
        };
    }
    if let Some(record) = checkpoint
        .commands
        .iter()
        .find(|r| r.command.id == command.id)
    {
        return if &record.command == command {
            Replayed {
                receipt: record.clone(),
            }
        } else {
            Rejected {
                diagnostics: vec![error(
                    "command.identity-conflict",
                    vec!["id".into()],
                    "A recorded command ID cannot identify different content.",
                )],
                assessment: None,
            }
        };
    }
    let mut diagnostics = vec![];
    if command.expected_revision != model.revision {
        diagnostics.push(error(
            "command.stale-revision",
            vec!["expectedRevision".into()],
            "Review the current revision before preparing a new command.",
        ))
    }
    if command.next_revision == model.revision
        || checkpoint.commands.iter().any(|r| {
            r.before_revision == command.next_revision || r.after_revision == command.next_revision
        })
        || checkpoint.applied.iter().any(|r| {
            r.before_revision == command.next_revision || r.after_revision == command.next_revision
        })
    {
        diagnostics.push(error(
            "command.reused-revision",
            vec!["nextRevision".into()],
            "Use a fresh nonblank revision, including for metadata-only transactions.",
        ))
    }
    if !diagnostics.is_empty() {
        return Rejected {
            diagnostics,
            assessment: None,
        };
    }
    let Some(mut staged) = stage::Stage::for_editable(&checkpoint.snapshot, &current) else {
        return Rejected {
            diagnostics: vec![error(
                "command.not-editable",
                vec![],
                "Resolve invalid/unsupported semantic, view, notation or lifecycle coverage before editing.",
            )],
            assessment: Some(current),
        };
    };
    for (i, edit) in command.edits.iter().enumerate() {
        let result = if views {
            staged.view_edit(edit, false)
        } else {
            staged.semantic(edit)
        };
        if let Err((code, message)) = result {
            let mut d = error(code, vec!["edits".into(), i.into()], message);
            if views && let Some((view, occurrence)) = view::scope(edit) {
                d.location.view = Some(view);
                d.location.occurrence = occurrence
            }
            diagnostics.push(d);
        }
    }
    if diagnostics.is_empty() {
        diagnostics = deletion::review(
            &checkpoint.snapshot,
            &checkpoint.baselines,
            &command.id,
            &command.edits,
            &command.deletion_reviews,
        )
    }
    if !diagnostics.is_empty() {
        return Rejected {
            diagnostics,
            assessment: None,
        };
    }
    let mut snapshot = staged.finish();
    snapshot.model.revision = command.next_revision.clone();
    let mut commands = checkpoint.commands.clone();
    commands.push(EditReceipt {
        command: command.clone(),
        before_revision: command.expected_revision.clone(),
        after_revision: command.next_revision.clone(),
        inverse: Some(
            command
                .edits
                .iter()
                .rev()
                .map(DocumentEdit::inverse)
                .collect(),
        ),
    });
    let candidate = EditCheckpoint {
        snapshot,
        commands,
        applied: checkpoint.applied.clone(),
        baselines: checkpoint.baselines.clone(),
    };
    let assessment = assess(&candidate, ctx, evidence);
    if assessment.status != AssessmentStatus::Valid
        || assessment.lifecycle != LifecycleStatus::Valid
    {
        return Rejected {
            diagnostics: vec![error(
                "command.invalid-candidate",
                vec![],
                "The complete proposed transaction is invalid or unsupported; nothing has been committed.",
            )],
            assessment: Some(assessment),
        };
    }
    Prepared {
        expected_revision: command.expected_revision.clone(),
        candidate: Box::new(candidate),
        assessment,
    }
}
