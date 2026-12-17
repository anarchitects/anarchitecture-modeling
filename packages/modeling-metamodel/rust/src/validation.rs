//! Deterministic validation of a typed model and its explicitly supplied definitions.
use crate::*;
use anarchitects_modeling_core::*;
use std::collections::HashMap;

#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub enum AssessmentStatus {
    Valid,
    Invalid,
    Unsupported,
}
#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub enum SemanticCoverage {
    Complete,
    Partial,
    NotRun,
}
#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub enum StructureStatus {
    Valid,
    Invalid,
}

#[derive(Clone, Debug, PartialEq)]
pub struct BoundRole {
    pub role: String,
    pub group: MemberReferenceGroup,
}
#[derive(Clone, Debug)]
pub struct ConstraintInstance {
    pub definition: ConstraintReference,
    pub roles: Vec<BoundRole>,
    pub parameters: ModelProperties,
}
impl PartialEq for ConstraintInstance {
    fn eq(&self, other: &Self) -> bool {
        self.definition == other.definition
            && self.roles == other.roles
            && crate::guards::same_properties(&self.parameters, &other.parameters)
    }
}
#[derive(Clone, Debug, PartialEq)]
pub struct ConstraintBinding {
    pub subject: ModelEntityReference,
    pub instance: ConstraintInstance,
}
#[derive(Clone, Debug, PartialEq)]
pub struct RuleRegistration {
    pub pack: PackReference,
    pub rule: RuleReference,
}

#[derive(Debug)]
pub struct ModelValidationInput<'a, 'ext, T> {
    pub model: &'a ModelDocument,
    pub profile: &'a ProfileDefinition,
    pub registry: &'a [PackDefinition],
    pub constraints: &'a [ConstraintBinding],
    pub extensions: &'ext [ExtensionEnvelope<T>],
    pub rules: &'a [RuleRegistration],
}
#[derive(Clone, Debug, PartialEq)]
pub struct ValidationProvenance {
    pub pack: PackReference,
    pub constraint: Option<ConstraintReference>,
    pub rule: Option<RuleReference>,
}
impl ValidationProvenance {
    fn pack(pack: &PackReference) -> Self {
        Self {
            pack: pack.clone(),
            constraint: None,
            rule: None,
        }
    }
    fn constraint(r: &ConstraintReference, d: Option<&ConstraintDefinition>) -> Self {
        Self {
            pack: r.pack.clone(),
            constraint: Some(r.clone()),
            rule: d.map(|c| c.rule.clone()),
        }
    }
}
#[derive(Clone, Debug, PartialEq)]
pub struct ValidationDiagnostic {
    pub code: String,
    pub severity: Severity,
    pub message: String,
    pub location: ModelLocation,
    pub provenance: Option<ValidationProvenance>,
}
impl ValidationDiagnostic {
    fn structural(d: ModelDiagnostic, source: Option<&ValidationProvenance>) -> Self {
        Self {
            code: d.code.into(),
            severity: d.severity,
            message: d.message.into(),
            location: d.location,
            provenance: source.cloned(),
        }
    }
}
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct ExternalReferenceResult {
    pub outcome: ExternalReferenceOutcome,
    pub location: ModelLocation,
    pub pack: PackReference,
}
#[derive(Debug, PartialEq)]
pub struct ModelValidationResult<'a, T> {
    pub status: AssessmentStatus,
    pub structure: StructureStatus,
    pub semantics: SemanticCoverage,
    pub diagnostics: Vec<ValidationDiagnostic>,
    pub external_references: Vec<ExternalReferenceResult>,
    pub extensions: Vec<ExtensionSupport<'a, T>>,
}

macro_rules! at {
    ($location:expr, $($segment:expr),+ $(,)?) => {{
        let mut next = (*$location).clone();
        next.path.extend([$(PathSegment::from($segment)),+]);
        next
    }};
}
mod constraints;
mod properties;

