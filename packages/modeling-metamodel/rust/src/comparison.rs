//! Read-only comparison of trusted snapshots within the same model identity.
use crate::codec::DocumentData;
use crate::*;
use anarchitects_modeling_core::*;
use data::{constraint_path, key, object, text, unordered};
pub(crate) mod data;
pub(crate) mod definitions;
mod diff;

pub const SEMANTIC_COMPARISON_CONTRACT_VERSION: &str = "1";
pub const SEMANTIC_MODEL_SCOPE: &str = "semantic-model";
const EXCLUDED: &[&str] = &[
    "model.revision",
    "views",
    "notationBindings",
    "applied",
    "baselines",
];

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum ComparisonStatus {
    Equivalent,
    Different,
    Incomplete,
    Incompatible,
}
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum ComparisonSection {
    Model,
    Profile,
    Constraints,
    Extensions,
}
impl ComparisonSection {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Model => "model",
            Self::Profile => "profile",
            Self::Constraints => "constraints",
            Self::Extensions => "extensions",
        }
    }
}
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum ComparisonSide {
    Before,
    After,
    Both,
}
impl ComparisonSide {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Before => "before",
            Self::After => "after",
            Self::Both => "both",
        }
    }
}
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum DifferenceKind {
    Added,
    Removed,
    Changed,
}

/// An adapter that encounters an undeclared field supplies its location only.
/// Its value has no contract-1 semantics and must not be interpreted.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct ComparisonField {
    pub section: ComparisonSection,
    pub path: Vec<PathSegment>,
}
/// Borrow the snapshot and the registry used to interpret it. A native caller
/// with fully typed data supplies an empty `unclassified` slice.
pub struct SemanticComparisonInput<'a, T> {
    pub snapshot: &'a DocumentSnapshot<T>,
    pub packs: &'a [PackDefinition],
    pub rules: &'a [RuleRegistration],
    pub external_evidence: Option<&'a ExternalEvidence>,
    pub unclassified: &'a [ComparisonField],
}
#[derive(Clone, Debug, PartialEq)]
pub struct ComparisonEvidence {
    pub model_id: ModelId,
    pub revision: ModelRevision,
    pub format_version: u32,
    pub profile: ProfileDefinition,
    pub packs: Vec<PackReference>,
    pub rules: Vec<RuleRegistration>,
}
impl ComparisonEvidence {
    fn new<T>(input: &SemanticComparisonInput<T>) -> Self {
        let model = &input.snapshot.model;
        let mut profile = input.snapshot.profile.clone();
        data::order(&mut profile.selections);
        let mut packs: Vec<_> = profile.selections.iter().map(|s| s.pack.clone()).collect();
        data::order(&mut packs);
        packs.dedup();
        let mut rules = input.rules.to_vec();
        unordered(&mut rules, definitions::registration);
        Self {
            model_id: model.id.clone(),
            revision: model.revision.clone(),
            format_version: model.format_version,
            profile,
            packs,
            rules,
        }
    }
}
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct ComparisonLocation {
    pub model_id: ModelId,
    pub section: ComparisonSection,
    pub path: Vec<PathSegment>,
}
impl ComparisonLocation {
    fn data(&self) -> DocumentJson {
        object([
            ("modelId", text(self.model_id.as_str())),
            ("section", text(self.section.as_str())),
            ("path", self.path.document_data()),
        ])
    }
}
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct ComparisonDiagnostic {
    pub code: String,
    pub side: ComparisonSide,
    pub location: ComparisonLocation,
    pub message: String,
}
#[derive(Clone, Debug, PartialEq)]
pub struct SemanticDifference {
    pub kind: DifferenceKind,
    pub location: ComparisonLocation,
    pub before: Option<DocumentJson>,
    pub after: Option<DocumentJson>,
}
#[derive(Clone, Debug, PartialEq)]
pub struct ComparisonCoverage {
    pub status: SemanticCoverage,
    pub excluded: &'static [&'static str],
}
#[derive(Clone, Debug, PartialEq)]
pub struct SemanticComparisonResult {
    pub contract_version: &'static str,
    pub scope: &'static str,
    pub status: ComparisonStatus,
    pub coverage: ComparisonCoverage,
    pub before: ComparisonEvidence,
    pub after: ComparisonEvidence,
    pub differences: Vec<SemanticDifference>,
    pub diagnostics: Vec<ComparisonDiagnostic>,
}
impl SemanticComparisonResult {
    fn report(
        &mut self,
        side: ComparisonSide,
        field: ComparisonField,
        code: impl Into<String>,
        message: impl Into<String>,
    ) {
        let model = if side == ComparisonSide::After {
            &self.after.model_id
        } else {
            &self.before.model_id
        };
        self.diagnostics.push(ComparisonDiagnostic {
            side,
            code: code.into(),
            message: message.into(),
            location: ComparisonLocation {
                model_id: model.clone(),
                section: field.section,
                path: field.path,
            },
        });
    }
    fn finish(mut self, status: ComparisonStatus, coverage: SemanticCoverage) -> Self {
        self.status = status;
        self.coverage.status = coverage;
        self.diagnostics.sort_by_cached_key(|d| {
            key(&object([
                ("code", text(&d.code)),
                ("side", text(d.side.as_str())),
                ("location", d.location.data()),
                ("message", text(&d.message)),
            ]))
        });
        self.differences
            .sort_by_cached_key(|d| key(&d.location.data()));
        self
    }
    fn incompatible(mut self, section: ComparisonSection, code: &str, message: &str) -> Self {
        self.report(
            ComparisonSide::Both,
            ComparisonField {
                section,
                path: vec![],
            },
            code,
            message,
        );
        self.finish(ComparisonStatus::Incompatible, SemanticCoverage::NotRun)
    }
}

