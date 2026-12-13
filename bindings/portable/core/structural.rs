// Rust references have typed, nonblank IDs. Preserve malformed host fields
// long enough for the native validator to report them at their actual location.
pub(crate) struct ModelInput {
    pub model: ModelDocument,
    invalid: Vec<(Vec<PathSegment>, ReferenceResolution)>,
}
impl ModelInput {
    pub fn read(mut value: Value) -> Read<Self> {
        let model_id = field::<String>(&value, "id")?;
        let mut invalid = Vec::new();
        for (collection, fields) in [
            ("elements", &["container"][..]),
            ("members", &["owner"][..]),
            ("relationships", &["source", "target"][..]),
        ] {
            let entities = value[collection]
                .as_array_mut()
                .ok_or_else(|| invalid_input(collection))?;
            for (position, entity) in entities.iter_mut().enumerate() {
                for &field in fields {
                    let r = &entity[field];
                    let kind = r["kind"].as_str().unwrap_or("");
                    let valid_id = r["id"].as_str().is_some_and(|s| ModelId::new(s).is_ok());
                    let issue = if !valid_id
                        || !matches!(kind, "element" | "member" | "relationship" | "model")
                    {
                        ReferenceResolution::Invalid
                    } else if kind != "element" && !(kind == "model" && field == "container") {
                        ReferenceResolution::WrongKind
                    } else if kind != "model"
                        && !r["modelId"]
                            .as_str()
                            .is_some_and(|s| ModelId::new(s).is_ok())
                    {
                        ReferenceResolution::ForeignEntity
                    } else {
                        continue;
                    };
                    // A distinct model always yields exactly one reference diagnostic,
                    // at this position in the ordinary ordered structural traversal.
                    entity[field] = json!({"kind":"element","id":"invalid","modelId":format!("{model_id}/invalid")});
                    invalid.push((
                        vec![
                            "model".into(),
                            collection.into(),
                            position.into(),
                            field.into(),
                        ],
                        issue,
                    ));
                }
            }
        }
        Ok(Self {
            model: ModelDocument::read(&value)?,
            invalid,
        })
    }
    pub fn restore_output(&self, diagnostics: &mut Value) {
        for d in diagnostics.as_array_mut().into_iter().flatten() {
            if let Some((_, issue)) = self
                .invalid
                .iter()
                .find(|(at, _)| at.write() == d["location"]["path"])
            {
                let (code, message) = issue.diagnostic().expect("invalid reference");
                d["code"] = json!(code);
                d["message"] = json!(message);
            }
        }
    }
}
fn invalid_input(collection: &str) -> Problem {
    invalid(format!("expected {collection} array"))
}
