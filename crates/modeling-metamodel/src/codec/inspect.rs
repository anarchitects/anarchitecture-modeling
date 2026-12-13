use super::*;
use std::collections::HashSet;
type Check<T> = Result<T, CodecFailure>;
pub(super) fn envelope(
    root: &DocumentJson,
    ctx: &AssessmentContext,
    evidence: Option<&ExternalEvidence>,
    limits: DocumentCodecLimits,
) -> Check<DecodedDocument> {
    if !matches!(root, DocumentJson::Object(_)) {
        return Err(corrupt("codec.shape", &[], "Expected an object."));
    }
    if root.get("formatVersion").is_some() && root.get("envelopeVersion").is_none() {
        return Err(unsupported(
            &["formatVersion".into()],
            "Bare scaffold format-1/format-2 models require a separately reviewed migration; none is implicit.",
        ));
    }
    match root.get("format") {
        Some(DocumentJson::String(s)) if s == DOCUMENT_ENVELOPE_FORMAT => {}
        Some(DocumentJson::String(_)) => {
            return Err(unsupported(
                &["format".into()],
                "Unsupported document format identifier.",
            ));
        }
        _ => {
            return Err(corrupt(
                "codec.shape",
                &["format".into()],
                "Missing internal document format identifier.",
            ));
        }
    }
    match root.get("envelopeVersion") {
        Some(DocumentJson::Number(1.)) => {}
        Some(DocumentJson::Number(n)) if n.fract() == 0. && *n >= 1. => {
            return Err(unsupported(
                &["envelopeVersion".into()],
                "Unknown envelope version; preserve the original bytes and do not migrate implicitly.",
            ));
        }
        _ => {
            return Err(corrupt(
                "codec.shape",
                &["envelopeVersion".into()],
                "Envelope version must be a positive integer.",
            ));
        }
    }
    if let DocumentJson::Object(fields) = root
        && let Some((key, _)) = fields
            .iter()
            .find(|(k, _)| !matches!(k.as_str(), "format" | "envelopeVersion" | "checkpoint"))
    {
        return Err(corrupt(
            "codec.unknown-field",
            &[key.as_str().into()],
            "Unknown envelope field; no field is silently discarded.",
        ));
    }
    checkpoint(
        root.get("checkpoint").unwrap_or(&DocumentJson::Null),
        ctx,
        evidence,
        limits,
    )
}

