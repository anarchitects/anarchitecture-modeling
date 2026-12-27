//! Native consumer of a reviewed, unpacked data archive. Trust decisions come
//! from the caller, never from the archive or an example document.
use crate::{fixture::read, metamodel::read_argument};
use modeling_metamodel::{
    AssessmentContext, DocumentCheckpoint, HostTheme, MethodPackSource, PackReference,
    RuleReference, RuleRegistration, SemanticCoverage, assess_session_checkpoint,
    load_method_packs,
};
use serde_json::{Value, json};
use std::path::Path;

pub fn check(dir: &Path, coordinate: &str, policy: &str) -> Result<(), String> {
    let manifest_bytes = std::fs::read(dir.join("manifest.json")).map_err(|e| e.to_string())?;
    let definition = std::fs::read(dir.join("pack.json")).map_err(|e| e.to_string())?;
    let manifest: Value = serde_json::from_slice(&manifest_bytes).map_err(|e| e.to_string())?;
    let trust: Value = read(Path::new("."), policy)?;
    let (id, version) = coordinate
        .split_once('@')
        .ok_or("expected artifact-id@version")?;
    let pin: PackReference = read_argument(&trust["pack"]).map_err(|e| e.to_string())?;
    let source = MethodPackSource {
        artifact_id: id,
        artifact_version: version,
        pin: &pin,
        manifest: &manifest_bytes,
        definition: &definition,
    };
    let approved: Vec<RuleReference> = read_argument(&trust["rules"]).map_err(|e| e.to_string())?;
    let rules: Vec<_> = approved
        .into_iter()
        .map(|rule| RuleRegistration {
            pack: pin.clone(),
            rule,
        })
        .collect();
    let examples = manifest["examples"]
        .as_array()
        .filter(|v| !v.is_empty())
        .ok_or("missing examples")?;
    for example in examples {
        let path = example.as_str().ok_or("expected example path")?;
        let slug = path
            .strip_prefix("examples/")
            .and_then(|s| s.strip_suffix(".json"))
            .ok_or("bad example path")?;
        if slug.is_empty()
            || !slug
                .bytes()
                .all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || c == b'-')
        {
            return Err("bad example name".into());
        }
        let snapshot: Value = read(dir, path)?;
        let cp: DocumentCheckpoint<Value> =
            read_argument(&json!({"snapshot": snapshot, "commands": []}))
                .map_err(|e| format!("{path}: {e}"))?;
        let composed = load_method_packs(&cp.snapshot.profile, &[source])
            .map_err(|diagnostics| format!("{path}: {diagnostics:?}"))?;
        let context = AssessmentContext {
            packs: &composed.packs,
            validation_rules: &rules,
            notations: &[],
            theme: &HostTheme {
                id: "plain".into(),
                tokens: Default::default(),
            },
        };
        let result = assess_session_checkpoint(&cp, &context, None);
        if !result.allows_strict_candidate()
            || result.semantics.semantics != SemanticCoverage::Complete
        {
            return Err(format!(
                "{path}: {:?} {:?}",
                result.status, result.semantics.diagnostics
            ));
        }
        println!("{coordinate} {path}: valid complete");
    }
    Ok(())
}