fn entity_type<'a>(
    model: &'a ModelDocument,
    r: &ModelEntityReference,
) -> Option<(TypeKind, &'a str)> {
    match r {
        ModelEntityReference::Element(r) if r.model_id == model.id => model
            .elements
            .iter()
            .find(|e| e.id == r.id)
            .map(|e| (TypeKind::Element, e.type_id.as_str())),
        ModelEntityReference::Member(r) if r.model_id == model.id => model
            .members
            .iter()
            .find(|e| e.id == r.id)
            .map(|e| (TypeKind::Member, e.type_id.as_str())),
        ModelEntityReference::Relationship(r) if r.model_id == model.id => model
            .relationships
            .iter()
            .find(|e| e.id == r.id)
            .map(|e| (TypeKind::Relationship, e.type_id.as_str())),
        _ => None,
    }
}
fn constraint<'a>(
    composition: &'a ComposedProfile,
    r: &ConstraintReference,
) -> Option<&'a ConstraintDefinition> {
    composition
        .packs
        .iter()
        .find(|p| p.pin == r.pack)?
        .constraints
        .iter()
        .find(|c| c.id == r.id)
}
enum Entity<'a> {
    Element(&'a ModelElement),
    Member(&'a ModelMember),
    Relationship(&'a ModelRelationship),
}
struct EffectiveDefinition<'a> {
    pack: &'a PackReference,
    ty: TypeDefinition,
    sources: HashMap<&'a str, &'a PackReference>,
}
struct Validator<'a> {
    evidence: crate::external::EvidenceLookup<'a>,
    model: &'a ModelDocument,
    composition: &'a ComposedProfile,
    diagnostics: Vec<ValidationDiagnostic>,
    external_references: Vec<ExternalReferenceResult>,
}
impl Validator<'_> {
    fn report(
        &mut self,
        code: &str,
        location: ModelLocation,
        message: &str,
        provenance: Option<&ValidationProvenance>,
        severity: Severity,
    ) {
        self.diagnostics.push(ValidationDiagnostic {
            code: code.into(),
            message: message.into(),
            location,
            provenance: provenance.cloned(),
            severity,
        });
    }
    fn error(
        &mut self,
        code: &str,
        location: ModelLocation,
        message: &str,
        source: &ValidationProvenance,
    ) {
        self.report(code, location, message, Some(source), Severity::Error);
    }
    fn matches(&self, r: &ModelEntityReference, allowed: &[TypeReference]) -> bool {
        let Some((kind, id)) = entity_type(self.model, r) else {
            return false;
        };
        // Composition already validated every referenced pin and rejected ambiguous kind/ID pairs.
        allowed.iter().any(|t| t.kind == kind && t.id == id)
    }
    fn entity(
        &mut self,
        definitions: &[EffectiveDefinition],
        entity: Entity,
        mut location: ModelLocation,
        bindings: &[ConstraintBinding],
    ) {
        let model_id = self.model.id.clone();
        let (kind, id, properties, subject) = match entity {
            Entity::Element(e) => (
                TypeKind::Element,
                &e.type_id,
                &e.properties,
                ModelEntityReference::Element(ElementReference {
                    model_id,
                    id: e.id.clone(),
                }),
            ),
            Entity::Member(m) => (
                TypeKind::Member,
                &m.type_id,
                &m.properties,
                ModelEntityReference::Member(MemberReference {
                    model_id,
                    id: m.id.clone(),
                }),
            ),
            Entity::Relationship(r) => (
                TypeKind::Relationship,
                &r.type_id,
                &r.properties,
                ModelEntityReference::Relationship(RelationshipReference {
                    model_id,
                    id: r.id.clone(),
                }),
            ),
        };
        location.entity = Some(subject.clone());
        let Some(entry) = definitions
            .iter()
            .find(|e| e.ty.shape.kind() == kind && &e.ty.id == id)
        else {
            self.report(
                "validation.missing-type",
                at!(&location, "type"),
                "Register this exact entity kind/type in the selected profile.",
                None,
                Severity::Error,
            );
            return;
        };
        let source = ValidationProvenance::pack(entry.pack);
        self.properties(
            properties,
            &entry.ty.properties,
            &at!(&location, "properties"),
            &source,
            &entry.sources,
        );
        match (&entry.ty.shape, entity) {
            (TypeShape::Member { owners }, Entity::Member(m)) => {
                if !self.matches(&ModelEntityReference::Element(m.owner.clone()), owners) {
                    self.error(
                        "validation.owner-type",
                        at!(&location, "owner"),
                        "Select an owner with a type permitted by this member definition.",
                        &source,
                    );
                }
            }
            (TypeShape::Relationship { endpoint_pairs }, Entity::Relationship(rel)) => {
                let from = ModelEntityReference::Element(rel.source.clone());
                let to = ModelEntityReference::Element(rel.target.clone());
                if !endpoint_pairs.iter().any(|p| {
                    self.matches(&from, &p.source.types) && self.matches(&to, &p.target.types)
                }) {
                    self.error(
                        "validation.endpoint-pair",
                        location.clone(),
                        "Use one allowed source/target pair; separate allowed endpoints do not imply every combination.",
                        &source,
                    );
                }
            }
            _ => {}
        }
        for r in &entry.ty.constraints {
            if let Some(d) = constraint(self.composition, r)
                && d.mandatory
                && !bindings
                    .iter()
                    .any(|b| b.subject == subject && b.instance.definition == *r)
            {
                self.error(
                    "validation.missing-constraint",
                    at!(&location, "constraints", r.id.as_str()),
                    "Supply an instance of this mandatory constraint for the entity.",
                    &ValidationProvenance::constraint(r, Some(d)),
                );
            }
        }
    }
}

pub fn validate_model<'a, T>(
    input: &ModelValidationInput<'_, 'a, T>,
) -> ModelValidationResult<'a, T> {
    validate_model_with_evidence(input, None)
}

/// Validate marked references against observations selected by the caller.
pub fn validate_model_with_evidence<'a, T>(
    input: &ModelValidationInput<'_, 'a, T>,
    evidence: Option<&ExternalEvidence>,
) -> ModelValidationResult<'a, T> {
    validate_composed(
        input,
        &compose_modeling_profile(input.profile, input.registry),
        evidence,
    )
}

