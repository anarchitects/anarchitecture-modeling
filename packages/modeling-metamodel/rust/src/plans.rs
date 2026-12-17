//! Bounded, in-memory generation and application. The host supplies the exact rule
//! registry, authenticates claims and persists the resulting snapshot atomically.
use crate::*;
use anarchitects_modeling_core::*;

mod apply;
mod data;
mod proposal;
mod rules;
pub(crate) use apply::apply_for_session;
pub use apply::{apply_change_plan, apply_change_plan_input, plan_identity_conflict};
pub(crate) use data::target as change_target;
pub use data::{generated_member_identity, generated_member_identity_utf16};
pub use proposal::{DefaultProposalInput, propose_default_plan};

pub fn defaults_operator() -> ModelProfile {
    ModelProfile {
        id: "foundation:defaults".into(),
        version: "1".into(),
    }
}
#[derive(Clone, Debug, PartialEq)]
pub struct GenerationOrigin {
    pub pack: PackReference,
    pub rule: RuleReference,
}
#[derive(Clone, Debug, PartialEq)]
pub enum ChangeOrigin {
    Authored { actor: String },
    Generated(GenerationOrigin),
}
#[derive(Clone, Debug, PartialEq)]
pub struct ChangeSource {
    pub id: String,
    pub revision: String,
}
#[derive(Clone, Debug)]
pub struct MemberTemplate {
    pub key: String,
    pub member_type: TypeReference,
    pub name: String,
    pub properties: ModelProperties,
}
#[derive(Clone, Debug, PartialEq)]
pub struct DefaultRule {
    pub origin: GenerationOrigin,
    pub subject_type: TypeReference,
    pub depends_on: Vec<String>,
    pub conflicts: Vec<String>,
    pub property_defaults: bool,
    pub members: Vec<MemberTemplate>,
}
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum ChangeTarget {
    Member(MemberId),
    Property {
        subject: PropertySubject,
        property: String,
    },
}
#[derive(Clone, Debug)]
pub enum ChangeSnapshot {
    Absent,
    Member(ModelMember),
    Property(ModelValue),
}
#[derive(Clone, Debug, PartialEq)]
pub struct GeneratedBaseline {
    pub target: ChangeTarget,
    pub snapshot: ChangeSnapshot,
    pub origin: GenerationOrigin,
    pub source: ChangeSource,
}
#[derive(Clone, Debug, PartialEq)]
pub struct BaselineUpdate {
    pub expected: Option<GeneratedBaseline>,
    pub next: GeneratedBaseline,
}
#[derive(Clone, Debug)]
pub struct PlannedChange {
    pub change: ModelChange,
    pub origin: ChangeOrigin,
}
#[derive(Clone, Debug, PartialEq)]
pub struct ChangePlan {
    pub id: String,
    pub model_id: ModelId,
    pub expected_revision: ModelRevision,
    pub next_revision: ModelRevision,
    pub source: ChangeSource,
    pub rules: Vec<DefaultRule>,
    pub operations: Vec<PlannedChange>,
    pub baseline_updates: Vec<BaselineUpdate>,
}
#[derive(Clone, Debug, PartialEq)]
pub struct AppliedChangeRecord {
    pub plan: ChangePlan,
    pub inverse: Vec<InverseModelChange>,
    pub before_revision: ModelRevision,
    pub after_revision: ModelRevision,
}
#[derive(Clone, Debug, PartialEq)]
pub struct ChangeState {
    pub model: ModelDocument,
    pub applied: Vec<AppliedChangeRecord>,
    pub baselines: Vec<GeneratedBaseline>,
}
pub struct ChangeContext<'a, T = ()> {
    pub profile: &'a ProfileDefinition,
    pub registry: &'a [PackDefinition],
    pub constraints: &'a [ConstraintBinding],
    pub extensions: &'a [ExtensionEnvelope<T>],
    pub validation_rules: &'a [RuleRegistration],
    pub external_evidence: Option<&'a ExternalEvidence>,
    pub default_rules: &'a [DefaultRule],
}
#[derive(Clone, Debug, PartialEq)]
pub struct ChangeDiagnostic {
    pub code: String,
    pub severity: Severity,
    pub message: String,
    pub location: ModelLocation,
    pub plan_id: String,
    pub origin: Option<ChangeOrigin>,
}
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum GenerationDecision {
    Add,
    Update,
    Unchanged,
    Converged,
    PreserveAuthored,
    PreserveOverride,
    Conflict,
}
#[derive(Clone, Debug, PartialEq)]
pub struct GenerationComparison {
    pub target: ChangeTarget,
    pub baseline: Option<ChangeSnapshot>,
    pub current: ChangeSnapshot,
    pub proposed: ChangeSnapshot,
    pub decision: GenerationDecision,
}
#[derive(Clone, Debug, PartialEq)]
pub struct ProposalResult {
    pub plan: Result<ChangePlan, Vec<ChangeDiagnostic>>,
    pub comparisons: Vec<GenerationComparison>,
}
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum ApplyStatus {
    Applied,
    Replayed,
}
#[derive(Debug, PartialEq)]
pub struct AppliedPlan {
    pub status: ApplyStatus,
    pub state: ChangeState,
    pub record: AppliedChangeRecord,
}
#[derive(Debug, PartialEq)]
pub struct PlanRejection<'a, T> {
    pub diagnostics: Vec<ChangeDiagnostic>,
    pub validation: Option<Box<ModelValidationResult<'a, T>>>,
}

struct Diagnostics<'a> {
    model_id: &'a ModelId,
    plan_id: &'a str,
    subject: Option<&'a ElementReference>,
    items: Vec<ChangeDiagnostic>,
}
impl<'a> Diagnostics<'a> {
    fn new(model: &'a ModelDocument, plan_id: &'a str) -> Self {
        Self {
            model_id: &model.id,
            plan_id,
            subject: None,
            items: vec![],
        }
    }
    fn location(&self, path: Vec<PathSegment>) -> ModelLocation {
        ModelLocation {
            model_id: self.model_id.clone(),
            entity: self.subject.cloned().map(ModelEntityReference::Element),
            path,
        }
    }
    fn error(
        &mut self,
        code: &str,
        path: Vec<PathSegment>,
        message: &str,
        origin: Option<&ChangeOrigin>,
    ) {
        self.items.push(ChangeDiagnostic {
            code: code.into(),
            message: message.into(),
            severity: Severity::Error,
            location: self.location(path),
            plan_id: self.plan_id.into(),
            origin: origin.cloned(),
        });
    }
    fn structural(&mut self, errors: Vec<ModelDiagnostic>, origin: Option<&ChangeOrigin>) {
        self.items
            .extend(errors.into_iter().map(|d| ChangeDiagnostic {
                code: d.code.into(),
                message: d.message.into(),
                severity: d.severity,
                location: d.location,
                plan_id: self.plan_id.into(),
                origin: origin.cloned(),
            }));
    }
}