struct Prepared {
    model: ModelDocument,
    constraints: Vec<ConstraintBinding>,
    definitions: Vec<u16>,
    valid: bool,
}

/// Compare supported semantics, retaining revisions as evidence. Payload types
/// need no Clone, Eq, or serialization implementation.
pub fn compare_document_snapshots<A, B>(
    contract_version: &str,
    scope: &str,
    before: &SemanticComparisonInput<A>,
    after: &SemanticComparisonInput<B>,
) -> SemanticComparisonResult {
    use ComparisonSection::{Model, Profile};
    let mut result = SemanticComparisonResult {
        contract_version: SEMANTIC_COMPARISON_CONTRACT_VERSION,
        scope: SEMANTIC_MODEL_SCOPE,
        status: ComparisonStatus::Incomplete,
        coverage: ComparisonCoverage {
            status: SemanticCoverage::NotRun,
            excluded: EXCLUDED,
        },
        before: ComparisonEvidence::new(before),
        after: ComparisonEvidence::new(after),
        differences: vec![],
        diagnostics: vec![],
    };
    if contract_version != SEMANTIC_COMPARISON_CONTRACT_VERSION || scope != SEMANTIC_MODEL_SCOPE {
        return result.incompatible(
            Model,
            "comparison.contract",
            "Use comparison contract 1 and the semantic-model scope.",
        );
    }
    if result.before.model_id != result.after.model_id {
        return result.incompatible(
            Model,
            "comparison.model-identity",
            "Different model identities require a separately defined reconciliation contract.",
        );
    }
    if result.before.format_version != 2 || result.after.format_version != 2 {
        return result.incompatible(
            Model,
            "comparison.model-format",
            "Only model format 2 is supported.",
        );
    }
    if result.before.profile != result.after.profile {
        return result.incompatible(
            Profile,
            "comparison.profile",
            "Compare identical exact profile selections; upgrades require an explicit migration/comparison rule.",
        );
    }
    if result
        .before
        .packs
        .iter()
        .any(|p| !crate::checks::supports(&p.contract_version))
    {
        return result.incompatible(
            Profile,
            "comparison.metamodel-contract",
            "Use a supported module or additive profile contract.",
        );
    }
    let left = prepare(before, ComparisonSide::Before, &mut result);
    let right = prepare(after, ComparisonSide::After, &mut result);
    let (Some(left), Some(right)) = (left, right) else {
        return result.finish(ComparisonStatus::Incomplete, SemanticCoverage::NotRun);
    };
    if left.definitions != right.definitions || result.before.rules != result.after.rules {
        return result.incompatible(
            Profile,
            "comparison.definitions",
            "Exact selected definitions and rule registrations must agree, including their content under the same version.",
        );
    }
    if !left.valid || !right.valid {
        return result.finish(ComparisonStatus::Incomplete, SemanticCoverage::NotRun);
    }
    diff::compare(&left, &right, &mut result);
    if !result.diagnostics.is_empty() {
        return result.finish(ComparisonStatus::Incomplete, SemanticCoverage::Partial);
    }
    let status = if result.differences.is_empty() {
        ComparisonStatus::Equivalent
    } else {
        ComparisonStatus::Different
    };
    result.finish(status, SemanticCoverage::Complete)
}

