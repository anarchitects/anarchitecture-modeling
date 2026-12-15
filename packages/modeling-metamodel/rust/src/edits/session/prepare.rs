use super::*;

use execution::{coordinated, inverse, plan_execution, transition};

fn next_history(current: &DocumentHistory, c: &DocumentCommand, limit: usize) -> DocumentHistory {
    let mut history = current.clone();
    match &c.intent {
        SessionIntent::Reverse {
            direction: Reversal::Undo,
            transaction_id,
            ..
        } => {
            history.undo.pop();
            history.redo.push(transaction_id.clone());
        }
        SessionIntent::Reverse {
            direction: Reversal::Redo,
            transaction_id,
            ..
        } => {
            history.redo.pop();
            history.undo.push(transaction_id.clone());
        }
        _ => {
            history.undo.push(c.id.clone());
            history.redo.clear();
        }
    }
    let excess = (history.undo.len() + history.redo.len()).saturating_sub(limit);
    let from_undo = excess.min(history.undo.len());
    history.undo.drain(..from_undo);
    history.redo.drain(..excess - from_undo);
    history
}
fn stage_edits<T>(
    snapshot: &DocumentSnapshot<T>,
    baselines: &[GeneratedBaseline],
    command: &DocumentCommand,
    edits: &[DocumentEdit],
    reviews: &[DeletionReview],
) -> Result<DocumentSnapshot<T>, Vec<SessionDiagnostic>> {
    let mut stage = stage::Stage::after_admission(snapshot);
    let mut errors = vec![];
    // Preserve the reference ordering of semantic then view diagnostics, with original indexes.
    for views in [false, true] {
        for (i, e) in edits.iter().enumerate() {
            let scope = view::scope(e);
            if scope.is_some() != views {
                continue;
            }
            let result = if views {
                stage.view_edit(e, false)
            } else {
                stage.semantic(e)
            };
            if let Err((code, message)) = result {
                let mut d = SessionDiagnostic::error(
                    &snapshot.model.id,
                    Some(&command.id),
                    code,
                    message,
                    vec!["edits".into(), i.into()],
                );
                if let Some((view, occurrence)) = scope {
                    d.location.view = Some(view);
                    d.location.occurrence = occurrence;
                }
                errors.push(d);
            }
        }
    }
    if errors.is_empty() {
        errors.extend(
            deletion::review(snapshot, baselines, &command.id, edits, reviews)
                .into_iter()
                .map(|d| SessionDiagnostic {
                    command_id: Some(d.command_id),
                    code: d.code.into(),
                    severity: d.severity,
                    message: d.message.into(),
                    location: d.location,
                }),
        );
    }
    if errors.is_empty() {
        Ok(stage.finish())
    } else {
        Err(errors)
    }
}
fn prepare_defaults<T>(
    cp: &DocumentCheckpoint<T>,
    command: &DocumentCommand,
    plan: &ChangePlan,
    ctx: &AssessmentContext,
    default_rules: &[DefaultRule],
    evidence: Option<&ExternalEvidence>,
    coordinated_admission: bool,
) -> Result<ChangeState, Vec<SessionDiagnostic>> {
    let s = &cp.snapshot;
    let error =
        |code, msg| SessionDiagnostic::error(&s.model.id, Some(&command.id), code, msg, vec![]);
    if !coordinated(command, plan) {
        return Err(vec![error(
            "plan.coordination",
            "The reviewed plan must share this command’s model, revisions and source.",
        )]);
    }
    for (i, op) in plan.operations.iter().enumerate() {
        if !matches!(op.origin, ChangeOrigin::Generated(_)) {
            continue;
        }
        let target = crate::plans::change_target(&op.change);
        if cp
            .baselines
            .iter()
            .find(|b| b.target == target)
            .is_some_and(|b| b.snapshot != target.current(&s.model))
        {
            let mut diagnostic = error(
                "plan.manual-conflict",
                "Generated writes cannot overwrite a changed human value; re-propose or explicitly resolve the conflict first.",
            );
            diagnostic.location.path = vec!["plan".into(), "operations".into(), i.into()];
            return Err(vec![diagnostic]);
        }
    }
    let state = ChangeState {
        model: s.model.clone(),
        applied: cp.applied.clone(),
        baselines: cp.baselines.clone(),
    };
    let context = ChangeContext {
        profile: &s.profile,
        registry: ctx.packs,
        constraints: &s.constraints,
        extensions: &s.extensions,
        validation_rules: ctx.validation_rules,
        external_evidence: evidence,
        default_rules,
    };
    let result = crate::plans::apply_for_session(&state, plan, &context, coordinated_admission)
        .map_err(|e| {
            e.diagnostics
                .into_iter()
                .map(|d| SessionDiagnostic {
                    command_id: Some(command.id.clone()),
                    code: d.code,
                    severity: d.severity,
                    message: d.message,
                    location: EditLocation::new(&s.model.id, EditSection::Model, d.location.path),
                })
                .collect::<Vec<_>>()
        })?;
    if result.status != ApplyStatus::Applied {
        return Err(vec![error(
            "plan.uncoordinated-replay",
            "A legacy plan receipt cannot be silently adopted as a new document transaction.",
        )]);
    }
    Ok(result.state)
}

