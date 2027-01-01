use super::{Outcome, Problem};
use super::{
    read_argument,
    wire::{Read, Wire},
};
use modeling_core::*;
use modeling_metamodel::*;
use serde_json::{Value, json};

pub(crate) fn path(parts: &[PathSegment]) -> Value {
    Value::Array(
        parts
            .iter()
            .map(|p| match p {
                PathSegment::Key(s) => json!(s),
                PathSegment::Index(i) => json!(i),
            })
            .collect(),
    )
}
pub(crate) fn location(at: &ModelLocation) -> Value {
    let mut v = json!({"modelId":at.model_id.as_str(),"path":path(&at.path)});
    if let Some(entity) = &at.entity {
        v["entity"] = entity.write();
    }
    v
}
fn status(s: AssessmentStatus) -> &'static str {
    match s {
        AssessmentStatus::Valid => "valid",
        AssessmentStatus::Invalid => "invalid",
        AssessmentStatus::Unsupported => "unsupported",
    }
}
pub(crate) fn semantics(r: &ModelValidationResult<Value>) -> Value {
    let diagnostics: Vec<_> = r.diagnostics.iter().map(|d| {
        let severity = match d.severity { Severity::Error => "error", Severity::Warning => "warning" };
        let mut v = json!({
            "code": d.code, "message": d.message, "severity": severity, "location": location(&d.location)
        });
        if let Some(p) = &d.provenance {
            let mut prov = json!({"pack": p.pack.write()});
            if let Some(c) = &p.constraint { prov["constraint"] = c.write(); }
            if let Some(rule) = &p.rule { prov["rule"] = rule.write(); }
            v["provenance"] = prov;
        }
        v
    }).collect();
    let extensions: Vec<_> = r.extensions.iter().map(super::extension_result).collect();
    let mut result = json!({
        "status":status(r.status),"structure":match r.structure{StructureStatus::Valid=>"valid",StructureStatus::Invalid=>"invalid"},
        "semantics":match r.semantics{SemanticCoverage::Complete=>"complete",SemanticCoverage::Partial=>"partial",SemanticCoverage::NotRun=>"not-run"},
        "diagnostics":diagnostics,"extensions":extensions,
    });
    if !r.external_references.is_empty() {
        result["externalReferences"] = Value::Array(
            r.external_references
                .iter()
                .map(|e| {
                    let mut v = match &e.outcome {
                        ExternalReferenceOutcome::MissingContext => {
                            json!({"status":"unavailable","reason":"missing-context"})
                        }
                        ExternalReferenceOutcome::Unavailable(reason) => {
                            json!({"status":"unavailable","reason":reason.as_str()})
                        }
                        ExternalReferenceOutcome::Mismatched { field } => {
                            json!({"status":"mismatched","field":field})
                        }
                        ExternalReferenceOutcome::Verified { observation } => {
                            json!({"status":"verified","observation":observation.write()})
                        }
                        ExternalReferenceOutcome::Malformed { field } => {
                            let mut v = json!({"status":"malformed"});
                            if let Some(field) = field {
                                v["field"] = json!(field);
                            }
                            v
                        }
                    };
                    v["pack"] = e.pack.write();
                    v["location"] = location(&e.location);
                    v
                })
                .collect(),
        );
    }
    result
}
pub(crate) fn occurrence_id(identity: &ViewOccurrenceIdentity) -> &str {
    match identity {
        ViewOccurrenceIdentity::Element(id) => id.as_str(),
        ViewOccurrenceIdentity::Connector(id) => id.as_str(),
    }
}
fn view_error(d: &ViewDiagnostic) -> Value {
    let at = &d.location;
    let mut location = json!({"modelId":at.model_id.as_str(),"viewId":at.view_id.as_str(),"viewIndex":at.view_index,"path":path(&at.path)});
    if let Some(id) = &at.occurrence_id {
        location["occurrenceId"] = json!(occurrence_id(id));
    }
    let mut v = json!({"code":d.code,"severity":"error","message":d.message,"location":location});
    if let Some(target) = &d.semantic_target {
        v["semanticTarget"] = target.write();
    }
    v
}
pub(crate) fn notation_result(result: &Result<ResolvedNotation, Vec<NotationDiagnostic>>) -> Value {
    match result {
        Ok(resolved) => {
            let v = &resolved.validated;
            json!({"ok":true,"value":{
                "notation":v.notation.write(),"appearance":v.appearance.write(),"accessibility":v.accessibility.write(),
                "accessibilityAssessment":"pending-host-verification","themeId":resolved.theme_id,"tokenValues":resolved.token_values
            }})
        }
        Err(errors) => {
            let diagnostics: Vec<_> = errors
                .iter()
                .map(|d| {
                    let at = &d.location;
                    let location = json!({
                        "modelId": at.model_id.as_str(), "viewId": at.view_id.as_str(),
                        "occurrenceId": occurrence_id(&at.occurrence_id), "path": path(&at.path)
                    });
                    let mut v = json!({
                        "code": d.code, "severity":"error", "message": d.message,
                        "notation": d.notation.write(), "location": location
                    });
                    if let Some(target) = &d.semantic_target {
                        v["semanticTarget"] = target.write();
                    }
                    v
                })
                .collect();
            json!({"ok":false,"diagnostics":diagnostics})
        }
    }
}
// The dimensional proof constructs a type by spreading a TypeReference.
// The enclosing manifest already carries that owner. Accept only the identical pin.
fn assessment_registry(input: &Value) -> Read<Vec<PackDefinition>> {
    let mut registry = input.clone();
    if let Some(packs) = registry.as_array_mut() {
        for pack in packs {
            let pin = PackReference::read(pack)?.write();
            if let Some(types) = pack["types"].as_array_mut() {
                for ty in types {
                    if ty.get("pack") == Some(&pin) {
                        ty.as_object_mut()
                            .expect("type with a pack field")
                            .remove("pack");
                    }
                }
            }
        }
    }
    read_argument(&registry)
}

