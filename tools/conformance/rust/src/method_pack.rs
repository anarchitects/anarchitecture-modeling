//! Native consumer of a reviewed, unpacked data archive. Trust decisions come
//! from the caller, never from the archive or an example document.
use crate::{
    fixture::read,
    metamodel::{read_argument, wire::Wire},
};
use modeling_metamodel::{
    AssessmentContext, DocumentCheckpoint, HostTheme, PackDefinition, RuleReference,
    RuleRegistration, SemanticCoverage, assess_session_checkpoint, compose_modeling_profile,
};
use serde_json::{Value, json};
use std::path::Path;

pub fn check(dir: &Path, coordinate: &str, policy: &str) -> Result<(), String> {
    let manifest: Value = read(dir, "manifest.json")?;
    let trust: Value = read(Path::new("."), policy)?;
    let (id, version) = coordinate
        .split_once('@')
        .ok_or("expected artifact-id@version")?;
    let source: Value = read(dir, "pack.json")?;
    let pack: PackDefinition = read_argument(&source).map_err(|e| e.to_string())?;
    if manifest["format"] != "modeling-method-pack"
        || manifest["formatVersion"] != 1
        || manifest["definition"] != "pack.json"
        || manifest["artifact"] != json!({"id":id,"version":version})
        || manifest["pack"] != pack.pin.write()
        || manifest["pack"] != trust["pack"]
        || manifest["requires"] != source["requires"]
        || manifest["conflicts"] != source["conflicts"]
    {
        return Err("unsupported manifest or mismatched artifact, pack pin or dependencies".into());
    }
    let approved: Vec<RuleReference> = read_argument(&trust["rules"]).map_err(|e| e.to_string())?;
    let rules: Vec<_> = approved
        .into_iter()
        .map(|rule| RuleRegistration {
            pack: pack.pin.clone(),
            rule,
        })
        .collect();
    let context = AssessmentContext {
        packs: &[pack],
        validation_rules: &rules,
        notations: &[],
        theme: &HostTheme {
            id: "plain".into(),
            tokens: Default::default(),
        },
    };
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
        let composed = compose_modeling_profile(&cp.snapshot.profile, context.packs)
            .map_err(|e| format!("{path}: {e:?}"))?;
        if composed.packs != context.packs {
            return Err(format!("{path}: example must select the supplied pack"));
        }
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
