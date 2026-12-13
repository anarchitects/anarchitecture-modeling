use super::*;
use modeling_core::{ModelDocument, PathSegment};

fn array(v: &Value) -> Read<&[Value]> {
    v.as_array()
        .map(Vec::as_slice)
        .ok_or_else(|| Problem::Invalid("expected an array".into()))
}

// The typed API cannot carry undeclared object fields. Retain their locations
// during conversion, without descending into their values. Match anonymous
// unordered entries in canonical order so permutations produce the same report.
fn unknown(raw: &Value, known: &Value, ordered: bool) -> Read<Vec<Vec<PathSegment>>> {
    let mut paths = Vec::new();
    if let (Value::Object(o), Value::Object(projected)) = (raw, known) {
        let mut keys: Vec<_> = o.keys().collect();
        keys.sort_by(|a, b| a.encode_utf16().cmp(b.encode_utf16()));
        for k in keys {
            if let Some(child) = projected.get(k) {
                // In the contract's input shapes, only value lists and bound
                // member groups retain positions while locating unknown fields.
                let ordered_items = (k == "items" && known["kind"] == "list")
                    || (k == "members" && projected.len() == 1);
                for mut p in unknown(&o[k], child, ordered_items)? {
                    p.insert(0, k.as_str().into());
                    paths.push(p);
                }
            } else {
                paths.push(vec![k.as_str().into()]);
            }
        }
    } else if let (Value::Array(a), Value::Array(b)) = (raw, known) {
        if a.len() != b.len() {
            return Err(Problem::Invalid(
                "comparison array length changed during conversion".into(),
            ));
        }
        let mut entries = Vec::with_capacity(a.len());
        for (r, v) in a.iter().zip(b) {
            let id = v
                .get("id")
                .or_else(|| v.get("role"))
                .and_then(Value::as_str);
            entries.push((id, unknown(r, v, false)?));
        }
        if !ordered {
            // The reference sorts by the serialized issues before the value.
            // Equal issue lists yield identical anonymous paths in either order.
            entries.sort_by_cached_key(|(_, issues)| {
                let paths: Vec<_> = issues.iter().map(|p| p.write()).collect();
                Value::Array(paths)
                    .to_string()
                    .encode_utf16()
                    .collect::<Vec<_>>()
            });
        }
        for (i, (id, issues)) in entries.into_iter().enumerate() {
            let at = id.map(PathSegment::from).unwrap_or(i.into());
            for mut p in issues {
                p.insert(0, at.clone());
                paths.push(p);
            }
        }
    } else if !crate::fixture::same(raw, known) {
        return Err(Problem::Invalid(
            "comparison field cannot be represented losslessly".into(),
        ));
    }
    Ok(paths)
}

fn read_fields<T: Wire>(
    v: &Value,
    section: ComparisonSection,
    base: &[PathSegment],
    fields: &mut Vec<ComparisonField>,
) -> Read<T> {
    let typed = T::read(v)?;
    let projected = typed.write();
    if !crate::fixture::same(v, &projected) {
        let paths = unknown(v, &projected, false)?;
        for p in paths {
            let mut path = base.to_vec();
            path.extend(p);
            fields.push(ComparisonField { section, path });
        }
    }
    Ok(typed)
}

