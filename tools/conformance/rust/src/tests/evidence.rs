use super::*;

struct Fixture {
    checkpoint: Value,
    context: Value,
    evidence: Value,
}

impl Fixture {
    fn new() -> Self {
        let dir = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../../fixtures/conformance/v1");
        let scope = Scope::from_inputs(fixture::read(&dir, "inputs.json").unwrap()).unwrap();
        let data = |name| {
            scope
                .resolve(&json!({"$ref": format!("/data/{name}")}))
                .unwrap()
        };
        Self {
            checkpoint: data("externalCheckpoint"),
            context: data("context"),
            evidence: data("evidence"),
        }
    }

    fn result(&self, evidence: &Value) -> Value {
        let mut ctx = self.context.clone();
        ctx["externalEvidence"] = evidence.clone();
        let operations::Outcome::Returned(report) =
            metamodel::assess(&[self.checkpoint.clone(), ctx]).unwrap()
        else {
            panic!("expected assessment")
        };
        report["semantics"]["externalReferences"][0].clone()
    }

    fn unavailable(&self, evidence: &Value, reason: &str) {
        let result = self.result(evidence);
        assert_eq!(result["status"], "unavailable", "{result}");
        assert_eq!(result["reason"], reason);
    }
}

#[test]
fn unavailable_reasons_preserve_shape_version_and_trust_precedence() {
    let f = Fixture::new();
    let policy = &f.evidence["policies"][0];
    let obs = &f.evidence["observations"][0];
    f.unavailable(&Value::Null, "malformed-context");
    let mut unknown = f.evidence.clone();
    unknown["version"] = json!(2);
    unknown["policies"] = Value::Null;
    f.unavailable(&unknown, "unsupported-version");
    unknown["extra"] = json!(true);
    f.unavailable(&unknown, "malformed-context");

    for (pointer, value, reason) in [
        ("/policies", json!([]), "missing-policy"),
        ("/policies", json!([policy, policy]), "ambiguous-policy"),
        ("/observations", json!([]), "missing-observation"),
        ("/observations", json!([obs, obs]), "ambiguous-observation"),
        ("/observations/0/issuer", json!("other"), "untrusted-issuer"),
        ("/observations/0/id", json!("other"), "missing-observation"),
        ("/observations/0/target", Value::Null, "malformed-context"),
        ("/policies/0/maxAge", json!(-1), "malformed-context"),
        (
            "/observations/0/observedAt",
            json!(1.5),
            "malformed-context",
        ),
        (
            "/observations/0/outcome",
            json!("offline"),
            "malformed-context",
        ), // target present
        (
            "/observations",
            json!([obs, {"authority":"other:valid"}]),
            "malformed-context",
        ),
    ] {
        let mut evidence = f.evidence.clone();
        *evidence.pointer_mut(pointer).unwrap() = value;
        f.unavailable(&evidence, reason);
    }
    for outcome in ["offline", "inaccessible", "not-found"] {
        let mut e = f.evidence.clone();
        let o = &mut e["observations"][0];
        o.as_object_mut().unwrap().remove("target");
        o["outcome"] = json!(outcome);
        f.unavailable(&e, outcome);
        e["asOf"] = json!(101);
        f.unavailable(&e, "stale");
    }
}

#[test]
fn found_observations_compare_declared_fields_in_order_and_retain_the_trusted_record() {
    let mut f = Fixture::new();
    let fields = f
        .checkpoint
        .pointer_mut("/snapshot/model/elements/0/properties/sample:asset/fields")
        .unwrap();
    fields["ref:kind"] = json!({"kind":"scalar","value":"sample:asset"});
    fields["ref:type"] = json!({"kind":"scalar","value":"sample:table"});
    fields["ref:source"] = json!({"kind":"scalar","value":"sample:import"});
    let mut evidence = f.evidence.clone();
    let mut obs = evidence["observations"][0].clone();
    obs["target"]["kind"] = json!("sample:asset");
    obs["target"]["type"] = json!("sample:table");
    let mut untrusted = obs.clone();
    untrusted["issuer"] = json!("another issuer");
    for observations in [json!([untrusted, obs]), json!([obs, untrusted])] {
        evidence["observations"] = observations;
        let result = f.result(&evidence);
        assert_eq!(result["status"], "verified");
        assert_eq!(result["observation"], obs);
        assert_eq!(f.result(&evidence), result);
    }
    evidence["observations"] = json!([obs]);
    for key in ["authority", "id", "kind", "type", "revision"] {
        let mut mismatch = evidence.clone();
        mismatch["observations"][0]["target"][key] = json!("sample:other");
        let result = f.result(&mismatch);
        assert_eq!(result["status"], "mismatched");
        assert_eq!(result["field"], key);
    }
    evidence["observations"][0]["target"]
        .as_object_mut()
        .unwrap()
        .remove("kind");
    f.unavailable(&evidence, "incomplete-target");
    evidence["observations"][0]["target"]["revision"] = json!("v2");
    assert_eq!(f.result(&evidence)["field"], "revision");
    let mut malformed = f.evidence.clone();
    malformed["observations"][0]["target"]["extra"] = json!(1);
    f.unavailable(&malformed, "malformed-context");
    let id = f
        .checkpoint
        .pointer_mut("/snapshot/model/elements/0/properties/sample:asset/fields/ref:id/value")
        .unwrap();
    *id = json!(" padded ");
    let result = f.result(&malformed);
    assert_eq!(result["status"], "malformed");
    assert_eq!(result["field"], "ref:id");
}

#[test]
fn semantic_comparison_uses_each_sides_evidence_before_claiming_equivalence() {
    let f = Fixture::new();
    let input = json!({
        "snapshot": f.checkpoint["snapshot"],
        "packs": f.context["packs"],
        "rules": f.context["validationRules"],
        "externalEvidence": f.evidence
    });
    let compare = |after: &Value| {
        let request =
            json!({"contractVersion":"1","scope":"semantic-model","before":input,"after":after});
        let operations::Outcome::Returned(report) =
            operations::invoke("compareDocumentSnapshots", &[request]).unwrap()
        else {
            panic!("expected comparison")
        };
        report
    };
    assert_eq!(compare(&input)["status"], "equivalent");
    let mut missing = input.clone();
    missing.as_object_mut().unwrap().remove("externalEvidence");
    let report = compare(&missing);
    assert_eq!(report["status"], "incomplete");
    assert_eq!(report["coverage"]["status"], "not-run");
    assert!(
        report["diagnostics"]
            .as_array()
            .unwrap()
            .iter()
            .all(|d| d["side"] == "after")
    );
    assert!(report["diagnostics"].as_array().unwrap().iter().any(|d| {
        d["location"]["path"]
            .as_array()
            .unwrap()
            .contains(&json!("sample:asset"))
    }));
}