fn prepare<T>(
    input: &SemanticComparisonInput<T>,
    side: ComparisonSide,
    result: &mut SemanticComparisonResult,
) -> Option<Prepared> {
    for field in input.unclassified {
        result.report(
            side,
            field.clone(),
            "comparison.unknown-field",
            "This field or discriminator has no supported comparison semantics.",
        );
    }
    if !input.unclassified.is_empty() {
        return None;
    }
    let evidence = if side == ComparisonSide::Before {
        &result.before
    } else {
        &result.after
    };
    let mut packs: Vec<_> = input
        .packs
        .iter()
        .filter(|p| {
            evidence
                .packs
                .iter()
                .any(|s| s.id == p.pin.id && s.version == p.pin.version)
        })
        .cloned()
        .collect();
    let definitions = key(&unordered(&mut packs, definitions::pack));
    let composed = compose_modeling_profile(&evidence.profile, &packs);
    let registry = match &composed {
        Ok(c) => &c.packs,
        Err(errors) => {
            for e in errors {
                result.report(
                    side,
                    ComparisonField {
                        section: ComparisonSection::Profile,
                        path: vec![e.path.as_str().into()],
                    },
                    format!("comparison.{}", e.code),
                    e.message.as_str(),
                );
            }
            return None;
        }
    };
    let mut model = input.snapshot.model.clone();
    data::order(&mut model.elements);
    data::order(&mut model.members);
    data::order(&mut model.relationships);
    let mut constraints = input.snapshot.constraints.clone();
    for b in &mut constraints {
        let def = registry
            .iter()
            .find(|p| p.pin == b.instance.definition.pack)
            .and_then(|p| {
                p.constraints
                    .iter()
                    .find(|d| d.id == b.instance.definition.id)
            });
        for r in &mut b.instance.roles {
            if def
                .and_then(|d| d.roles.iter().find(|d| d.id == r.role))
                .is_some_and(|d| !d.ordered)
            {
                data::order(&mut r.group.members);
            }
        }
        data::order(&mut b.instance.roles);
    }
    data::order(&mut constraints);
    let validation = crate::validation::validate_composed(
        &ModelValidationInput::<()> {
            model: &model,
            profile: &evidence.profile,
            registry,
            constraints: &constraints,
            extensions: &[],
            rules: &evidence.rules,
        },
        &composed,
        input.external_evidence,
    );
    for d in validation.diagnostics {
        let field = validation_field(d.location.path, &model, &constraints);
        result.report(side, field, d.code, d.message);
    }
    for e in &input.snapshot.extensions {
        let path = [
            &e.pack.id,
            &e.pack.version,
            &e.extension.id,
            &e.extension.version,
        ]
        .into_iter()
        .map(|s| s.as_str().into())
        .collect();
        result.report(
            side,
            ComparisonField { section: ComparisonSection::Extensions, path },
            "comparison.unsupported-extension",
            "Extension payload semantics are not supported, even when registered or identical. Payload was not inspected.",
        );
    }
    Some(Prepared {
        model,
        constraints,
        definitions,
        valid: validation.status == AssessmentStatus::Valid,
    })
}

fn validation_field(
    mut path: Vec<PathSegment>,
    model: &ModelDocument,
    constraints: &[ConstraintBinding],
) -> ComparisonField {
    use PathSegment::{Index, Key};
    let section = match path.first() {
        Some(Key(k)) if k == "constraints" => {
            path.remove(0);
            if let Some(Index(i)) = path.first()
                && let Some(b) = constraints.get(*i)
            {
                path.splice(..1, constraint_path(b).map(PathSegment::from));
            }
            ComparisonSection::Constraints
        }
        Some(Key(k)) if k == "profile" || k == "definitions" => ComparisonSection::Profile,
        _ => {
            if matches!(path.first(),Some(Key(k)) if k=="model") {
                path.remove(0);
            }
            if let [Key(collection), Index(i), ..] = path.as_slice() {
                let id = match collection.as_str() {
                    "elements" => model.elements.get(*i).map(|e| e.id.as_str()),
                    "members" => model.members.get(*i).map(|e| e.id.as_str()),
                    "relationships" => model.relationships.get(*i).map(|e| e.id.as_str()),
                    _ => None,
                };
                if let Some(id) = id {
                    path[1] = id.into();
                }
            }
            ComparisonSection::Model
        }
    };
    ComparisonField { section, path }
}
