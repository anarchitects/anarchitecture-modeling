//! Opt-in authoring under an exact caller-selected policy. The host owns policy
//! authorization, revision checks at commit time, and durable state adoption.
use crate::*;
use anarchitects_modeling_core::*;
mod assessment;
mod commands;
pub(crate) use assessment::{AuthoringGate, canonical_policy, classify_checkpoint, import_index};
pub use assessment::{assess_authoring_checkpoint, resolve_authoring_binding};
pub use commands::{
    authoring_binding_conflict, prepare_authoring_command, prepare_authoring_import,
};

pub const AUTHORING_POLICY_CONTRACT_VERSION: &str = "1";
pub const AUTHORING_ENVELOPE_FORMAT: &str = "anarchitects-authoring-document";
pub const AUTHORING_ENVELOPE_VERSION: u32 = 1;

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct MissingPropertySelector {
    pub target_type: TypeReference,
    pub property: String,
}
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct AuthoringPolicy {
    pub id: String,
    pub version: String,
    pub contract_version: String,
    pub profile: ModelProfile,
    pub allow_missing: Vec<MissingPropertySelector>,
}
/// Historical equality evidence for the policy and selected definitions. The host supplies authorization.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct AuthoringBinding {
    pub policy: AuthoringPolicy,
    pub definition_key: String,
}
pub struct AuthoringContext<'a> {
    pub document: SessionContext<'a>,
    /// An absent policy permits recovery and exact historical replay.
    pub policy: Option<&'a AuthoringPolicy>,
}
#[derive(Clone, Debug, PartialEq)]
pub struct AuthoringCheckpoint<T> {
    pub document: DocumentCheckpoint<T>,
    pub binding: AuthoringBinding,
    pub import_command_id: String,
}
#[derive(Clone, Debug, PartialEq)]
pub struct AuthoringSession<T> {
    pub checkpoint: AuthoringCheckpoint<T>,
    pub history: DocumentHistory,
}
#[derive(Clone, Debug, PartialEq)]
pub struct AuthoringCommand {
    pub command: DocumentCommand,
    pub binding: AuthoringBinding,
}
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct AuthoringDeficiency {
    pub entity: ModelEntityReference,
    pub property: String,
    pub target_type: TypeReference,
    pub policy: PackReference,
}
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum AuthoringAdmission {
    Complete,
    Incomplete,
    Blocked,
}
#[derive(Debug, PartialEq)]
pub struct AuthoringAssessment {
    pub admission: AuthoringAdmission,
    pub assessment: EditAssessment,
    pub deficiencies: Vec<AuthoringDeficiency>,
    pub diagnostics: Vec<SessionDiagnostic>,
}
#[derive(Debug, PartialEq)]
pub enum PrepareAuthoringResult<T> {
    Prepared {
        command: AuthoringCommand,
        expected_revision: ModelRevision,
        candidate: Box<AuthoringSession<T>>,
        assessment: AuthoringAssessment,
    },
    Replayed {
        receipt: DocumentCommandReceipt,
        binding: AuthoringBinding,
    },
    Rejected {
        diagnostics: Vec<SessionDiagnostic>,
        assessment: Option<EditAssessment>,
    },
}
fn error<T>(cp: &DocumentCheckpoint<T>, code: &str, message: &str) -> SessionDiagnostic {
    SessionDiagnostic::error(
        &cp.snapshot.model.id,
        None,
        code,
        message,
        vec!["admission".into()],
    )
}
