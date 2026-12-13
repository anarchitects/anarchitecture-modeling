use super::*;

pub(super) fn within(count: usize, bounds: Cardinality) -> bool {
    let count = count as u64;
    count >= bounds.min && bounds.max.is_none_or(|max| count <= max)
}

impl Validator<'_> {
    pub(super) fn properties(
        &mut self,
        values: &ModelProperties,
        definitions: &[PropertyDefinition],
        location: &ModelLocation,
        source: &ValidationProvenance,
        sources: &HashMap<&str, &PackReference>,
    ) {
        for p in definitions {
            let declared = sources
                .get(p.id.as_str())
                .map(|pack| ValidationProvenance::pack(pack));
            let provenance = declared.as_ref().unwrap_or(source);
            let at = at!(location, p.id.as_str());
            match values.get(&p.id) {
                None if p.required => self.error(
                    "validation.required-property",
                    at,
                    "Supply this required property; a default proposal does not satisfy presence.",
                    provenance,
                ),
                Some(v) if p.external_reference.is_some() => self.external(v, at, provenance),
                Some(v) => self.value(v, &p.value, &at, provenance),
                None => {}
            }
        }
        for (key, _) in values.iter() {
            if !definitions.iter().any(|d| d.id == key) {
                self.error(
                    "validation.unsupported-property",
                    at!(location,key),
                    "Declare this field in the pinned schema or explicitly remove it; it is not silently discarded.",
                    source,
                );
            }
        }
    }

    fn external(
        &mut self,
        value: &ModelValue,
        location: ModelLocation,
        source: &ValidationProvenance,
    ) {
        let outcome = self.evidence.verify(value);
        match &outcome {
            ExternalReferenceOutcome::Malformed { field } => self.error(
                "validation.external-reference-malformed",
                field
                    .as_deref()
                    .map_or_else(|| location.clone(), |key| at!(&location, "fields", key)),
                "Use the declared external reference envelope.",
                source,
            ),
            ExternalReferenceOutcome::Mismatched { field } => self.error(
                "validation.external-reference-mismatched",
                at!(&location, "fields", format!("ref:{field}").as_str()),
                "The supplied observation conflicts with the expected target.",
                source,
            ),
            ExternalReferenceOutcome::MissingContext | ExternalReferenceOutcome::Unavailable(_) => {
                let reason = match &outcome {
                    ExternalReferenceOutcome::Unavailable(reason) => reason.as_str(),
                    _ => "missing-context",
                };
                self.report(
                    "validation.external-reference-unavailable",
                    location.clone(),
                    &format!("External verification unavailable: {reason}."),
                    Some(source),
                    Severity::Warning,
                );
            }
            ExternalReferenceOutcome::Verified { .. } => {}
        }
        self.external_references.push(ExternalReferenceResult {
            outcome,
            location,
            pack: source.pack.clone(),
        });
    }

    fn value(
        &mut self,
        v: &ModelValue,
        def: &ValueDefinition,
        location: &ModelLocation,
        source: &ValidationProvenance,
    ) {
        match (v, def) {
            (
                ModelValue::Scalar(s),
                ValueDefinition::Scalar {
                    value_type,
                    permitted_values,
                },
            ) => {
                let typed = matches!(
                    (s, value_type),
                    (Scalar::Null, ScalarType::Null)
                        | (Scalar::Boolean(_), ScalarType::Boolean)
                        | (Scalar::Number(_), ScalarType::Number)
                        | (Scalar::String(_), ScalarType::String)
                );
                if !typed
                    || permitted_values
                        .as_ref()
                        .is_some_and(|permitted| !permitted.contains(s))
                {
                    self.error(
                        "validation.scalar-value",
                        location.clone(),
                        "Use a scalar of the declared type and permitted value set.",
                        source,
                    );
                }
            }
            (ModelValue::Reference(r), ValueDefinition::Reference(target)) => {
                let valid = match target {
                    ReferenceTarget::Model => matches!(r, ModelEntityReference::Model(_)),
                    ReferenceTarget::Typed { types, .. } => self.matches(r, types),
                };
                if !valid {
                    self.error(
                        "validation.reference-target",
                        location.clone(),
                        "Reference a target of the kind and exact type allowed by this property.",
                        source,
                    );
                }
            }
            (
                ModelValue::List(items),
                ValueDefinition::List {
                    items: definition,
                    cardinality,
                },
            ) => {
                if !within(items.len(), *cardinality) {
                    self.error(
                        "validation.cardinality",
                        location.clone(),
                        "Supply a list within the declared inclusive cardinality bounds.",
                        source,
                    );
                }
                for (i, item) in items.iter().enumerate() {
                    self.value(item, definition, &at!(location, "items", i), source);
                }
            }
            (ModelValue::Record(values), ValueDefinition::Record { fields }) => self.properties(
                values,
                fields,
                &at!(location, "fields"),
                source,
                &HashMap::new(),
            ),
            _ => self.error(
                "validation.value-type",
                location.clone(),
                "Use the value kind required by the pinned property definition.",
                source,
            ),
        }
    }

    pub(super) fn defaults(
        &mut self,
        definitions: &[PropertyDefinition],
        location: &ModelLocation,
        source: &ValidationProvenance,
        sources: &HashMap<&str, &PackReference>,
    ) {
        for p in definitions {
            let declared = sources
                .get(p.id.as_str())
                .map(|pack| ValidationProvenance::pack(pack));
            let source = declared.as_ref().unwrap_or(source);
            let path = at!(location, p.id.as_str());
            if let Some(default) = &p.default_value {
                let at = at!(&path, "defaultValue");
                let errors = validate_model_value(self.model, default, at.clone());
                if errors.is_empty() {
                    self.value(default, &p.value, &at, source);
                } else {
                    self.diagnostics.extend(
                        errors
                            .into_iter()
                            .map(|d| ValidationDiagnostic::structural(d, Some(source))),
                    );
                }
            }
            let mut def = &p.value;
            while let ValueDefinition::List { items, .. } = def {
                def = items;
            }
            if let ValueDefinition::Record { fields } = def {
                self.defaults(fields, &at!(&path, "fields"), source, &HashMap::new());
            }
        }
    }
}
