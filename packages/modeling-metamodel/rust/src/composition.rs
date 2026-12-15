use crate::{checks::*, definitions::*};
use std::cmp::Ordering;
use std::collections::HashSet;

fn text(a: &str, b: &str) -> Ordering {
    a.encode_utf16().cmp(b.encode_utf16())
}
fn pins(a: &PackReference, b: &PackReference) -> Ordering {
    text(&a.id, &b.id)
        .then_with(|| text(&a.version, &b.version))
        .then_with(|| text(&a.contract_version, &b.contract_version))
}
impl Dimension {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Abstraction => "abstraction",
            Self::Method => "method",
            Self::ProcessingArchitecture => "processing-architecture",
            Self::Provenance => "provenance",
            Self::Target => "target",
        }
    }
}
fn canonical_properties(props: &mut [PropertyDefinition]) {
    props.sort_by(|a, b| text(&a.id, &b.id));
    for prop in props {
        let mut v = &mut prop.value;
        while let ValueDefinition::List { items, .. } = v {
            v = items;
        }
        if let ValueDefinition::Record { fields } = v {
            canonical_properties(fields);
        }
    }
}
fn canonical(pack: &mut PackDefinition) {
    pack.requires.sort_by(pins);
    pack.conflicts.sort_by(pins);
    pack.types.sort_by(|a, b| {
        a.shape
            .kind()
            .cmp(&b.shape.kind())
            .then_with(|| text(&a.id, &b.id))
    });
    for t in &mut pack.types {
        canonical_properties(&mut t.properties);
        t.constraints.sort_by(|a, b| text(&a.id, &b.id));
    }
    pack.constraints.sort_by(|a, b| text(&a.id, &b.id));
    if let Some(add) = &mut pack.additive_profile {
        add.targets.sort_by(|a, b| {
            pins(&a.pack, &b.pack)
                .then(a.kind.cmp(&b.kind))
                .then_with(|| text(&a.id, &b.id))
        });
        canonical_properties(&mut add.properties);
    }
}
pub(crate) fn bound_type(
    packs: &[PackDefinition],
    owner: &PackReference,
    base: &TypeDefinition,
) -> Option<TypeDefinition> {
    let mut bound = None;
    for pack in packs {
        if let Some(add) = &pack.additive_profile
            && add
                .targets
                .iter()
                .any(|t| t.pack == *owner && t.kind == base.shape.kind() && t.id == base.id)
        {
            let ty = bound.get_or_insert_with(|| base.clone());
            ty.properties.extend_from_slice(&add.properties);
            ty.constraints
                .extend(pack.constraints.iter().map(|c| ConstraintReference {
                    pack: pack.pin.clone(),
                    id: c.id.clone(),
                }));
        }
    }
    bound
}

