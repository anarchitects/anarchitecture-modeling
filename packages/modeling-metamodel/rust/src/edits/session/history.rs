use super::*;
use execution::{coordinated, inverse, plan_execution, plan_inverse, reversal, transition};

pub(super) struct Lifecycle<'a> {
    pub heads: HashMap<&'a str, (&'a DocumentCommandReceipt, bool)>,
    pub unchecked: bool,
    pub diagnostics: Vec<DocumentDiagnostic>,
}
pub(super) fn inspect<T>(cp: &DocumentCheckpoint<T>) -> Lifecycle<'_> {
    let mut result = Lifecycle {
        heads: HashMap::new(),
        unchecked: false,
        diagnostics: vec![],
    };
    let defaults: Vec<_> = cp
        .commands
        .iter()
        .filter_map(|r| match &r.command.intent {
            SessionIntent::ApplyDefaults(p) => Some((r, p)),
            _ => None,
        })
        .collect();
    if cp
        .commands
        .iter()
        .any(|r| !matches!(r.command.intent, SessionIntent::Edit { .. }) && r.execution.is_none())
        || cp.applied.iter().any(|a| {
            !defaults
                .iter()
                .any(|(r, p)| p.id == a.plan.id && r.execution.is_some())
        })
        || !cp.baselines.is_empty() && defaults.is_empty()
    {
        result.unchecked = true;
        return result;
    }
    let mut baselines = vec![];
    let mut plans = HashSet::new();
    let mut report = |i: usize, message| {
        result.diagnostics.push(DocumentDiagnostic {
            code: "document.lifecycle",
            severity: Severity::Error,
            message,
            location: DocumentLocation {
                model_id: cp.snapshot.model.id.clone(),
                section: DocumentSection::Command,
                path: vec!["receipts".into(), i.into()],
            },
        })
    };
    for (i, r) in cp.commands.iter().enumerate() {
        let c = &r.command;
        let expected = match &c.intent {
            SessionIntent::Edit { edits, .. } => {
                result.heads.insert(&c.id, (r, true));
                Some(DocumentExecution {
                    edits: edits.clone(),
                    baselines: vec![],
                })
            }
            SessionIntent::ApplyDefaults(p) => {
                let execution = plan_execution(p);
                let mut records = cp.applied.iter().filter(|a| a.plan.id == p.id);
                if !plans.insert(&p.id)
                    || !coordinated(c, p)
                    || !records.next().is_some_and(|a| {
                        a.plan == *p
                            && a.before_revision == c.expected_revision
                            && a.after_revision == c.next_revision
                            && plan_inverse(&a.inverse) == Some(inverse(&execution.edits))
                    })
                    || records.next().is_some()
                {
                    report(
                        i,
                        "Retain one exact coordinated default-plan receipt with matching revisions, attribution and inverse data.",
                    );
                }
                result.heads.insert(&c.id, (r, true));
                Some(execution)
            }
            SessionIntent::Reverse {
                direction,
                transaction_id,
                ..
            } => {
                let expected = result
                    .heads
                    .get(transaction_id.as_str())
                    .filter(|(_, active)| *active == (*direction == Reversal::Undo))
                    .and_then(|(head, _)| reversal(head));
                if expected.is_some() {
                    result
                        .heads
                        .insert(transaction_id, (r, *direction == Reversal::Redo));
                } else {
                    report(
                        i,
                        "Reverse an existing transaction in the correct active/undone state with complete inverse evidence.",
                    );
                }
                expected
            }
        };
        if let Some(e) = &r.execution {
            if Some(e) != expected.as_ref() || r.inverse != Some(inverse(&e.edits)) {
                report(
                    i,
                    "Execution and inverse evidence must agree with the exact request or preceding reversal.",
                );
            }
            if !e.baselines.is_empty() {
                if let Some(next) = transition(&baselines, &e.baselines) {
                    baselines = next;
                } else {
                    report(
                        i,
                        "Generated metadata transitions must match the preceding keyed baselines exactly.",
                    );
                }
            }
        } else if let SessionIntent::Edit { edits, .. } = &c.intent
            && r.inverse.as_ref().is_some_and(|v| *v != inverse(edits))
        {
            report(
                i,
                "Authored inverse evidence must match the guarded original command.",
            );
        }
    }
    if baselines.len() != cp.baselines.len() || !baselines.iter().all(|b| cp.baselines.contains(b))
    {
        report(
            cp.commands.len(),
            "Active generated baselines must equal the retained coordinated metadata transitions, including undo/redo.",
        );
    }
    result
}
pub(super) fn assess<'a, T>(
    cp: &'a DocumentCheckpoint<T>,
    ctx: &AssessmentContext,
    evidence: Option<&ExternalEvidence>,
    metadata: &Lifecycle,
) -> DocumentAssessment<'a, T> {
    let history = AssessmentHistory {
        has_generated_metadata: metadata.unchecked,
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
    let mut checked = assess_document_with_evidence(&cp.snapshot, &history, ctx, evidence);
    if !metadata.diagnostics.is_empty() {
        checked.diagnostics.extend_from_slice(&metadata.diagnostics);
        checked.lifecycle = LifecycleStatus::Invalid;
        checked.status = AssessmentStatus::Invalid;
    }
    checked
}
/// Assess typed durable receipts, inverse intent and active generated metadata alongside the document.
pub fn assess_session_checkpoint<'a, T>(
    cp: &'a DocumentCheckpoint<T>,
    ctx: &AssessmentContext,
    evidence: Option<&ExternalEvidence>,
) -> DocumentAssessment<'a, T> {
    assess(cp, ctx, evidence, &inspect(cp))
}
pub(super) fn check_stacks(
    model_id: &ModelId,
    history: &DocumentHistory,
    metadata: &Lifecycle,
) -> Result<(), Box<SessionDiagnostic>> {
    let mut seen = HashSet::new();
    for (stack, active) in [(&history.undo, true), (&history.redo, false)] {
        for id in stack {
            if !seen.insert(id)
                || !metadata
                    .heads
                    .get(id.as_str())
                    .is_some_and(|(_, a)| *a == active)
            {
                return Err(Box::new(SessionDiagnostic::error(
                    model_id,
                    None,
                    "history.invalid-stack",
                    "History entries must be unique known transactions in the matching active/undone state.",
                    vec!["history".into()],
                )));
            }
        }
    }
    Ok(())
}
pub(super) fn eligible(
    model_id: &ModelId,
    history: &DocumentHistory,
    direction: Reversal,
    id: &str,
    metadata: &Lifecycle,
) -> Result<DocumentExecution, Box<SessionDiagnostic>> {
    let fail = |code, msg| {
        Box::new(SessionDiagnostic::error(
            model_id,
            None,
            code,
            msg,
            vec!["transactionId".into()],
        ))
    };
    let stack = match direction {
        Reversal::Undo => &history.undo,
        Reversal::Redo => &history.redo,
    };
    let top = stack.last().ok_or_else(|| {
        fail(
            "history.empty",
            "There is no eligible transaction on this live session stack.",
        )
    })?;
    if top != id {
        return Err(fail(
            "history.order",
            "Select the most recent eligible transaction on this stack.",
        ));
    }
    if metadata.unchecked || !metadata.diagnostics.is_empty() {
        return Err(fail(
            "history.incomplete",
            "Resolve invalid or unsupported lifecycle evidence before reversing a transaction.",
        ));
    }
    metadata
        .heads
        .get(id)
        .and_then(|(r, _)| reversal(r))
        .ok_or_else(|| {
            fail(
                "history.missing-inverse",
                "This transaction has no complete executable inverse evidence.",
            )
        })
}
/// Inspect live undo/redo stacks against the retained command lifecycle.
pub fn history_diagnostics<T>(session: &DocumentSession<T>) -> Vec<SessionDiagnostic> {
    let cp = &session.checkpoint;
    check_stacks(&cp.snapshot.model.id, &session.history, &inspect(cp))
        .err()
        .into_iter()
        .map(|error| *error)
        .collect()
}

pub fn inspect_document_reversal<T>(
    session: &DocumentSession<T>,
    direction: Reversal,
    id: &str,
) -> Result<ReversalPreview, Box<SessionDiagnostic>> {
    let cp = &session.checkpoint;
    let metadata = inspect(cp);
    check_stacks(&cp.snapshot.model.id, &session.history, &metadata)?;
    let execution = eligible(
        &cp.snapshot.model.id,
        &session.history,
        direction,
        id,
        &metadata,
    )?;
    let baselines = transition(&cp.baselines, &execution.baselines).ok_or_else(|| {
        SessionDiagnostic::error(
            &cp.snapshot.model.id, None, "history.baseline-conflict",
            "Generated metadata changed since this transaction; preserve it and resolve the conflict.",
            vec!["transactionId".into()],
        )
    })?;
    let deletions = execution
        .edits
        .iter()
        .enumerate()
        .filter_map(|(i, e)| {
            let impact = deletion::inspect(&cp.snapshot, &baselines, e);
            (impact.coverage != DeletionCoverage::NotApplicable).then_some((i, impact))
        })
        .collect();
    Ok(ReversalPreview {
        transaction_id: id.into(),
        execution,
        deletions,
    })
}
