//! Strict assessment combines independent model, view, notation and lifecycle results.
use crate::*;
use anarchitects_modeling_core::*;
use std::collections::HashSet;

#[derive(Clone, Debug, PartialEq)]
pub struct OccurrenceNotationBinding {
    pub view: ViewReference,
    pub occurrence: ViewOccurrenceIdentity,
    pub notation: NotationReference,
}
#[derive(Clone, Debug, PartialEq)]
pub struct DocumentSnapshot<T> {
    pub model: ModelDocument,
    pub profile: ProfileDefinition,
    pub constraints: Vec<ConstraintBinding>,
    pub extensions: Vec<ExtensionEnvelope<T>>,
    pub views: Vec<DiagramView>,
    pub notation_bindings: Vec<OccurrenceNotationBinding>,
}
#[derive(Debug)]
pub struct AssessmentContext<'a> {
    pub packs: &'a [PackDefinition],
    pub validation_rules: &'a [RuleRegistration],
    pub notations: &'a [NotationDefinition],
    pub theme: &'a HostTheme,
}

/// The revision chain can be inspected before execution and reversal evidence can be replayed.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct ReceiptHeader {
    pub id: String,
    pub model_id: ModelId,
    pub actor: String,
    pub source_id: String,
    pub source_revision: String,
    pub expected_revision: ModelRevision,
    pub next_revision: ModelRevision,
    pub before_revision: ModelRevision,
    pub after_revision: ModelRevision,
}
/// An authored edit without execution or inverse evidence needs only a consistent header.
/// Coordinated receipts, inverses and generated metadata require the session lifecycle evaluator.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum AssessmentReceipt {
    AuthoredEdit(ReceiptHeader),
    RequiresReplay(ReceiptHeader),
}
#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct AssessmentHistory {
    pub commands: Vec<AssessmentReceipt>,
    pub has_generated_metadata: bool,
}
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum LifecycleStatus {
    Valid,
    Invalid,
    NotChecked,
}
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum DocumentSection {
    Constraints,
    Views,
    NotationBindings,
    Command,
}
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct DocumentLocation {
    pub model_id: ModelId,
    pub section: DocumentSection,
    pub path: Vec<PathSegment>,
}
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct DocumentDiagnostic {
    pub code: &'static str,
    pub severity: Severity,
    pub message: &'static str,
    pub location: DocumentLocation,
}
#[derive(Debug, PartialEq)]
pub struct AssessedNotation<'a> {
    pub binding: &'a OccurrenceNotationBinding,
    pub result: Result<ResolvedNotation, Vec<NotationDiagnostic>>,
}
#[derive(Debug, PartialEq)]
pub struct DocumentAssessment<'a, T> {
    pub status: AssessmentStatus,
    pub semantics: ModelValidationResult<'a, T>,
    pub views: Vec<ViewDiagnostic>,
    pub notation: Vec<AssessedNotation<'a>>,
    pub diagnostics: Vec<DocumentDiagnostic>,
    pub lifecycle: LifecycleStatus,
}
impl<T> DocumentAssessment<'_, T> {
    /// Eligibility for a strict candidate. Command preconditions are checked by the command owner.
    pub fn allows_strict_candidate(&self) -> bool {
        self.status == AssessmentStatus::Valid && self.lifecycle == LifecycleStatus::Valid
    }
}
fn identities(v: &DiagramView) -> impl Iterator<Item = ViewOccurrenceIdentity> + '_ {
    v.elements
        .iter()
        .map(|o| ViewOccurrenceIdentity::Element(o.id.clone()))
        .chain(
            v.connectors
                .iter()
                .map(|o| ViewOccurrenceIdentity::Connector(o.id.clone())),
        )
}
fn same_view(v: &DiagramView, r: &ViewReference) -> bool {
    r.model_id == v.model_id && r.id == v.id
}
fn diagnostic(
    model: &ModelDocument,
    code: &'static str,
    section: DocumentSection,
    path: Vec<PathSegment>,
    message: &'static str,
) -> DocumentDiagnostic {
    DocumentDiagnostic {
        code,
        severity: Severity::Error,
        message,
        location: DocumentLocation {
            model_id: model.id.clone(),
            section,
            path,
        },
    }
}
fn lifecycle(
    model: &ModelDocument,
    history: &AssessmentHistory,
    diagnostics: &mut Vec<DocumentDiagnostic>,
) -> LifecycleStatus {
    let mut ids = HashSet::new();
    let mut revisions = HashSet::new();
    let mut initial = None;
    let mut previous = None;
    let mut unchecked = history.has_generated_metadata;
    let start = diagnostics.len();
    for (i, receipt) in history.commands.iter().enumerate() {
        let r = match receipt {
            AssessmentReceipt::AuthoredEdit(r) => r,
            AssessmentReceipt::RequiresReplay(r) => {
                unchecked = true;
                r
            }
        };
        let first = initial.get_or_insert(&r.before_revision);
        let path = vec!["receipts".into(), i.into()];
        let unique_id = ids.insert(&r.id);
        let unique_revision = revisions.insert(&r.after_revision);
        if crate::checks::blank(&r.id)
            || !unique_id
            || r.model_id != model.id
            || [&r.actor, &r.source_id, &r.source_revision]
                .iter()
                .any(|s| crate::checks::blank(s))
            || r.before_revision == r.after_revision
            || r.before_revision != r.expected_revision
            || r.after_revision != r.next_revision
            || !unique_revision
            || r.after_revision == **first
        {
            diagnostics.push(diagnostic(
                model,
                "document.invalid-receipt",
                DocumentSection::Command,
                path.clone(),
                "Retain unique, internally consistent same-model command receipts; do not infer trust from their shape.",
            ));
        }
        if previous.is_some_and(|p| p != &r.before_revision) {
            diagnostics.push(diagnostic(
                model,
                "document.receipt-chain",
                DocumentSection::Command,
                path,
                "Retain the complete coordinated command revision chain.",
            ));
        }
        previous = Some(&r.after_revision);
    }
    if previous.is_some_and(|p| p != &model.revision) {
        diagnostics.push(diagnostic(
            model,
            "document.receipt-head",
            DocumentSection::Command,
            vec!["receipts".into()],
            "The current coordinated revision must agree with the latest receipt.",
        ));
    }
    if diagnostics.len() > start {
        LifecycleStatus::Invalid
    } else if unchecked {
        LifecycleStatus::NotChecked
    } else {
        LifecycleStatus::Valid
    }
}
pub fn assess_document<'a, T>(
    snapshot: &'a DocumentSnapshot<T>,
    history: &AssessmentHistory,
    context: &AssessmentContext,
) -> DocumentAssessment<'a, T> {
    assess_document_with_evidence(snapshot, history, context, None)
}