pub(crate) struct Context {
    packs: Vec<PackDefinition>,
    rules: Vec<RuleRegistration>,
    notations: Vec<NotationDefinition>,
    theme: HostTheme,
    pub evidence: Option<ExternalEvidence>,
}
impl Context {
    pub fn read(context: &Value) -> Read<Self> {
        Self::with_packs(context, assessment_registry(&context["packs"])?)
    }
    pub(super) fn with_packs(context: &Value, packs: Vec<PackDefinition>) -> Read<Self> {
        let rules: Vec<_> = read_argument(&context["validationRules"])?;
        let notations: Vec<_> = read_argument(&context["notations"])?;
        let theme = read_argument(&context["theme"])?;
        Ok(Self {
            packs,
            rules,
            notations,
            theme,
            evidence: context
                .get("externalEvidence")
                .map(super::wire::read_evidence),
        })
    }
    pub fn assessment(&self) -> AssessmentContext<'_> {
        AssessmentContext {
            packs: &self.packs,
            validation_rules: &self.rules,
            notations: &self.notations,
            theme: &self.theme,
        }
    }
}
pub(crate) fn assess(args: &[Value]) -> Read<Outcome> {
    let [checkpoint, context] = args else {
        return Err(Problem::Invalid("expected checkpoint and context".into()));
    };
    let cp: DocumentCheckpoint<Value> = read_argument(checkpoint)?;
    let ctx = Context::read(context)?;
    let checked = assess_session_checkpoint(&cp, &ctx.assessment(), ctx.evidence.as_ref());
    Ok(Outcome::Returned(render(
        checked.into(),
        &cp.snapshot.extensions,
    )))
}
pub(crate) fn render(checked: EditAssessment, envelopes: &[ExtensionEnvelope<Value>]) -> Value {
    let diagnostics: Vec<_> = checked.diagnostics.iter().map(|d| {
        let section = match d.location.section {
            DocumentSection::Constraints => "constraints",
            DocumentSection::Views => "views",
            DocumentSection::NotationBindings => "notationBindings",
            DocumentSection::Command => "command"
        };
        json!({
            "code": d.code, "severity":"error", "message": d.message,
            "location": {"modelId":d.location.model_id.as_str(), "section":section, "path":path(&d.location.path)}
        })
    }).collect();
    let notation: Vec<_> = checked
        .notation
        .iter()
        .map(|(b, n)| json!({"binding":b.write(),"result":notation_result(n)}))
        .collect();
    let views: Vec<_> = checked.views.iter().map(view_error).collect();
    let semantic = ModelValidationResult {
        status: checked.semantic_status,
        structure: checked.structure,
        semantics: checked.semantics,
        diagnostics: checked.semantic_diagnostics,
        external_references: checked.external_references,
        extensions: checked
            .extensions
            .into_iter()
            .zip(envelopes)
            .map(|(status, envelope)| ExtensionSupport {
                status,
                envelope,
                semantic_validation: SemanticValidation::NotPerformed,
            })
            .collect(),
    };
    json!({
        "status":status(checked.status),"semantics":semantics(&semantic),"views":views,"notation":notation,"diagnostics":diagnostics,
        "lifecycle":match checked.lifecycle{LifecycleStatus::Valid=>"valid",LifecycleStatus::Invalid=>"invalid",LifecycleStatus::NotChecked=>"not-checked"}
    })
}