/// Prepare one transaction against the supplied snapshot. Only the host can adopt its candidate.
/// Bindings comparing a richer caller representation must also check that the
/// complete recorded intent matches before returning a typed replay.
pub fn replay_conflict(command: &DocumentCommand, recorded_id: &str) -> SessionDiagnostic {
    let (code, message) = if command.id == recorded_id {
        (
            "command.identity-conflict",
            "A recorded command ID cannot identify changed content.",
        )
    } else {
        (
            "plan.identity-conflict",
            "A retained plan ID cannot identify different reviewed content.",
        )
    };
    SessionDiagnostic::error(&command.model_id, Some(&command.id), code, message, vec![])
}

pub fn prepare_session_command<T>(
    session: &DocumentSession<T>,
    command: &DocumentCommand,
    ctx: &AssessmentContext,
    default_rules: &[DefaultRule],
    evidence: Option<&ExternalEvidence>,
    policy: DocumentHistoryPolicy,
) -> PrepareSessionResult<T> {
    prepare_transaction(
        &session.checkpoint,
        &session.history,
        command,
        &SessionContext {
            assessment: ctx,
            default_rules,
            external_evidence: evidence,
        },
        policy,
        None,
    )
}

/// The optional gate is internal; every fresh transaction still passes all original,
/// candidate, lifecycle, history and revision guards.
pub(crate) fn prepare_transaction<T>(
    cp: &DocumentCheckpoint<T>,
    history: &DocumentHistory,
    command: &DocumentCommand,
    context: &SessionContext,
    policy: DocumentHistoryPolicy,
    gate: Option<&crate::authoring::AuthoringGate>,
) -> PrepareSessionResult<T> {
    let ctx = context.assessment;
    let evidence = context.external_evidence;
    use PrepareSessionResult::*;
    let s = &cp.snapshot;
    let error =
        |code, msg| SessionDiagnostic::error(&s.model.id, Some(&command.id), code, msg, vec![]);
    let reject = |code, msg| Rejected {
        diagnostics: vec![error(code, msg)],
        assessment: None,
    };
    if command.model_id != s.model.id
        || [
            &command.id,
            &command.actor,
            &command.source.id,
            &command.source.revision,
        ]
        .iter()
        .any(|v| crate::checks::blank(v))
    {
        return reject(
            "command.identity",
            "Supply nonblank command/actor/source identities for this model.",
        );
    }
    let metadata = history::inspect(cp);
    let current = EditAssessment::from(history::assess(cp, ctx, evidence, &metadata));
    if current.lifecycle == LifecycleStatus::Invalid {
        let diagnostics = current
            .diagnostics
            .iter()
            .map(|d| SessionDiagnostic {
                command_id: None,
                code: d.code.into(),
                severity: d.severity,
                message: d.message.into(),
                location: EditLocation::new(
                    &s.model.id,
                    match d.location.section {
                        DocumentSection::Constraints => EditSection::Constraints,
                        DocumentSection::Views => EditSection::Views,
                        DocumentSection::Command => EditSection::Command,
                        DocumentSection::NotationBindings => EditSection::NotationBindings,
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
    if let Some(r) = cp.commands.iter().find(|r| r.command.id == command.id) {
        return if r.command == *command {
            Replayed { receipt: r.clone() }
        } else {
            Rejected {
                diagnostics: vec![replay_conflict(command, &r.command.id)],
                assessment: None,
            }
        };
    }
    if let SessionIntent::ApplyDefaults(plan) = &command.intent
        && let Some((r, prior)) = cp.commands.iter().find_map(|r| match &r.command.intent {
            SessionIntent::ApplyDefaults(p) if p.id == plan.id => Some((r, p)),
            _ => None,
        })
    {
        return if plan == prior {
            Replayed { receipt: r.clone() }
        } else {
            Rejected {
                diagnostics: vec![replay_conflict(command, &r.command.id)],
                assessment: None,
            }
        };
    }
    if command.expected_revision != s.model.revision {
        return reject(
            "command.stale-revision",
            "Review the current coordinated revision before preparing a transaction.",
        );
    }
    let next = &command.next_revision;
    if *next == s.model.revision
        || cp
            .commands
            .iter()
            .any(|r| r.before_revision == *next || r.after_revision == *next)
        || cp
            .applied
            .iter()
            .any(|r| r.before_revision == *next || r.after_revision == *next)
    {
        return reject(
            "command.reused-revision",
            "Use a fresh revision, including after undo and for metadata-only transactions.",
        );
    }
    if policy.max_receipts == 0
        || [policy.max_receipts, policy.max_transactions]
            .iter()
            .any(|&v| v as u64 > (1u64 << 53) - 1)
    {
        return reject(
            "history.invalid-policy",
            "Use nonnegative finite history capacity and positive finite receipt capacity.",
        );
    }
    if cp.commands.len() >= policy.max_receipts {
        return reject(
            "history.receipt-capacity",
            "Receipt capacity is exhausted; do not discard retry evidence to accept a new command.",
        );
    }
    if let Err(d) = history::check_stacks(&s.model.id, history, &metadata) {
        return Rejected {
            diagnostics: vec![*d],
            assessment: None,
        };
    }
    let repair = matches!(command.intent, SessionIntent::ApplyDefaults(_))
        && current.structure == StructureStatus::Valid
        && current.semantics == SemanticCoverage::Complete
        && current.views.is_empty()
        && current.diagnostics.is_empty()
        && current.notation.iter().all(|(_, n)| n.is_ok());
    if current.lifecycle != LifecycleStatus::Valid
        || !gate.map_or(current.status == AssessmentStatus::Valid || repair, |g| {
            g.admits(cp, &current)
        })
        || !s.extensions.is_empty()
    {
        return Rejected {
            diagnostics: vec![error(
                "command.not-editable",
                "Resolve invalid or unsupported semantic/view/notation/lifecycle coverage before editing.",
            )],
            assessment: Some(current),
        };
    }
    let (mut snapshot, execution, applied, baselines) = match &command.intent {
        SessionIntent::ApplyDefaults(plan) => {
            let state = match prepare_defaults(
                cp,
                command,
                plan,
                ctx,
                context.default_rules,
                evidence,
                gate.is_some(),
            ) {
                Ok(state) => state,
                Err(diagnostics) => {
                    return Rejected {
                        diagnostics,
                        assessment: None,
                    };
                }
            };
            let snapshot = DocumentSnapshot {
                model: state.model,
                profile: s.profile.clone(),
                constraints: s.constraints.clone(),
                extensions: vec![],
                views: s.views.clone(),
                notation_bindings: s.notation_bindings.clone(),
            };
            (
                snapshot,
                plan_execution(plan),
                state.applied,
                state.baselines,
            )
        }
        intent => {
            let (execution, reviews) = match intent {
                SessionIntent::Edit {
                    edits,
                    deletion_reviews,
                } => (
                    DocumentExecution {
                        edits: edits.clone(),
                        baselines: vec![],
                    },
                    deletion_reviews.as_slice(),
                ),
                SessionIntent::Reverse {
                    direction,
                    transaction_id,
                    deletion_reviews,
                } => match history::eligible(
                    &s.model.id,
                    history,
                    *direction,
                    transaction_id,
                    &metadata,
                ) {
                    Ok(e) => (e, deletion_reviews.as_deref().unwrap_or_default()),
                    Err(d) => {
                        return Rejected {
                            diagnostics: vec![*d],
                            assessment: None,
                        };
                    }
                },
                _ => unreachable!("handled defaults"),
            };
            let Some(baselines) = transition(&cp.baselines, &execution.baselines) else {
                return reject(
                    "history.baseline-conflict",
                    "Generated metadata no longer matches the guarded reversal.",
                );
            };
            let snapshot = match stage_edits(s, &baselines, command, &execution.edits, reviews) {
                Ok(s) => s,
                Err(diagnostics) => {
                    return Rejected {
                        diagnostics,
                        assessment: None,
                    };
                }
            };
            (snapshot, execution, cp.applied.clone(), baselines)
        }
    };
    snapshot.model.revision = next.clone();
    let mut commands = cp.commands.clone();
    commands.push(DocumentCommandReceipt {
        command: command.clone(),
        before_revision: command.expected_revision.clone(),
        after_revision: next.clone(),
        inverse: Some(inverse(&execution.edits)),
        execution: Some(execution),
    });
    let candidate = DocumentCheckpoint {
        snapshot,
        commands,
        applied,
        baselines,
    };
    let checked = EditAssessment::from(assess_session_checkpoint(&candidate, ctx, evidence));
    if checked.lifecycle != LifecycleStatus::Valid
        || !gate.map_or(checked.status == AssessmentStatus::Valid, |g| {
            g.admits(&candidate, &checked)
        })
    {
        return Rejected {
            diagnostics: vec![error(
                "command.invalid-candidate",
                "The complete coordinated reversal/edit is invalid or unsupported; no state or history was changed.",
            )],
            assessment: Some(checked),
        };
    }
    Prepared {
        command: command.clone(),
        expected_revision: command.expected_revision.clone(),
        candidate: Box::new(DocumentSession {
            checkpoint: candidate,
            history: next_history(history, command, policy.max_transactions),
        }),
        assessment: checked,
    }
}
