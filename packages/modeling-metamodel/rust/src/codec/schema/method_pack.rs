//! Strict read-only projection of portable Method Pack v1 data.
use super::*;

/// One caller-selected artifact. Supply trusted expectations independently
/// from the unmodified UTF-8 bytes of manifest.json and pack.json.
#[derive(Clone, Copy)]
pub struct MethodPackSource<'a> {
    pub artifact_id: &'a str,
    pub artifact_version: &'a str,
    pub pin: &'a PackReference,
    pub manifest: &'a [u8],
    pub definition: &'a [u8],
}

/// Load exactly the artifacts selected by a profile and compose their definitions.
///
/// Each JSON file is bounded by the default document JSON parser limits.
/// The host verifies provenance, extracts the files, and supplies exact pins.
/// A successful load does not register rules or establish model validity.
/// Pass the returned packs and separately approved rules to model validation.
/// Unknown operators fail admission even when no example uses the constraint.
pub fn load_method_packs(
    profile: &ProfileDefinition,
    sources: &[MethodPackSource<'_>],
) -> MetamodelResult<ComposedProfile> {
    if sources.len() > PROFILE_DIMENSIONS.len() {
        return Err(vec![Diagnostic::new(
            "incompatible-profile",
            "sources",
            "Supply at most one artifact per selected dimension.",
        )]);
    }
    let mut packs = Vec::new();
    for (index, source) in sources.iter().enumerate() {
        let path = format!("sources[{index}]");
        if !profile.selections.iter().any(|s| &s.pack == source.pin) {
            return Err(vec![Diagnostic::new(
                "incompatible-profile",
                path,
                "The profile must select the expected semantic pin.",
            )]);
        }
        let (requires, conflicts) = parse(source.manifest, &path, "manifest", |c| {
            read_manifest(c, source)
        })?;
        let pack = parse(source.definition, &path, "definition", definition)?;
        if pack.pin != *source.pin || pack.requires != requires || pack.conflicts != conflicts {
            return Err(vec![Diagnostic::new(
                "pack.mismatch",
                path,
                "Manifest and definition disagree on the pack pin or dependencies.",
            )]);
        }
        packs.push(pack);
    }
    let composition = compose_modeling_profile(profile, &packs)?;
    for pack in &composition.packs {
        for constraint in &pack.constraints {
            if !constraint.rule.supported_operator() {
                let op = &constraint.rule.operator;
                return Err(vec![Diagnostic::new(
                    "unsupported-operator",
                    format!(
                        "packs.{}@{}.constraints.{}.rule.operator",
                        pack.pin.id, pack.pin.version, constraint.id
                    ),
                    format!("Unsupported operator {}@{}.", op.id, op.version),
                )]);
            }
        }
    }
    Ok(composition)
}

fn parse<T>(
    bytes: &[u8],
    path: &str,
    file: &str,
    read: impl FnOnce(Cursor) -> Read<T>,
) -> MetamodelResult<T> {
    Parser::parse(bytes, DOCUMENT_CODEC_LIMITS)
        .and_then(|value| {
            read(Cursor {
                value: &value,
                path: vec![],
                model_id: None,
            })
        })
        .map_err(|error| {
            let mut location = format!("{path}.{file}");
            for part in error.path {
                match part {
                    PathSegment::Key(key) => {
                        location.push('.');
                        location.push_str(&key);
                    }
                    PathSegment::Index(index) => location.push_str(&format!("[{index}]")),
                }
            }
            vec![Diagnostic::new(error.code, location, error.message)]
        })
}

fn read_manifest(
    c: Cursor,
    source: &MethodPackSource,
) -> Read<(Vec<PackReference>, Vec<PackReference>)> {
    c.keys(&[
        "format",
        "formatVersion",
        "artifact",
        "pack",
        "definition",
        "requires",
        "conflicts",
        "examples",
        "license",
    ])?;
    if c.field("format")?.string()? != "modeling-method-pack" || c.get::<u32>("formatVersion")? != 1
    {
        return Err(unsupported(
            &c.path,
            "Expected Modeling Method Pack format 1.",
        ));
    }
    let artifact: ModelProfile = c.get("artifact")?;
    if artifact.id != source.artifact_id
        || artifact.version != source.artifact_version
        || &c.get::<PackReference>("pack")? != source.pin
    {
        return Err(corrupt(
            "pack.mismatch",
            &c.path,
            "Unexpected artifact coordinate or semantic pin.",
        ));
    }
    c.field("definition")?.literal("pack.json")?;
    c.field("license")?.text()?;
    let examples = c.field("examples")?;
    let mut names = std::collections::HashSet::new();
    for name in Vec::<String>::read(examples.clone())? {
        let valid = name
            .strip_prefix("examples/")
            .and_then(|s| s.strip_suffix(".json"))
            .is_some_and(|s| {
                s.split('-').all(|part| {
                    !part.is_empty()
                        && part
                            .bytes()
                            .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit())
                })
            });
        if !valid || !names.insert(name) {
            return Err(examples.error("Expected unique examples/<slug>.json paths."));
        }
    }
    if names.is_empty() {
        return Err(examples.error("Expected at least one example."));
    }
    Ok((c.get("requires")?, c.get("conflicts")?))
}

