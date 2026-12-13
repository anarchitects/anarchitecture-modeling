use super::*;
use crate::{
    checks::{blank, exact_version},
    codec::DocumentData,
    comparison::{
        data::{key, object, order, text, unordered},
        definitions,
    },
};

pub(crate) fn canonical_policy(policy: &AuthoringPolicy) -> Option<AuthoringPolicy> {
    if policy.contract_version != AUTHORING_POLICY_CONTRACT_VERSION
        || blank(&policy.id)
        || !exact_version(&policy.version)
        || blank(&policy.profile.id)
        || !exact_version(&policy.profile.version)
        || policy.allow_missing.len() > DOCUMENT_CODEC_LIMITS.max_collection
        || !crate::codec::fits_document_limits(&policy.document_data())
    {
        return None;
    }
    for s in &policy.allow_missing {
        let p = &s.target_type.pack;
        if blank(&p.id)
            || !exact_version(&p.version)
            || !matches!(p.contract_version.as_str(), "1" | "1.2")
            || !s.target_type.id.contains(':')
            || !s.property.contains(':')
        {
            return None;
        }
    }
    let mut policy = policy.clone();
    order(&mut policy.allow_missing);
    if policy.allow_missing.windows(2).any(|s| s[0] == s[1]) {
        return None;
    }
    Some(policy)
}

fn notation(n: &NotationDefinition) -> DocumentJson {
    let a = &n.accessibility;
    object([
        ("reference", n.reference.document_data()),
        ("type", n.target_type.document_data()),
        ("defaults", n.defaults.document_data()),
        (
            "allowedOverrides",
            DocumentJson::Object(
                n.allowed_overrides
                    .iter()
                    .map(|(k, v)| (k.as_str().into(), v.document_data()))
                    .collect(),
            ),
        ),
        (
            "accessibility",
            object([
                ("labelRequired", a.label_required.document_data()),
                (
                    "nonColorCueRequired",
                    a.non_color_cue_required.document_data(),
                ),
                (
                    "minimumTextContrast",
                    a.minimum_text_contrast.document_data(),
                ),
                (
                    "minimumGraphicContrast",
                    a.minimum_graphic_contrast.document_data(),
                ),
            ]),
        ),
    ])
}

/// Bind the selected policy to the exact definitions used to assess this document.
pub fn resolve_authoring_binding<T>(
    cp: &DocumentCheckpoint<T>,
    ctx: &AuthoringContext,
) -> Option<AuthoringBinding> {
    let policy = canonical_policy(ctx.policy?)?;
    let mut profile = cp.snapshot.profile.clone();
    if policy.profile != profile.identity {
        return None;
    }
    let ctx_defs = ctx.document.assessment;
    let mut composition = compose_modeling_profile(&profile, ctx_defs.packs).ok()?;
    for s in &policy.allow_missing {
        let t = resolve_type_definition(&composition, &s.target_type).ok()?;
        if !t.properties.iter().any(|p| {
            p.id == s.property && p.required && matches!(p.value, ValueDefinition::Scalar { .. })
        }) {
            return None;
        }
    }
    order(&mut profile.selections);
    let mut defaults = ctx.document.default_rules.to_vec();
    order(&mut defaults);
    let mut notations: Vec<_> = ctx_defs.notations.iter().map(notation).collect();
    order(&mut notations);
    let theme = ctx_defs.theme;
    let data = object([
        ("profile", profile.document_data()),
        (
            "packs",
            unordered(&mut composition.packs, definitions::pack),
        ),
        (
            "rules",
            unordered(
                &mut ctx_defs.validation_rules.to_vec(),
                definitions::registration,
            ),
        ),
        ("defaultRules", defaults.document_data()),
        ("notations", DocumentJson::Array(notations)),
        (
            "theme",
            object([
                ("id", text(&theme.id)),
                (
                    "tokens",
                    DocumentJson::Object(
                        theme
                            .tokens
                            .iter()
                            .map(|(k, v)| (k.clone(), text(v)))
                            .collect(),
                    ),
                ),
            ]),
        ),
    ]);
    if !crate::codec::fits_document_limits(&data) {
        return None;
    }
    let key = key(&data);
    if key.len() > DOCUMENT_CODEC_LIMITS.max_string_length {
        return None;
    }
    Some(AuthoringBinding {
        policy,
        definition_key: String::from_utf16(&key).ok()?,
    })
}