/// Every selected module must be supplied at its exact pin. Bindings enrich only their declared targets.
pub fn compose_modeling_profile(
    profile: &ProfileDefinition,
    registry: &[PackDefinition],
) -> MetamodelResult<ComposedProfile> {
    compose_profile_input(profile, registry, &[])
}
/// Host object graphs may contain recursive inline schemas. The typed tree ends
/// at those positions and the inspector reports each one in traversal order.
pub fn compose_profile_input(
    profile: &ProfileDefinition,
    registry: &[PackDefinition],
    recursive: &[String],
) -> MetamodelResult<ComposedProfile> {
    let mut errors = Vec::new();
    let mut report =
        |code, path: String, msg: String| errors.push(Diagnostic::new(code, path, msg));
    if blank(&profile.identity.id) || !exact_version(&profile.identity.version) {
        report(
            "invalid-definition",
            "profile".into(),
            "A profile needs an ID and an exact version.".into(),
        );
    }
    if profile.selections.is_empty() {
        report(
            "invalid-definition",
            "profile.selections".into(),
            "Select at least one dimension.".into(),
        );
    }
    let mut profile = profile.clone();
    profile.selections.sort_by(|a, b| {
        a.dimension
            .cmp(&b.dimension)
            .then_with(|| pins(&a.pack, &b.pack))
    });
    let mut dimensions = HashSet::new();
    let mut packs: Vec<PackDefinition> = vec![];
    for s in &profile.selections {
        let path = format!("profile.selections.{}", s.dimension.as_str());
        let pin = &s.pack;
        if !dimensions.insert(s.dimension) {
            report(
                "incompatible-profile",
                path,
                "Each known dimension permits exactly one selection.".into(),
            );
            continue;
        }
        if blank(&pin.id) || !exact_version(&pin.version) {
            report(
                "invalid-definition",
                path,
                "Pack references must pin an exact ID and version.".into(),
            );
            continue;
        }
        if !supports(&pin.contract_version) {
            report(
                "incompatible-contract",
                path,
                format!("Unsupported metamodel contract {}.", pin.contract_version),
            );
            continue;
        }
        let matches: Vec<_> = registry
            .iter()
            .filter(|p| p.pin.id == pin.id && p.pin.version == pin.version)
            .collect();
        let [pack] = matches.as_slice() else {
            report(
                if matches.is_empty() {
                    "missing-pack"
                } else {
                    "duplicate-pack"
                },
                path,
                format!(
                    "Expected one registration for {}@{}; found {}.",
                    pin.id,
                    pin.version,
                    matches.len()
                ),
            );
            continue;
        };
        if pack.pin != *pin {
            report(
                "incompatible-contract",
                path,
                "The registered pack does not implement the pinned contract.".into(),
            );
            continue;
        }
        if !pack.dimensions.contains(&s.dimension) {
            report(
                "incompatible-profile",
                path,
                "The pack does not declare this dimension.".into(),
            );
            continue;
        }
        if let Some(existing) = packs.iter().find(|p| p.pin.id == pin.id) {
            if existing.pin != *pin {
                report(
                    "incompatible-profile",
                    path,
                    "One profile cannot select different versions of the same pack.".into(),
                );
            }
        } else {
            packs.push((**pack).clone());
        }
    }
    if !errors.is_empty() {
        return Err(errors);
    }
    for pack in &packs {
        let path = format!("packs.{}@{}", pack.pin.id, pack.pin.version);
        for r in &pack.requires {
            if !packs.iter().any(|p| p.pin == *r) {
                errors.push(Diagnostic::new(
                    "incompatible-profile",
                    format!("{path}.requires"),
                    format!(
                        "Explicitly select required pack {}@{} with contract {}.",
                        r.id, r.version, r.contract_version
                    ),
                ));
            }
        }
        for r in &pack.conflicts {
            if packs.iter().any(|p| p.pin == *r) {
                errors.push(Diagnostic::new(
                    "incompatible-profile",
                    format!("{path}.conflicts"),
                    format!("Conflicts with {}@{}.", r.id, r.version),
                ));
            }
        }
    }
    inspect_definitions(&packs, &mut errors, recursive);
    if packs.iter().any(|p| p.additive_profile.is_some()) {
        if errors.is_empty() {
            inspect_attachments(&packs, &mut errors);
        }
        if errors.is_empty() {
            packs.iter_mut().for_each(canonical);
        } else {
            errors.sort_by(|a, b| {
                text(&a.path, &b.path)
                    .then_with(|| text(a.code, b.code))
                    .then_with(|| text(&a.message, &b.message))
            });
        }
    }
    if errors.is_empty() {
        Ok(ComposedProfile { profile, packs })
    } else {
        Err(errors)
    }
}

pub fn resolve_type_definition(
    composition: &ComposedProfile,
    r: &TypeReference,
) -> MetamodelResult<TypeDefinition> {
    let owners: Vec<_> = composition
        .packs
        .iter()
        .filter(|p| p.pin == r.pack)
        .collect();
    let types: Vec<_> = owners
        .iter()
        .flat_map(|p| &p.types)
        .filter(|t| t.id == r.id && t.shape.kind() == r.kind)
        .collect();
    if let ([_], [ty]) = (owners.as_slice(), types.as_slice()) {
        return Ok(bound_type(&composition.packs, &r.pack, ty).unwrap_or_else(|| (*ty).clone()));
    }
    Err(vec![Diagnostic::new(
        if owners.len() > 1 || types.len() > 1 {
            "duplicate-definition"
        } else {
            "missing-definition"
        },
        format!("types.{}.{}", r.kind.as_str(), r.id),
        format!(
            "Expected one definition in {}@{} with contract {}.",
            r.pack.id, r.pack.version, r.pack.contract_version
        ),
    )])
}
