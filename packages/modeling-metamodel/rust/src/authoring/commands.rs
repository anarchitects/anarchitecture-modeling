use super::*;

fn reject<T>(cp: &DocumentCheckpoint<T>, code: &str, msg: &str) -> PrepareAuthoringResult<T> {
    PrepareAuthoringResult::Rejected {
        diagnostics: vec![error(cp, code, msg)],
        assessment: None,
    }
}
/// Reject an absent, unrepresentable or different request binding before processing the command.
pub fn authoring_binding_conflict<T>(
    document: &DocumentCheckpoint<T>,
) -> PrepareAuthoringResult<T> {
    reject(
        document,
        "authoring.identity-conflict",
        "Command policy/definition binding differs from this authoring history.",
    )
}
/// Adopt a legacy checkpoint through an explicit, revision-guarded empty edit.
pub fn prepare_authoring_import<T>(
    cp: &DocumentCheckpoint<T>,
    command: &DocumentCommand,
    ctx: &AuthoringContext,
    policy: DocumentHistoryPolicy,
) -> PrepareAuthoringResult<T> {
    let binding = resolve_authoring_binding(cp, ctx);
    let Some(binding) = binding.filter(|_| {
        assessment::empty_import(command) && !cp.commands.iter().any(|r| r.command.id == command.id)
    }) else {
        return reject(
            cp,
            "authoring.import",
            "Import requires a resolved policy, a new command identity and an empty guarded edit.",
        );
    };
    let gate = AuthoringGate {
        binding: &binding,
        selected: Some(&binding),
    };
    let checked = prepare_transaction(
        cp,
        &DocumentHistory::default(),
        command,
        &ctx.document,
        policy,
        Some(&gate),
    );
    finish(checked, &gate, &command.id, true)
}
/// Prepare a new authoring transaction or replay a retained policy-bound receipt.
pub fn prepare_authoring_command<T>(
    session: &AuthoringSession<T>,
    request: &AuthoringCommand,
    ctx: &AuthoringContext,
    policy: DocumentHistoryPolicy,
) -> PrepareAuthoringResult<T> {
    let cp = &session.checkpoint;
    let document = &cp.document;
    if request.binding != cp.binding {
        return authoring_binding_conflict(document);
    }
    let Some(origin) = import_index(cp) else {
        return reject(
            document,
            "authoring.import",
            "Retain the explicit import receipt.",
        );
    };
    let index = |id: &str| document.commands.iter().position(|r| r.command.id == id);
    let prior = index(&request.command.id);
    if prior.is_some_and(|i| i < origin) {
        return reject(
            document,
            "authoring.legacy-replay",
            "A legacy command cannot be reinterpreted as a policy-bound authoring command.",
        );
    }
    if prior.is_none()
        && session
            .history
            .undo
            .iter()
            .chain(&session.history.redo)
            .any(|id| index(id).is_none_or(|i| i <= origin))
    {
        return reject(
            document,
            "authoring.history-boundary",
            "Live authoring history cannot reverse the import or pre-import transactions.",
        );
    }
    let selected = resolve_authoring_binding(document, ctx);
    let gate = AuthoringGate {
        binding: &cp.binding,
        selected: selected.as_ref(),
    };
    let checked = prepare_transaction(
        document,
        &session.history,
        &request.command,
        &ctx.document,
        policy,
        Some(&gate),
    );
    if let PrepareSessionResult::Replayed { receipt } = &checked
        && index(&receipt.command.id).is_none_or(|i| i < origin)
    {
        return reject(
            document,
            "authoring.legacy-replay",
            "A legacy plan receipt is not an authoring receipt.",
        );
    }
    finish(checked, &gate, &cp.import_command_id, false)
}
fn finish<T>(
    checked: PrepareSessionResult<T>,
    gate: &AuthoringGate,
    origin: &str,
    importing: bool,
) -> PrepareAuthoringResult<T> {
    match checked {
        PrepareSessionResult::Rejected {
            diagnostics,
            assessment,
        } => PrepareAuthoringResult::Rejected {
            diagnostics,
            assessment,
        },
        PrepareSessionResult::Replayed { receipt } => PrepareAuthoringResult::Replayed {
            receipt,
            binding: gate.binding.clone(),
        },
        PrepareSessionResult::Prepared {
            command,
            expected_revision,
            candidate,
            assessment,
        } => {
            let assessment = gate.classify(&candidate.checkpoint, assessment);
            let session = AuthoringSession {
                checkpoint: AuthoringCheckpoint {
                    document: candidate.checkpoint,
                    binding: gate.binding.clone(),
                    import_command_id: origin.into(),
                },
                history: if importing {
                    DocumentHistory::default()
                } else {
                    candidate.history
                },
            };
            PrepareAuthoringResult::Prepared {
                command: AuthoringCommand {
                    command,
                    binding: gate.binding.clone(),
                },
                expected_revision,
                candidate: Box::new(session),
                assessment,
            }
        }
    }
}