fn deficiency(
    model: &ModelDocument,
    d: &ValidationDiagnostic,
    policy: &AuthoringPolicy,
) -> Option<AuthoringDeficiency> {
    use PathSegment::{Index, Key};
    let [Key(m), Key(collection), Index(i), Key(props), Key(property)] = d.location.path.as_slice()
    else {
        return None;
    };
    if d.code != "validation.required-property" || m != "model" || props != "properties" {
        return None;
    }
    let entity = d.location.entity.as_ref()?;
    let (kind, ty, properties) = match entity {
        ModelEntityReference::Element(r) if collection == "elements" && r.model_id == model.id => {
            let e = model.elements.get(*i).filter(|e| e.id == r.id)?;
            (TypeKind::Element, &e.type_id, &e.properties)
        }
        ModelEntityReference::Member(r) if collection == "members" && r.model_id == model.id => {
            let e = model.members.get(*i).filter(|e| e.id == r.id)?;
            (TypeKind::Member, &e.type_id, &e.properties)
        }
        ModelEntityReference::Relationship(r)
            if collection == "relationships" && r.model_id == model.id =>
        {
            let e = model.relationships.get(*i).filter(|e| e.id == r.id)?;
            (TypeKind::Relationship, &e.type_id, &e.properties)
        }
        _ => return None,
    };
    if properties.get(property).is_some() {
        return None;
    }
    let selector = policy.allow_missing.iter().find(|s| {
        s.target_type.kind == kind && s.target_type.id == *ty && s.property == *property
    })?;
    Some(AuthoringDeficiency {
        entity: entity.clone(),
        property: property.clone(),
        target_type: selector.target_type.clone(),
        policy: PackReference {
            id: policy.id.clone(),
            version: policy.version.clone(),
            contract_version: policy.contract_version.clone(),
        },
    })
}
pub(crate) struct AuthoringGate<'a> {
    pub binding: &'a AuthoringBinding,
    pub selected: Option<&'a AuthoringBinding>,
}
impl AuthoringGate<'_> {
    fn decision<T>(
        &self,
        cp: &DocumentCheckpoint<T>,
        a: &EditAssessment,
    ) -> Result<(AuthoringAdmission, Vec<AuthoringDeficiency>), (&'static str, &'static str)> {
        if self.selected != Some(self.binding) {
            return Err((
                "authoring.binding",
                "Supply the authorized exact policy and unchanged definition context; no fallback or policy migration is implicit.",
            ));
        }
        if a.lifecycle != LifecycleStatus::Valid
            || a.structure != StructureStatus::Valid
            || a.semantics != SemanticCoverage::Complete
            || !a.views.is_empty()
            || !a.diagnostics.is_empty()
            || a.notation.iter().any(|(_, v)| v.is_err())
        {
            return Err((
                "authoring.invariants",
                "Structure, supported coverage, views, notation and lifecycle must remain valid.",
            ));
        }
        if a.status == AssessmentStatus::Valid {
            return Ok((AuthoringAdmission::Complete, vec![]));
        }
        let mut deficiencies = vec![];
        for d in a
            .semantic_diagnostics
            .iter()
            .filter(|d| d.severity == Severity::Error)
        {
            let missing = deficiency(&cp.snapshot.model, d, &self.binding.policy).ok_or((
                "authoring.semantic-violation",
                "Every semantic error must be an explicitly selected absent required top-level scalar property.",
            ))?;
            deficiencies.push(missing);
        }
        if deficiencies.is_empty() {
            return Err((
                "authoring.unsupported",
                "Unsupported or unexplained semantic state is never admitted.",
            ));
        }
        order(&mut deficiencies);
        Ok((AuthoringAdmission::Incomplete, deficiencies))
    }
    pub(crate) fn admits<T>(&self, cp: &DocumentCheckpoint<T>, a: &EditAssessment) -> bool {
        self.decision(cp, a).is_ok()
    }
    pub(super) fn classify<T>(
        &self,
        cp: &DocumentCheckpoint<T>,
        assessment: EditAssessment,
    ) -> AuthoringAssessment {
        let (admission, deficiencies, diagnostics) = match self.decision(cp, &assessment) {
            Ok((admission, deficiencies)) => (admission, deficiencies, vec![]),
            Err((code, msg)) => (
                AuthoringAdmission::Blocked,
                vec![],
                vec![error(cp, code, msg)],
            ),
        };
        AuthoringAssessment {
            admission,
            deficiencies,
            diagnostics,
            assessment,
        }
    }
}
pub(super) fn empty_import(command: &DocumentCommand) -> bool {
    matches!(
        &command.intent,
        SessionIntent::Edit { edits, deletion_reviews }
            if edits.is_empty() && deletion_reviews.is_empty()
    )
}
pub(crate) fn import_index<T>(cp: &AuthoringCheckpoint<T>) -> Option<usize> {
    let mut receipts = cp
        .document
        .commands
        .iter()
        .enumerate()
        .filter(|(_, r)| r.command.id == cp.import_command_id);
    let (index, receipt) = receipts.next()?;
    (empty_import(&receipt.command) && receipts.next().is_none()).then_some(index)
}
pub(crate) fn classify_checkpoint<T>(
    cp: &AuthoringCheckpoint<T>,
    ctx: &AuthoringContext,
    assessment: EditAssessment,
) -> AuthoringAssessment {
    let selected = resolve_authoring_binding(&cp.document, ctx);
    let gate = AuthoringGate {
        binding: &cp.binding,
        selected: selected.as_ref(),
    };
    let mut result = gate.classify(&cp.document, assessment);
    if import_index(cp).is_none() {
        result.admission = AuthoringAdmission::Blocked;
        result.diagnostics = vec![error(
            &cp.document,
            "authoring.import",
            "Retain the explicit guarded import receipt.",
        )];
    }
    result
}
pub fn assess_authoring_checkpoint<T>(
    cp: &AuthoringCheckpoint<T>,
    ctx: &AuthoringContext,
) -> AuthoringAssessment {
    let a = assess_session_checkpoint(
        &cp.document,
        ctx.document.assessment,
        ctx.document.external_evidence,
    );
    classify_checkpoint(cp, ctx, a.into())
}
