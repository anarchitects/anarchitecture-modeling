use super::*;

pub(super) fn presentation(v: &Value) -> Read<Presentation> {
    let types = v["types"]
        .as_array()
        .ok_or_else(|| invalid("missing presentation types"))?
        .iter()
        .map(|t| {
            Ok(TypePresentation {
                target: read(&t["target"])?,
                label: read(&t["label"])?,
                meaning: read(&t["meaning"])?,
                label_property: t.get("labelProperty").map(read).transpose()?,
            })
        })
        .collect::<Read<_>>()?;
    Ok(Presentation {
        contract_version: u32::try_from(read::<u64>(&v["contractVersion"])?)
            .map_err(|_| invalid("invalid contract version"))?,
        profile: read(&v["profile"])?,
        types,
    })
}

pub(super) fn error(e: ProjectionError) -> Problem {
    use ProjectionError::*;
    Problem::Refused(match e {
        UnsupportedVersion(v) => json!({"code":"unsupported-version","version":v}),
        ProfileMismatch => json!({"code":"profile-mismatch"}),
        UnknownType(i) => json!({"code":"unknown-type","index":i}),
        DuplicateType(i) => json!({"code":"duplicate-type","index":i}),
        MissingText(i) => json!({"code":"missing-text","index":i}),
        UnsupportedLabelProperty(i) => json!({"code":"unsupported-label-property","index":i}),
        Definition(d) => return definitions(d),
        UnresolvedEntity(t) => json!({"code":"unresolved-entity","target":t.write()}),
        MissingConstraint(t) => json!({"code":"missing-constraint","target":t.write()}),
        MissingNotation(t) => json!({"code":"missing-notation","target":t.write()}),
    })
}

fn indicator(d: &Indicator<'_>) -> Value {
    use assessment::{occurrence_id, path};
    let location = match d.location {
        Location::Semantic(l) => l.write(),
        Location::View(l) => {
            json!({"modelId":l.model_id.write(),"viewId":l.view_id.write(),"viewIndex":l.view_index,"occurrenceId":l.occurrence_id.as_ref().map(occurrence_id),"path":path(&l.path)})
        }
        Location::Notation(l) => {
            json!({"modelId":l.model_id.write(),"viewId":l.view_id.write(),"occurrenceId":occurrence_id(&l.occurrence_id),"path":path(&l.path)})
        }
        Location::Document(l) => json!({"modelId":l.model_id.write(),"section":match l.section{
            DocumentSection::Constraints=>"constraints",DocumentSection::Views=>"views",
            DocumentSection::NotationBindings=>"notationBindings",DocumentSection::Command=>"command",
        },"path":path(&l.path)}),
        Location::Command { location, .. } => location.write(),
    };
    json!({"code":d.code,"message":d.message,"target":d.target.map(Wire::write),"location":location,
        "severity":match d.severity{Severity::Error=>"error",Severity::Warning=>"warning"}})
}

fn rule(input: &Value) -> Read<MultiplicityRule> {
    let count = input
        .as_object()
        .ok_or_else(|| invalid("expected multiplicity rule"))?
        .len();
    if input["version"] != 1 {
        return Err(invalid("unsupported multiplicity rule version"));
    }
    let relationship = read(&input["relationship"])?;
    let evidence = match input["kind"].as_str() {
        Some("declared") if count == 5 => MultiplicityEvidence::Declared {
            source_property: read(&input["sourceProperty"])?,
            target_property: read(&input["targetProperty"])?,
        },
        Some("reference") if count == 7 => MultiplicityEvidence::Reference {
            pairs: read(&input["pairs"])?,
            nullable_property: read(&input["nullableProperty"])?,
            keys: read(&input["keys"])?,
            unique_roles: read(&input["uniqueRoles"])?,
        },
        _ => return Err(invalid("invalid multiplicity rule")),
    };
    Ok(MultiplicityRule {
        relationship,
        evidence,
    })
}

fn bound<T>(value: Bound<T>, encode: impl FnOnce(T) -> Value) -> Value {
    match value {
        Bound::Declared(v) => json!({"provenance":"declared", "value":encode(v)}),
        Bound::Derived(v) => json!({"provenance":"derived", "value":encode(v)}),
        Bound::Unspecified => json!({"provenance":"unspecified"}),
    }
}

fn endpoint(bounds: EndpointBounds) -> Value {
    let max = bound(bounds.max, |v| match v {
        Maximum::One => json!(1),
        Maximum::Unbounded => json!("unbounded"),
    });
    json!({"min":bound(bounds.min,Value::from),"max":max})
}

pub(super) fn render(p: &Projection<'_>, context: &Value) -> Read<Value> {
    let rules = match context.get("multiplicityRules") {
        None => vec![],
        Some(v) => v
            .as_array()
            .ok_or_else(|| invalid("expected multiplicity rules"))?
            .iter()
            .map(rule)
            .collect::<Read<Vec<_>>>()?,
    };
    let multiplicities: Vec<_> = p
        .multiplicities(&rules)
        .map_err(invalid)?
        .into_iter()
        .map(|m| {
            json!({
                "relationship": m.relationship.write(),
                "source": endpoint(m.source),
                "target": endpoint(m.target),
            })
        })
        .collect();

    let palette: Vec<_> = p
        .palette
        .iter()
        .map(|e| {
            let action = match e.action {
                PaletteAction::CreateElement => "create-element",
                PaletteAction::AddMember => "add-member",
                PaletteAction::Connect => "connect",
                PaletteAction::ReadOnly => "read-only",
            };
            let constraints: Vec<_> = e
                .constraints
                .iter()
                .map(|(pin, d)| json!({"pin": pin.write(), "definition": d.write()}))
                .collect();
            json!({
                "target": e.target.write(), "label": e.label, "meaning": e.meaning,
                "labelProperty": e.label_property, "action": action, "shape": e.shape.write(),
                "fields": e.fields.write(), "constraints": constraints,
            })
        })
        .collect();
    let entities: Vec<_> = p
        .entities
        .iter()
        .map(|e| {
            let links = match e.links {
                Links::Element(c) => json!({"container": c.write()}),
                Links::Member(o) => json!({"owner": o.write()}),
                Links::Relationship { source, target } => {
                    json!({"source": source.write(), "target": target.write()})
                }
            };
            let ports: Vec<_> = e
                .ports()
                .map(|port| {
                    json!({
                        "relationship": port.relationship.write(),
                        "constraint": port.constraint.write(),
                        "role": port.role.write(),
                    })
                })
                .collect();
            json!({
                "target": e.target.write(), "type": e.ty.write(), "label": e.label, "links": links,
                "properties": e.properties.write(), "ports": ports,
                "groups": e.groups.iter().map(|g| g.write()).collect::<Vec<_>>(),
            })
        })
        .collect();
    let appearances: Vec<_> = p.appearances.iter().map(|a| json!({
        "binding": a.binding.write(), "notation": a.notation.notation.write(),
        "appearance": a.notation.appearance.write(), "accessibility": a.notation.accessibility.write(),
        "allowedOverrides": a.allowed_overrides.write(),
    })).collect();
    Ok(json!({
        "multiplicities": multiplicities,
        "contractVersion": p.contract_version, "profile": p.profile.write(),
        "modelId": p.model.write(), "revision": p.revision.write(),
        "capabilities": capabilities(p.capabilities), "palette": palette,
        "entities": entities, "appearances": appearances,
        "views": p.views.iter().map(Wire::write).collect::<Vec<_>>(),
        "indicators": p.indicators.iter().map(indicator).collect::<Vec<_>>(),
    }))
}