pub(super) fn checkpoint(
    data: &DocumentJson,
    ctx: &AssessmentContext,
    evidence: Option<&ExternalEvidence>,
    limits: DocumentCodecLimits,
) -> Check<DecodedDocument> {
    let mut cp = Cursor {
        value: data,
        path: vec!["checkpoint".into()],
        model_id: "",
    };
    if !matches!(data, DocumentJson::Object(_)) {
        return Err(corrupt("codec.shape", &cp.path, "Expected an object."));
    }
    let model = cp.record_field("snapshot")?.record_field("model")?;
    if let Some(DocumentJson::Number(v)) = model.value.get("formatVersion")
        && v.fract() == 0.
        && *v != 2.
    {
        return Err(unsupported(
            &model.field("formatVersion")?.path,
            "Only semantic format 2 is supported inside envelope 1; no upgrade is performed.",
        ));
    }
    let id = model.field("id").map_err(|_| {
        let mut path = model.path.clone();
        path.push("id".into());
        corrupt("codec.shape", &path, "Expected a string.")
    })?;
    id.text()?;
    cp.model_id = id.string()?;
    let checkpoint = DocumentCheckpoint::read(cp)?;
    let s = &checkpoint.snapshot;
    let m = &s.model;
    if m.elements.len() + m.members.len() + m.relationships.len() > limits.max_entities {
        return Err(limit(
            &["checkpoint".into(), "snapshot".into(), "model".into()],
            "Total semantic entity count exceeds the configured limit.",
        ));
    }
    if s.views
        .iter()
        .map(|v| v.elements.len() + v.connectors.len())
        .sum::<usize>()
        > limits.max_occurrences
    {
        return Err(limit(
            &["checkpoint".into(), "snapshot".into(), "views".into()],
            "Total occurrence count exceeds the configured limit.",
        ));
    }
    if checkpoint.commands.len() > limits.max_receipts
        || checkpoint.applied.len() > limits.max_receipts
    {
        return Err(limit(
            &["checkpoint".into(), "commands".into()],
            "Receipt count exceeds the configured limit.",
        ));
    }
    if m.profile != s.profile.identity {
        return Err(corrupt(
            "codec.profile",
            &["checkpoint".into(), "snapshot".into(), "profile".into()],
            "Model/profile identity pins must agree.",
        ));
    }
    references(&checkpoint)?;
    let assessment = EditAssessment::from(assess_session_checkpoint(&checkpoint, ctx, evidence));
    if let Some(d) = assessment.diagnostics.first() {
        let mut path = vec!["checkpoint".into()];
        match d.location.section {
            DocumentSection::Command if matches!(d.location.path.get(1),Some(PathSegment::Index(i)) if *i>=checkpoint.commands.len()) => {
                path.extend(["snapshot".into(), "baselines".into()])
            }
            DocumentSection::Command => {
                path.push("commands".into());
                path.extend(d.location.path.iter().skip(1).cloned());
            }
            section => {
                let key = match section {
                    DocumentSection::Constraints => "constraints",
                    DocumentSection::Views => "views",
                    DocumentSection::NotationBindings => "notationBindings",
                    _ => unreachable!(),
                };
                path.extend(["snapshot".into(), key.into()]);
                path.extend_from_slice(&d.location.path);
            }
        }
        return Err(corrupt(d.code, &path, d.message));
    }
    let mut unavailable = false;
    let mut invalid = !assessment.views.is_empty()
        || assessment.semantic_status == AssessmentStatus::Invalid
            && assessment.semantics != SemanticCoverage::NotRun;
    for (_, result) in &assessment.notation {
        if let Err(errors) = result {
            for d in errors {
                if matches!(
                    d.code,
                    "notation.missing-definition"
                        | "notation.duplicate-definition"
                        | "notation.invalid-definition"
                        | "notation.missing-theme-token"
                ) {
                    unavailable = true;
                } else {
                    invalid = true;
                }
            }
        }
    }
    let classification = if invalid {
        AssessmentStatus::Invalid
    } else if unavailable
        || assessment.lifecycle != LifecycleStatus::Valid
        || assessment.semantic_status != AssessmentStatus::Valid
    {
        AssessmentStatus::Unsupported
    } else {
        AssessmentStatus::Valid
    };
    Ok(DecodedDocument {
        checkpoint,
        envelope_version: DOCUMENT_ENVELOPE_VERSION,
        assessment,
        classification,
    })
}
fn references(cp: &DocumentCheckpoint<DocumentJson>) -> Check<()> {
    for (i, b) in cp.baselines.iter().enumerate() {
        if cp.baselines[..i].iter().any(|a| a.target == b.target) {
            return Err(corrupt(
                "codec.metadata",
                &["checkpoint".into(), "snapshot".into(), "baselines".into()],
                "Generated baseline targets must be unique.",
            ));
        }
    }
    let mut ids = HashSet::new();
    for (i, r) in cp.applied.iter().enumerate() {
        if !ids.insert(&r.plan.id)
            || r.before_revision == r.after_revision
            || r.before_revision != r.plan.expected_revision
            || r.after_revision != r.plan.next_revision
            || !r.has_exact_inverse()
        {
            return Err(corrupt(
                "codec.metadata",
                &[
                    "checkpoint".into(),
                    "snapshot".into(),
                    "applied".into(),
                    i.into(),
                ],
                "Applied plans need unique identities, matching revisions and exact inverse evidence.",
            ));
        }
    }
    let s = &cp.snapshot;
    let m = &s.model;
    if let Some(d) = validate_model_structure(m).diagnostics.first() {
        let mut path = vec!["checkpoint".into(), "snapshot".into(), "model".into()];
        path.extend_from_slice(&d.location.path);
        return Err(corrupt(d.code, &path, d.message));
    }
    if let Some(d) = validate_views(m, &s.views).into_iter().find(|d| {
        matches!(
            d.code,
            "view.duplicate-id"
                | "view.invalid-identity"
                | "view.foreign-model"
                | "view.missing-semantic-target"
                | "view.ambiguous-semantic-target"
                | "view.invalid-endpoint"
        )
    }) {
        let mut path = vec![
            "checkpoint".into(),
            "snapshot".into(),
            "views".into(),
            d.location.view_index.into(),
        ];
        path.extend(d.location.path);
        return Err(corrupt(d.code, &path, d.message));
    }
    for (i, c) in s.constraints.iter().enumerate() {
        let mut p = vec![
            "checkpoint".into(),
            "snapshot".into(),
            "constraints".into(),
            i.into(),
            "subject".into(),
        ];
        reference(m, &c.subject, &p)?;
        p.pop();
        p.push("instance".into());
        for (ri, r) in c.instance.roles.iter().enumerate() {
            for (mi, member) in r.group.members.iter().enumerate() {
                let mut path = p.clone();
                path.extend([
                    "roles".into(),
                    ri.into(),
                    "group".into(),
                    "members".into(),
                    mi.into(),
                ]);
                reference(m, &ModelEntityReference::Member(member.clone()), &path)?;
            }
        }
        p.push("parameters".into());
        for (k, v) in c.instance.parameters.iter() {
            p.push(k.into());
            value_refs(m, v, &mut p)?;
            p.pop();
        }
    }
    for (i, r) in cp.commands.iter().enumerate() {
        let (edits, reviews) = match &r.command.intent {
            SessionIntent::Edit {
                edits,
                deletion_reviews,
            } => (edits, deletion_reviews.as_slice()),
            SessionIntent::Reverse {
                deletion_reviews, ..
            } => {
                let Some(e) = &r.execution else { continue };
                (&e.edits, deletion_reviews.as_deref().unwrap_or_default())
            }
            SessionIntent::ApplyDefaults(_) => continue,
        };
        let mut path = vec![
            "checkpoint".into(),
            "commands".into(),
            i.into(),
            "command".into(),
            "deletionReviews".into(),
        ];
        let removals: Vec<_> = edits
            .iter()
            .enumerate()
            .filter(|(_, e)| {
                matches!(
                    e,
                    DocumentEdit::RemoveView(_)
                        | DocumentEdit::Entity(RecordEdit::Remove(_))
                        | DocumentEdit::Constraint(RecordEdit::Remove(_))
                        | DocumentEdit::Occurrence {
                            edit: OccurrenceEdit::Remove { .. },
                            ..
                        }
                )
            })
            .map(|(i, _)| i)
            .collect();
        if removals.len() != reviews.len()
            || removals
                .iter()
                .any(|i| reviews.iter().filter(|r| r.operation_index == *i).count() != 1)
        {
            return Err(corrupt(
                "codec.deletion-review",
                &path,
                "Retain exactly one review per historical removal.",
            ));
        }
        for (ri, review) in reviews.iter().enumerate() {
            for (j, d) in review.dependents.iter().enumerate() {
                let mut seen = HashSet::new();
                if review.dependents[..j]
                    .iter()
                    .any(|other| other.location == d.location)
                    || d.resolved_by.is_empty()
                    || d.resolved_by
                        .iter()
                        .any(|i| *i >= edits.len() || !seen.insert(i))
                {
                    path.push(ri.into());
                    return Err(corrupt(
                        "codec.deletion-review",
                        &path,
                        "Historical reviews need unique dependent locations and valid resolver operation indexes.",
                    ));
                }
            }
        }
    }
    Ok(())
}
fn reference(m: &ModelDocument, r: &ModelEntityReference, path: &[PathSegment]) -> Check<()> {
    let loc = ModelLocation {
        model_id: m.id.clone(),
        entity: None,
        path: path.to_vec(),
    };
    if let Some(d) = validate_model_reference(m, r, loc, None).first() {
        return Err(corrupt(d.code, path, d.message));
    }
    Ok(())
}
fn value_refs(m: &ModelDocument, v: &ModelValue, p: &mut Vec<PathSegment>) -> Check<()> {
    match v {
        ModelValue::Reference(r) => {
            p.push("value".into());
            reference(m, r, p)?;
            p.pop();
        }
        ModelValue::List(items) => {
            p.push("items".into());
            for (i, item) in items.iter().enumerate() {
                p.push(i.into());
                value_refs(m, item, p)?;
                p.pop();
            }
            p.pop();
        }
        ModelValue::Record(fields) => {
            p.push("fields".into());
            for (k, v) in fields.iter() {
                p.push(k.into());
                value_refs(m, v, p)?;
                p.pop();
            }
            p.pop();
        }
        _ => {}
    }
    Ok(())
}
