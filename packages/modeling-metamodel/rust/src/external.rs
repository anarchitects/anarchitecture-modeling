//! Verification uses only the evidence and evaluation time supplied by the caller.
use crate::checks::{qualified, trim_char};
use crate::{PropertyDefinition, ScalarType, ValueDefinition};
use anarchitects_modeling_core::{ModelValue, Scalar};

const ENCODING: &str = "foundation:external-reference/1";
const FIELDS: [(&str, bool); 7] = [
    ("ref:encoding", true),
    ("ref:authority", true),
    ("ref:id", true),
    ("ref:kind", false),
    ("ref:type", false),
    ("ref:revision", false),
    ("ref:source", false),
];

fn envelope_field(key: &str, required: bool) -> PropertyDefinition {
    PropertyDefinition {
        id: key.into(),
        required,
        value: ValueDefinition::Scalar {
            value_type: ScalarType::String,
            permitted_values: (key == "ref:encoding")
                .then(|| vec![Scalar::String(ENCODING.into())]),
        },
        external_reference: None,
        default_value: None,
    }
}

/// Declare the complete version-1 envelope as a contract-1.2 record property.
pub fn external_reference_property(id: impl Into<String>, required: bool) -> PropertyDefinition {
    let fields = FIELDS
        .into_iter()
        .map(|(key, required)| envelope_field(key, required))
        .collect();
    PropertyDefinition {
        id: id.into(),
        required,
        value: ValueDefinition::Record { fields },
        external_reference: Some("1".into()),
        default_value: None,
    }
}

pub(crate) fn valid_external(p: &PropertyDefinition) -> bool {
    let ValueDefinition::Record { fields } = &p.value else {
        return false;
    };
    p.external_reference.as_deref() == Some("1")
        && p.default_value.is_none()
        && fields.len() == FIELDS.len()
        && FIELDS
            .into_iter()
            .all(|(key, required)| fields.contains(&envelope_field(key, required)))
}

/// Nonnegative safe integer for evaluation times, observation times, and maximum ages.
/// All three use the same host-supplied unit.
#[derive(Clone, Copy, Debug, Eq, PartialEq, Ord, PartialOrd)]
pub struct EvidenceTime(u64);
impl EvidenceTime {
    pub fn new(value: u64) -> Option<Self> {
        (value < 1 << 53).then_some(Self(value))
    }
    pub fn get(self) -> u64 {
        self.0
    }
}

#[derive(Clone, Debug, Eq, PartialEq)]
pub struct ExternalReferenceTarget {
    pub authority: String,
    pub id: String,
    pub kind: Option<String>,
    pub type_id: Option<String>,
    pub revision: Option<String>,
}
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct ExternalAuthorityPolicy {
    pub authority: String,
    pub issuer: String,
    pub max_age: EvidenceTime,
}
#[derive(Clone, Debug, Eq, PartialEq)]
pub enum ObservationOutcome {
    Found(ExternalReferenceTarget),
    Offline,
    Inaccessible,
    NotFound,
}
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct ExternalReferenceObservation {
    pub authority: String,
    pub id: String,
    pub issuer: String,
    pub observed_at: EvidenceTime,
    pub outcome: ObservationOutcome,
}
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct ExternalEvidenceContext {
    pub as_of: EvidenceTime,
    pub policies: Vec<ExternalAuthorityPolicy>,
    pub observations: Vec<ExternalReferenceObservation>,
}
/// An explicitly supplied context. Adapters preserve undecodable or unknown versions
/// so validation can report their domain outcome on each marked property.
#[derive(Clone, Debug, Eq, PartialEq)]
pub enum ExternalEvidence {
    V1(ExternalEvidenceContext),
    Malformed,
    UnsupportedVersion,
}

#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub enum UnavailableReason {
    MalformedContext,
    UnsupportedVersion,
    MissingPolicy,
    AmbiguousPolicy,
    MissingObservation,
    UntrustedIssuer,
    AmbiguousObservation,
    Future,
    Stale,
    Offline,
    Inaccessible,
    NotFound,
    IncompleteTarget,
}
impl UnavailableReason {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::MalformedContext => "malformed-context",
            Self::UnsupportedVersion => "unsupported-version",
            Self::MissingPolicy => "missing-policy",
            Self::AmbiguousPolicy => "ambiguous-policy",
            Self::MissingObservation => "missing-observation",
            Self::UntrustedIssuer => "untrusted-issuer",
            Self::AmbiguousObservation => "ambiguous-observation",
            Self::Future => "future",
            Self::Stale => "stale",
            Self::Offline => "offline",
            Self::Inaccessible => "inaccessible",
            Self::NotFound => "not-found",
            Self::IncompleteTarget => "incomplete-target",
        }
    }
}

#[derive(Clone, Debug, Eq, PartialEq)]
pub enum ExternalReferenceOutcome {
    MissingContext,
    Malformed {
        field: Option<String>,
    },
    Unavailable(UnavailableReason),
    Mismatched {
        field: &'static str,
    },
    Verified {
        observation: Box<ExternalReferenceObservation>,
    },
}