impl<'a> Cursor<'a> {
    fn array<T>(&self, key: &str, read: impl Fn(Cursor<'a>) -> Read<T>) -> Read<Vec<T>> {
        let field = self.field(key)?;
        let DocumentJson::Array(items) = field.value else {
            return Err(field.error("Expected an array."));
        };
        items
            .iter()
            .enumerate()
            .map(|(i, item)| read(field.child(i, item)))
            .collect()
    }
    fn optional<T>(&self, key: &str, read: impl FnOnce(Cursor<'a>) -> Read<T>) -> Read<Option<T>> {
        self.value
            .get(key)
            .map(|v| read(self.child(key, v)))
            .transpose()
    }
}

fn definition(c: Cursor) -> Read<PackDefinition> {
    c.keys(&[
        "id",
        "version",
        "contractVersion",
        "displayName",
        "implementation",
        "dimensions",
        "requires",
        "conflicts",
        "types",
        "constraints",
        "extensions",
        "additiveProfile",
    ])?;
    let implementation = c.field("implementation")?;
    Ok(PackDefinition {
        pin: PackReference {
            id: c.field("id")?.text()?,
            version: c.field("version")?.version()?,
            contract_version: c.field("contractVersion")?.version()?,
        },
        display_name: c.field("displayName")?.text()?,
        implementation: match implementation.string()? {
            "scaffold" => Implementation::Scaffold,
            "complete" => Implementation::Complete,
            _ => return Err(implementation.error("Unknown implementation status.")),
        },
        dimensions: c.get("dimensions")?,
        requires: c.get("requires")?,
        conflicts: c.get("conflicts")?,
        types: c.array("types", ty)?,
        constraints: c.array("constraints", constraint)?,
        extensions: c.get("extensions")?,
        additive_profile: c.optional("additiveProfile", |a| {
            a.keys(&["targets", "properties"])?;
            Ok(AdditiveProfile {
                targets: a.get("targets")?,
                properties: a.array("properties", property)?,
            })
        })?,
    })
}

fn ty(c: Cursor) -> Read<TypeDefinition> {
    let shape = match c.tag()? {
        "element" => {
            c.keys(&["kind", "id", "properties", "constraints"])?;
            TypeShape::Element
        }
        "member" => {
            c.keys(&["kind", "id", "properties", "constraints", "owners"])?;
            TypeShape::Member {
                owners: c.get("owners")?,
            }
        }
        "relationship" => {
            c.keys(&["kind", "id", "properties", "constraints", "endpointPairs"])?;
            TypeShape::Relationship {
                endpoint_pairs: c.array("endpointPairs", |pair| {
                    pair.keys(&["source", "target"])?;
                    let end = |key: &str| -> Read<EndpointRole> {
                        let role = pair.field(key)?;
                        role.keys(&["role", "types"])?;
                        Ok(EndpointRole {
                            role: role.get("role")?,
                            types: role.get("types")?,
                        })
                    };
                    Ok(EndpointPair {
                        source: end("source")?,
                        target: end("target")?,
                    })
                })?,
            }
        }
        _ => return Err(c.unknown()),
    };
    Ok(TypeDefinition {
        id: c.get("id")?,
        shape,
        properties: c.array("properties", property)?,
        constraints: c.get("constraints")?,
    })
}

fn property(c: Cursor) -> Read<PropertyDefinition> {
    c.keys(&[
        "id",
        "required",
        "value",
        "defaultValue",
        "externalReference",
    ])?;
    Ok(PropertyDefinition {
        id: c.get("id")?,
        required: c.get("required")?,
        value: value(c.field("value")?)?,
        default_value: c.opt("defaultValue")?,
        external_reference: c.optional("externalReference", |m| {
            m.keys(&["version"])?;
            m.get("version")
        })?,
    })
}

fn value(c: Cursor) -> Read<ValueDefinition> {
    Ok(match c.tag()? {
        "scalar" => {
            c.keys(&["kind", "valueType", "permittedValues"])?;
            let scalar = c.field("valueType")?;
            ValueDefinition::Scalar {
                value_type: match scalar.string()? {
                    "string" => ScalarType::String,
                    "number" => ScalarType::Number,
                    "boolean" => ScalarType::Boolean,
                    "null" => ScalarType::Null,
                    _ => return Err(scalar.error("Unknown scalar type.")),
                },
                permitted_values: c.opt("permittedValues")?,
            }
        }
        "list" => {
            c.keys(&["kind", "items", "cardinality"])?;
            ValueDefinition::List {
                items: Box::new(value(c.field("items")?)?),
                cardinality: cardinality(c.field("cardinality")?)?,
            }
        }
        "record" => {
            c.keys(&["kind", "fields"])?;
            ValueDefinition::Record {
                fields: c.array("fields", property)?,
            }
        }
        "reference" => {
            c.keys(&["kind", "target"])?;
            let target = c.field("target")?;
            ValueDefinition::Reference(if target.tag()? == "model" {
                target.keys(&["kind"])?;
                ReferenceTarget::Model
            } else {
                target.keys(&["kind", "types"])?;
                let kind = match target.tag()? {
                    "element" => TypeKind::Element,
                    "member" => TypeKind::Member,
                    "relationship" => TypeKind::Relationship,
                    _ => return Err(target.unknown()),
                };
                ReferenceTarget::Typed {
                    kind,
                    types: target.get("types")?,
                }
            })
        }
        _ => return Err(c.unknown()),
    })
}

fn cardinality(c: Cursor) -> Read<Cardinality> {
    c.keys(&["min", "max"])?;
    let bound = |field: Cursor| {
        let n = f64::read(field.clone())?;
        if n < 0. || n.fract() != 0. {
            return Err(field.error("Expected a nonnegative integer."));
        }
        Ok(n as u64)
    };
    let max = c.field("max")?;
    Ok(Cardinality {
        min: bound(c.field("min")?)?,
        max: if matches!(max.value, DocumentJson::Null) {
            None
        } else {
            Some(bound(max)?)
        },
    })
}

fn constraint(c: Cursor) -> Read<ConstraintDefinition> {
    c.keys(&["id", "mandatory", "rule", "roles", "memberReference"])?;
    Ok(ConstraintDefinition {
        member_reference: c.optional("memberReference", |r| {
            r.keys(&["property", "binding", "role"])?;
            Ok(MemberReferenceRole {
                property: r.get("property")?,
                binding: r.get("binding")?,
                role: r.get("role")?,
            })
        })?,
        id: c.get("id")?,
        mandatory: c.get("mandatory")?,
        rule: c.get("rule")?,
        roles: c.array("roles", |r| {
            r.keys(&["id", "memberTypes", "cardinality", "ordered", "distinct"])?;
            Ok(MemberRole {
                id: r.get("id")?,
                member_types: r.get("memberTypes")?,
                cardinality: cardinality(r.field("cardinality")?)?,
                ordered: r.get("ordered")?,
                distinct: r.get("distinct")?,
            })
        })?,
    })
}
