use super::*;

// Evidence shape failures belong to the assessment, including for fields the
// typed adapter would otherwise drop. Check the version before decoding its body.
pub(in crate::metamodel) fn read_evidence(value: &Value) -> ExternalEvidence {
    let keys = ["version", "asOf", "policies", "observations"];
    if !value
        .as_object()
        .is_some_and(|o| o.len() == keys.len() && keys.iter().all(|k| o.contains_key(*k)))
    {
        return ExternalEvidence::Malformed;
    }
    if value["version"] != "1" {
        return ExternalEvidence::UnsupportedVersion;
    }
    match crate::metamodel::read_argument(value) {
        Ok(ctx) => ExternalEvidence::V1(ctx),
        Err(_) => ExternalEvidence::Malformed,
    }
}

impl Wire for EvidenceTime {
    fn read(value: &Value) -> Read<Self> {
        value
            .as_f64()
            .filter(|n| n.fract() == 0.0 && *n >= 0.0)
            .and_then(|n| EvidenceTime::new(n as u64))
            .ok_or_else(|| invalid("expected a nonnegative safe integer"))
    }
    fn write(&self) -> Value {
        json!(self.get())
    }
}

record!(ExternalReferenceTarget, { authority: "authority", id: "id" }, optional { kind: "kind", type_id: "type", revision: "revision" });
record!(ExternalAuthorityPolicy, { authority: "authority", issuer: "issuer", max_age: "maxAge" });
record!(ExternalReferenceObservation, { authority: "authority", id: "id", issuer: "issuer", observed_at: "observedAt" }, flatten outcome);

impl Wire for ObservationOutcome {
    fn read(v: &Value) -> Read<Self> {
        match v["outcome"].as_str() {
            Some("found") => Ok(Self::Found(field(v, "target")?)),
            Some("offline") => Ok(Self::Offline),
            Some("inaccessible") => Ok(Self::Inaccessible),
            Some("not-found") => Ok(Self::NotFound),
            _ => Err(invalid("unknown observation outcome")),
        }
    }
    fn write(&self) -> Value {
        match self {
            Self::Found(target) => json!({"outcome":"found","target":target.write()}),
            Self::Offline => json!({"outcome":"offline"}),
            Self::Inaccessible => json!({"outcome":"inaccessible"}),
            Self::NotFound => json!({"outcome":"not-found"}),
        }
    }
}
impl Wire for ExternalEvidenceContext {
    fn read(v: &Value) -> Read<Self> {
        Ok(Self {
            as_of: field(v, "asOf")?,
            policies: field(v, "policies")?,
            observations: field(v, "observations")?,
        })
    }
    fn write(&self) -> Value {
        json!({"version":"1","asOf":self.as_of.write(),"policies":self.policies.write(),"observations":self.observations.write()})
    }
}