/// Assess this snapshot using the host's current external-reference evidence.
pub fn assess_document_with_evidence<'a, T>(
    snapshot: &'a DocumentSnapshot<T>,
    history: &AssessmentHistory,
    context: &AssessmentContext,
    evidence: Option<&ExternalEvidence>,
) -> DocumentAssessment<'a, T> {
    let model = &snapshot.model;
    let input = ModelValidationInput {
        model,
        profile: &snapshot.profile,
        registry: context.packs,
        constraints: &snapshot.constraints,
        extensions: &snapshot.extensions,
        rules: context.validation_rules,
    };
    let composed = compose_modeling_profile(&snapshot.profile, context.packs);
    let semantics = crate::validation::validate_composed(&input, &composed, evidence);
    let views = validate_views(model, &snapshot.views);
    let mut diagnostics = vec![];
    for (i, b) in snapshot.constraints.iter().enumerate() {
        if snapshot.constraints[..i].contains(b) {
            diagnostics.push(diagnostic(
                model,
                "document.ambiguous-constraint",
                DocumentSection::Constraints,
                vec![i.into()],
                "Keep constraint bindings distinguishable before editing them.",
            ));
        }
    }
    let mut notation = vec![];
    for (i, v) in snapshot.views.iter().enumerate() {
        for id in identities(v) {
            let bindings: Vec<_> = snapshot
                .notation_bindings
                .iter()
                .filter(|b| same_view(v, &b.view) && b.occurrence == id)
                .collect();
            if let [binding] = bindings.as_slice() {
                if let Ok(composition) = &composed {
                    let input = OccurrenceNotationInput {
                        model,
                        view: v,
                        occurrence: &id,
                        notation: &binding.notation,
                        registry: context.notations,
                        composition,
                    };
                    notation.push(AssessedNotation {
                        binding,
                        result: resolve_occurrence_notation(&input, context.theme),
                    });
                }
            } else {
                let (kind, key) = match &id {
                    ViewOccurrenceIdentity::Element(id) => ("element-occurrence", id.as_str()),
                    ViewOccurrenceIdentity::Connector(id) => ("connector-occurrence", id.as_str()),
                };
                diagnostics.push(diagnostic(
                    model,
                    "document.notation-coverage",
                    DocumentSection::Views,
                    vec![i.into(), kind.into(), key.into()],
                    "Supply exactly one explicit notation binding for this occurrence.",
                ));
            }
        }
    }
    for (i, b) in snapshot.notation_bindings.iter().enumerate() {
        let count = snapshot
            .views
            .iter()
            .filter(|v| same_view(v, &b.view))
            .flat_map(identities)
            .filter(|id| *id == b.occurrence)
            .count();
        if count != 1 {
            diagnostics.push(diagnostic(
                model,
                "document.dangling-notation",
                DocumentSection::NotationBindings,
                vec![i.into()],
                "Bind exactly one existing occurrence in the current model/view.",
            ));
        }
    }
    let lifecycle = lifecycle(model, history, &mut diagnostics);
    let status = if semantics.status == AssessmentStatus::Invalid
        || !views.is_empty()
        || !diagnostics.is_empty()
        || notation.iter().any(|n| n.result.is_err())
    {
        AssessmentStatus::Invalid
    } else if lifecycle != LifecycleStatus::Valid {
        AssessmentStatus::Unsupported
    } else {
        semantics.status
    };
    DocumentAssessment {
        status,
        semantics,
        views,
        notation,
        diagnostics,
        lifecycle,
    }
}