struct Input {
    snapshot: DocumentSnapshot<()>,
    packs: Vec<PackDefinition>,
    rules: Vec<RuleRegistration>,
    evidence: Option<ExternalEvidence>,
    fields: Vec<ComparisonField>,
}
impl Input {
    fn read(v: &Value) -> Read<Self> {
        use ComparisonSection::{Constraints, Model, Profile};
        let s = &v["snapshot"];
        let mut fields = vec![];
        for k in s
            .as_object()
            .ok_or_else(|| Problem::Invalid("expected a snapshot".into()))?
            .keys()
        {
            if !matches!(
                k.as_str(),
                "model"
                    | "profile"
                    | "constraints"
                    | "extensions"
                    | "views"
                    | "notationBindings"
                    | "applied"
                    | "baselines"
            ) {
                fields.push(ComparisonField {
                    section: Model,
                    path: vec![k.as_str().into()],
                });
            }
        }
        let model: ModelDocument = read_fields(&s["model"], Model, &[], &mut fields)?;
        let profile: ProfileDefinition = read_fields(&s["profile"], Profile, &[], &mut fields)?;
        let constraints = read_fields(&s["constraints"], Constraints, &[], &mut fields)?;
        let rules = read_fields(&v["rules"], Profile, &["rules".into()], &mut fields)?;
        let mut packs = vec![];
        for p in array(&v["packs"])? {
            if let Some(selection) = profile
                .selections
                .iter()
                .find(|sel| p["id"] == sel.pack.id && p["version"] == sel.pack.version)
            {
                let base = [
                    "packs".into(),
                    selection.pack.id.as_str().into(),
                    selection.pack.version.as_str().into(),
                ];
                packs.push(read_fields(p, Profile, &base, &mut fields)?);
            }
        }
        let mut extensions = vec![];
        for e in array(&s["extensions"])? {
            extensions.push(ExtensionEnvelope {
                pack: PackReference::read(&e["pack"])?,
                extension: modeling_core::ModelProfile::read(&e["extension"])?,
                payload: (),
            });
        }
        Ok(Self {
            snapshot: DocumentSnapshot {
                model,
                profile,
                constraints,
                extensions,
                views: vec![],
                notation_bindings: vec![],
            },
            packs,
            rules,
            evidence: v.get("externalEvidence").map(wire::read_evidence),
            fields,
        })
    }
    fn input(&self) -> SemanticComparisonInput<'_, ()> {
        SemanticComparisonInput {
            snapshot: &self.snapshot,
            packs: &self.packs,
            rules: &self.rules,
            external_evidence: self.evidence.as_ref(),
            unclassified: &self.fields,
        }
    }
}
fn evidence(e: ComparisonEvidence) -> Value {
    json!({
        "modelId": e.model_id.as_str(), "revision": e.revision.as_str(), "formatVersion": e.format_version,
        "profile": e.profile.write(), "packs": e.packs.write(), "rules": e.rules.write()
    })
}
fn location(l: ComparisonLocation) -> Value {
    json!({"modelId":l.model_id.as_str(),"section":l.section.as_str(),"path":l.path.write()})
}
pub fn compare(args: &[Value]) -> Read<Outcome> {
    let [request] = args else {
        return Err(Problem::Invalid(
            "expected a single comparison request".into(),
        ));
    };
    let before = Input::read(&request["before"])?;
    let after = Input::read(&request["after"])?;
    let r = compare_document_snapshots(
        &String::read(&request["contractVersion"])?,
        &String::read(&request["scope"])?,
        &before.input(),
        &after.input(),
    );
    let differences: Vec<_> = r
        .differences
        .into_iter()
        .map(|d| {
            let kind = match d.kind {
                DifferenceKind::Added => "added",
                DifferenceKind::Changed => "changed",
                DifferenceKind::Removed => "removed",
            };
            let mut v = json!({"kind":kind,"location":location(d.location)});
            if let Some(b) = d.before {
                v["before"] = b.write();
            }
            if let Some(a) = d.after {
                v["after"] = a.write();
            }
            v
        })
        .collect();
    let diagnostics: Vec<_> = r.diagnostics.into_iter().map(|d| {
        json!({"code": d.code, "side": d.side.as_str(), "message": d.message, "location": location(d.location)})
    }).collect();
    let status = match r.status {
        ComparisonStatus::Equivalent => "equivalent",
        ComparisonStatus::Different => "different",
        ComparisonStatus::Incomplete => "incomplete",
        ComparisonStatus::Incompatible => "incompatible",
    };
    let coverage = match r.coverage.status {
        SemanticCoverage::Complete => "complete",
        SemanticCoverage::Partial => "partial",
        SemanticCoverage::NotRun => "not-run",
    };
    Ok(Outcome::Returned(json!({
        "contractVersion": r.contract_version, "scope": r.scope, "status": status,
        "before": evidence(r.before), "after": evidence(r.after),
        "coverage": {"status": coverage, "excluded": r.coverage.excluded},
        "differences": differences, "diagnostics": diagnostics
    })))
}