pub(crate) fn validate_composed<'a, T>(
    input: &ModelValidationInput<'_, 'a, T>,
    composed: &MetamodelResult<ComposedProfile>,
    evidence: Option<&ExternalEvidence>,
) -> ModelValidationResult<'a, T> {
    let model = input.model;
    let root = ModelLocation {
        model_id: model.id.clone(),
        entity: None,
        path: vec![],
    };
    let structural = validate_model_structure(model);
    let empty = ComposedProfile {
        profile: input.profile.clone(),
        packs: vec![],
    };
    let composition = composed.as_ref().unwrap_or(&empty);
    let mut validator = Validator {
        evidence: crate::external::EvidenceLookup::new(evidence),
        model,
        composition,
        external_references: vec![],
        diagnostics: structural
            .diagnostics
            .into_iter()
            .map(|d| ValidationDiagnostic::structural(d, None))
            .collect(),
    };
    validator.check_binding_structure(input.constraints, &root);
    let structure = if validator.diagnostics.is_empty() {
        StructureStatus::Valid
    } else {
        StructureStatus::Invalid
    };
    if let Err(errors) = composed {
        for e in errors {
            validator.report(
                &format!("profile.{}", e.code),
                at!(&root, "profile", e.path.as_str()),
                &e.message,
                None,
                Severity::Error,
            );
        }
    }
    if model.profile != input.profile.identity {
        validator.report(
            "validation.profile-mismatch",
            at!(&root, "model", "profile"),
            "Validate against the exact profile pinned by the model.",
            None,
            Severity::Error,
        );
    }
    let extensions=input.extensions.iter().enumerate().map(|(i,e)|{
        let support=inspect_extension_support(e,composition);
        let code = match support.status {
            Registration::Supported => "validation.unvalidated-extension",
            Registration::Unsupported => "validation.unsupported-extension",
        };
        validator.report(
            code,
            at!(&root,"extensions",i),
            "Payload is preserved untouched; registration availability does not validate extension semantics.",
            Some(&ValidationProvenance::pack(&e.pack)),
            Severity::Warning,
        );
        support
    }).collect();
    let semantics = if structure == StructureStatus::Invalid
        || composed.is_err()
        || model.profile != input.profile.identity
    {
        SemanticCoverage::NotRun
    } else {
        let mut definitions = vec![];
        for pack in &composition.packs {
            for base in &pack.types {
                let mut sources = HashMap::new();
                for addon in &composition.packs {
                    if let Some(a) = &addon.additive_profile
                        && a.targets.iter().any(|r| {
                            r.kind == base.shape.kind() && r.pack == pack.pin && r.id == base.id
                        })
                    {
                        sources.extend(a.properties.iter().map(|p| (p.id.as_str(), &addon.pin)));
                    }
                }
                let ty = crate::composition::bound_type(&composition.packs, &pack.pin, base)
                    .unwrap_or_else(|| base.clone());
                validator.defaults(
                    &ty.properties,
                    &at!(
                        &root,
                        "definitions",
                        pack.pin.id.as_str(),
                        ty.shape.kind().as_str(),
                        ty.id.as_str(),
                        "properties"
                    ),
                    &ValidationProvenance::pack(&pack.pin),
                    &sources,
                );
                definitions.push(EffectiveDefinition {
                    pack: &pack.pin,
                    ty,
                    sources,
                });
            }
        }
        for (i, e) in model.elements.iter().enumerate() {
            validator.entity(
                &definitions,
                Entity::Element(e),
                at!(&root, "model", "elements", i),
                input.constraints,
            );
        }
        for (i, m) in model.members.iter().enumerate() {
            validator.entity(
                &definitions,
                Entity::Member(m),
                at!(&root, "model", "members", i),
                input.constraints,
            );
        }
        for (i, r) in model.relationships.iter().enumerate() {
            validator.entity(
                &definitions,
                Entity::Relationship(r),
                at!(&root, "model", "relationships", i),
                input.constraints,
            );
        }
        for (i, b) in input.constraints.iter().enumerate() {
            let mut location = at!(&root, "constraints", i, "instance");
            location.entity = Some(b.subject.clone());
            validator.binding(b, &definitions, input.rules, &location);
        }
        if validator
            .diagnostics
            .iter()
            .any(|d| d.severity == Severity::Warning)
        {
            SemanticCoverage::Partial
        } else {
            SemanticCoverage::Complete
        }
    };
    let status = if validator
        .diagnostics
        .iter()
        .any(|d| d.severity == Severity::Error)
    {
        AssessmentStatus::Invalid
    } else if semantics != SemanticCoverage::Complete {
        AssessmentStatus::Unsupported
    } else {
        AssessmentStatus::Valid
    };
    ModelValidationResult {
        status,
        structure,
        semantics,
        diagnostics: validator.diagnostics,
        external_references: validator.external_references,
        extensions,
    }
}