fn clean(s: &str) -> bool {
    !s.is_empty()
        && !s.chars().any(char::is_control)
        && !s.starts_with(trim_char)
        && !s.ends_with(trim_char)
}
fn read_target(value: &ModelValue) -> Result<ExternalReferenceTarget, Option<String>> {
    let ModelValue::Record(fields) = value else {
        return Err(None);
    };
    let string = |key| match fields.get(key) {
        Some(ModelValue::Scalar(Scalar::String(s))) => Some(s.as_str()),
        _ => None,
    };
    for (key, required) in FIELDS {
        if !required && fields.get(key).is_none() {
            continue;
        }
        if !string(key).is_some_and(|s| match key {
            "ref:encoding" => s == ENCODING,
            "ref:id" | "ref:revision" => clean(s),
            _ => qualified(s),
        }) {
            return Err(Some(key.into()));
        }
    }
    if let Some(extra) = fields
        .iter()
        .map(|(key, _)| key)
        .filter(|key| !FIELDS.iter().any(|(known, _)| known == key))
        .min_by(|a, b| a.encode_utf16().cmp(b.encode_utf16()))
    {
        return Err(Some(extra.into()));
    }
    Ok(ExternalReferenceTarget {
        authority: string("ref:authority").unwrap().into(),
        id: string("ref:id").unwrap().into(),
        kind: string("ref:kind").map(str::to_owned),
        type_id: string("ref:type").map(str::to_owned),
        revision: string("ref:revision").map(str::to_owned),
    })
}
impl ExternalReferenceTarget {
    fn valid(&self) -> bool {
        qualified(&self.authority)
            && clean(&self.id)
            && self.kind.as_deref().is_none_or(qualified)
            && self.type_id.as_deref().is_none_or(qualified)
            && self.revision.as_deref().is_none_or(clean)
    }
}
impl ExternalReferenceObservation {
    fn valid(&self) -> bool {
        qualified(&self.authority)
            && clean(&self.id)
            && clean(&self.issuer)
            && match &self.outcome {
                ObservationOutcome::Found(target) => target.valid(),
                _ => true,
            }
    }
}

pub(crate) enum EvidenceLookup<'a> {
    Missing,
    Unavailable(UnavailableReason),
    Ready(&'a ExternalEvidenceContext),
}
impl<'a> EvidenceLookup<'a> {
    pub(crate) fn new(evidence: Option<&'a ExternalEvidence>) -> Self {
        match evidence {
            None => Self::Missing,
            Some(ExternalEvidence::UnsupportedVersion) => {
                Self::Unavailable(UnavailableReason::UnsupportedVersion)
            }
            Some(ExternalEvidence::V1(ctx))
                if ctx
                    .policies
                    .iter()
                    .all(|p| qualified(&p.authority) && clean(&p.issuer))
                    && ctx
                        .observations
                        .iter()
                        .all(ExternalReferenceObservation::valid) =>
            {
                Self::Ready(ctx)
            }
            _ => Self::Unavailable(UnavailableReason::MalformedContext),
        }
    }
    pub(crate) fn verify(&self, value: &ModelValue) -> ExternalReferenceOutcome {
        let target = match read_target(value) {
            Ok(target) => target,
            Err(field) => return ExternalReferenceOutcome::Malformed { field },
        };
        match self {
            Self::Missing => ExternalReferenceOutcome::MissingContext,
            Self::Unavailable(reason) => ExternalReferenceOutcome::Unavailable(*reason),
            Self::Ready(ctx) => ctx.verify(&target),
        }
    }
}

impl ExternalEvidenceContext {
    fn verify(&self, target: &ExternalReferenceTarget) -> ExternalReferenceOutcome {
        use ExternalReferenceOutcome::Unavailable;
        use UnavailableReason::*;
        let mut policies = self
            .policies
            .iter()
            .filter(|p| p.authority == target.authority);
        let Some(policy) = policies.next() else {
            return Unavailable(MissingPolicy);
        };
        if policies.next().is_some() {
            return Unavailable(AmbiguousPolicy);
        }
        let mut candidates = self
            .observations
            .iter()
            .filter(|o| o.authority == target.authority && o.id == target.id)
            .peekable();
        if candidates.peek().is_none() {
            return Unavailable(MissingObservation);
        }
        let mut trusted = candidates.filter(|o| o.issuer == policy.issuer);
        let Some(observation) = trusted.next() else {
            return Unavailable(UntrustedIssuer);
        };
        if trusted.next().is_some() {
            return Unavailable(AmbiguousObservation);
        }
        let Some(age) = self.as_of.0.checked_sub(observation.observed_at.0) else {
            return Unavailable(Future);
        };
        if age > policy.max_age.0 {
            return Unavailable(Stale);
        }
        let found = match &observation.outcome {
            ObservationOutcome::Found(found) => found,
            ObservationOutcome::Offline => return Unavailable(Offline),
            ObservationOutcome::Inaccessible => return Unavailable(Inaccessible),
            ObservationOutcome::NotFound => return Unavailable(NotFound),
        };
        let mut incomplete = false;
        for (field, expected, actual) in [
            ("authority", Some(&target.authority), Some(&found.authority)),
            ("id", Some(&target.id), Some(&found.id)),
            ("kind", target.kind.as_ref(), found.kind.as_ref()),
            ("type", target.type_id.as_ref(), found.type_id.as_ref()),
            (
                "revision",
                target.revision.as_ref(),
                found.revision.as_ref(),
            ),
        ] {
            if let Some(expected) = expected {
                match actual {
                    Some(actual) if expected != actual => {
                        return ExternalReferenceOutcome::Mismatched { field };
                    }
                    None => incomplete = true,
                    _ => {}
                }
            }
        }
        if incomplete {
            Unavailable(IncompleteTarget)
        } else {
            ExternalReferenceOutcome::Verified {
                observation: Box::new(observation.clone()),
            }
        }
    }
}
