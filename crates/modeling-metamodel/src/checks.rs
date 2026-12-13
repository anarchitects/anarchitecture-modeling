use crate::{composition::bound_type, definitions::*};
use modeling_core::Scalar;
use std::collections::HashSet;
use std::hash::Hash;

pub(crate) fn blank(s: &str) -> bool {
    s.chars().all(trim_char)
}
pub(crate) fn trim_char(c: char) -> bool {
    (c.is_whitespace() && c != '\u{85}') || c == '\u{feff}'
}
pub(crate) fn exact_version(s: &str) -> bool {
    fn suffix(s: &str) -> bool {
        !s.is_empty()
            && s.bytes()
                .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'.' | b'-'))
    }
    let (release, build) = s.split_once('+').map_or((s, None), |(a, b)| (a, Some(b)));
    let (release, pre) = release
        .split_once('-')
        .map_or((release, None), |(a, b)| (a, Some(b)));
    release
        .split('.')
        .all(|part| !part.is_empty() && part.bytes().all(|b| b.is_ascii_digit()))
        && pre.is_none_or(suffix)
        && build.is_none_or(suffix)
}
pub(crate) fn supports(v: &str) -> bool {
    matches!(v, "1" | "1.1" | "1.2")
}
pub(crate) fn qualified(s: &str) -> bool {
    let Some((ns, local)) = s.split_once(':') else {
        return false;
    };
    let segment = |b: u8| b.is_ascii_alphanumeric() || matches!(b, b'_' | b'.' | b'-');
    ns.starts_with(|c: char| c.is_ascii_alphabetic())
        && ns.bytes().all(segment)
        && local.starts_with(|c: char| c.is_ascii_alphanumeric())
        && local
            .bytes()
            .all(|b| segment(b) || matches!(b, b':' | b'/'))
}

struct Inspector<'a> {
    packs: &'a [PackDefinition],
    required: Option<&'a [PackReference]>,
    errors: &'a mut Vec<Diagnostic>,
}

impl Inspector<'_> {
    fn report(&mut self, code: &'static str, path: &str, msg: impl Into<String>) {
        self.errors.push(Diagnostic::new(code, path, msg));
    }
    fn name(&mut self, id: &str, path: &str) {
        if !qualified(id) {
            self.report(
                "invalid-definition",
                path,
                "Expected a nonblank namespace:local identifier without whitespace.",
            );
        }
    }
    fn version(&mut self, v: &str, path: &str) {
        if !exact_version(v) {
            self.report(
                "invalid-definition",
                path,
                "Expected an exact release version, not a range or tag.",
            );
        }
    }
    fn pin(&mut self, pin: &PackReference, path: &str) {
        if blank(&pin.id) {
            self.report("invalid-definition", path, "Pack ID must be nonblank.");
        }
        self.version(&pin.version, &format!("{path}.version"));
        if !supports(&pin.contract_version) {
            self.report(
                "incompatible-contract",
                path,
                format!("Unsupported contract {}.", pin.contract_version),
            );
        }
    }
    fn unique<T: Eq + Hash + std::fmt::Display>(
        &mut self,
        ids: impl IntoIterator<Item = T>,
        path: &str,
    ) {
        let mut seen = HashSet::new();
        for id in ids {
            if seen.contains(&id) {
                self.report(
                    "duplicate-definition",
                    path,
                    format!("Duplicate definition {id}."),
                );
            }
            seen.insert(id);
        }
    }
    fn cardinality(&mut self, c: Cardinality, path: &str) {
        const SAFE: u64 = (1 << 53) - 1;
        if c.min > SAFE || c.max.is_some_and(|n| n < c.min || n > SAFE) {
            self.report(
                "invalid-definition",
                path,
                "Cardinality requires nonnegative integer bounds, max >= min or null.",
            );
        }
    }
    fn ty(&mut self, r: &TypeReference, kind: TypeKind, path: &str) {
        self.pin(&r.pack, path);
        if self.required.is_some_and(|deps| !deps.contains(&r.pack)) {
            self.report(
                "incompatible-profile",
                path,
                "Declare the referenced module as an exact dependency.",
            );
        }
        self.name(&r.id, path);
        if r.kind != kind
            || self
                .packs
                .iter()
                .filter(|p| p.pin == r.pack)
                .flat_map(|p| &p.types)
                .filter(|t| t.shape.kind() == kind && t.id == r.id)
                .count()
                != 1
        {
            self.report(
                "missing-definition",
                path,
                format!(
                    "Expected exactly one {} definition for {} in the pinned pack.",
                    kind.as_str(),
                    r.id
                ),
            );
        }
    }
    fn types(&mut self, refs: &[TypeReference], kind: TypeKind, path: &str) {
        if refs.is_empty() {
            self.report(
                "invalid-definition",
                path,
                "At least one allowed type is required.",
            );
        }
        for (i, r) in refs.iter().enumerate() {
            self.ty(r, kind, &format!("{path}[{i}]"));
        }
    }
    fn properties(&mut self, props: &[PropertyDefinition], path: &str, external: bool) {
        self.unique(props.iter().map(|p| &p.id), path);
        for p in props {
            let path = format!("{path}.{}", p.id);
            self.name(&p.id, &path);
            if p.external_reference.is_some() && !(external && valid_external(p)) {
                self.report("invalid-definition",&path,"Use the exact external reference v1 declaration on a top-level contract-1.2 module property without a default.");
            }
            self.value(&p.value, &path);
        }
    }
    fn value(&mut self, value: &ValueDefinition, path: &str) {
        match value {
            ValueDefinition::Scalar {
                value_type,
                permitted_values,
            } => {
                for v in permitted_values.iter().flatten() {
                    let valid = match (value_type, v) {
                        (ScalarType::String, Scalar::String(_))
                        | (ScalarType::Boolean, Scalar::Boolean(_))
                        | (ScalarType::Null, Scalar::Null) => true,
                        (ScalarType::Number, Scalar::Number(n)) => n.is_finite(),
                        _ => false,
                    };
                    if !valid {
                        self.report("invalid-definition",path,"Permitted values must match the scalar type and numbers must be finite.");
                    }
                }
            }
            ValueDefinition::List { items, cardinality } => {
                self.cardinality(*cardinality, &format!("{path}.cardinality"));
                self.value(items, &format!("{path}.items"));
            }
            ValueDefinition::Record { fields } => {
                self.properties(fields, &format!("{path}.fields"), false)
            }
            ValueDefinition::Reference(ReferenceTarget::Typed { kind, types }) => {
                self.types(types, *kind, &format!("{path}.target"))
            }
            ValueDefinition::Reference(ReferenceTarget::Model) => {}
        }
    }
    fn pack(&mut self, p: &PackDefinition) {
        let path = format!("packs.{}@{}", p.pin.id, p.pin.version);
        if (p.pin.contract_version == "1.1") != p.additive_profile.is_some() {
            self.report(
                "incompatible-contract",
                &path,
                "Contract 1.1 requires an additive profile; module packs use contract 1 or 1.2.",
            );
        }
        if let Some(add) = &p.additive_profile {
            self.name(&p.pin.id, &path);
            if !p.types.is_empty() {
                self.report(
                    "invalid-definition",
                    &path,
                    "An additive pack cannot define new types.",
                );
            }
            if add.targets.is_empty() || add.properties.is_empty() && p.constraints.is_empty() {
                self.report(
                    "invalid-definition",
                    &path,
                    "Supply at least one target and one property or constraint.",
                );
            }
            let mut seen = HashSet::new();
            for t in &add.targets {
                if !seen.insert(t) {
                    self.report(
                        "duplicate-definition",
                        &format!("{path}.additiveProfile.targets"),
                        format!("Duplicate binding target {}.", t.id),
                    );
                }
            }
            self.unique(
                p.requires.iter().map(|r| &r.id),
                &format!("{path}.requires"),
            );
            if p.requires.iter().any(|r| r.contract_version == "1.1") {
                self.report(
                    "incompatible-profile",
                    &format!("{path}.requires"),
                    "An additive pack may require only module packs.",
                );
            }
            for t in &add.targets {
                self.ty(
                    t,
                    t.kind,
                    &format!("{path}.additiveProfile.targets.{}", t.id),
                );
            }
            self.properties(
                &add.properties,
                &format!("{path}.additiveProfile.properties"),
                false,
            );
        }
        self.unique(
            p.dimensions.iter().map(|d| d.as_str()),
            &format!("{path}.dimensions"),
        );
        for r in p.requires.iter().chain(&p.conflicts) {
            self.pin(r, &path);
        }
        for t in &p.types {
            let path = format!("{path}.types.{}.{}", t.shape.kind().as_str(), t.id);
            self.name(&t.id, &path);
            self.properties(
                &t.properties,
                &format!("{path}.properties"),
                p.pin.contract_version == "1.2",
            );
            for r in &t.constraints {
                self.pin(&r.pack, &path);
                if r.pack.contract_version == "1.1" {
                    self.report("incompatible-profile",&path,"Only the owning additive profile can bind its constraint to a module type.");
                }
                self.name(&r.id, &path);
                if self
                    .packs
                    .iter()
                    .filter(|p| p.pin == r.pack)
                    .flat_map(|p| &p.constraints)
                    .filter(|c| c.id == r.id)
                    .count()
                    != 1
                {
                    self.report(
                        "missing-definition",
                        &format!("{path}.constraints"),
                        format!("Expected one constraint {} in the pinned pack.", r.id),
                    );
                }
            }
            match &t.shape {
                TypeShape::Element => {}
                TypeShape::Member { owners } => {
                    self.types(owners, TypeKind::Element, &format!("{path}.owners"))
                }
                TypeShape::Relationship { endpoint_pairs } => {
                    if endpoint_pairs.is_empty() {
                        self.report(
                            "invalid-definition",
                            &path,
                            "A relationship needs an allowed endpoint pair.",
                        );
                    }
                    for (i, pair) in endpoint_pairs.iter().enumerate() {
                        for (end, role) in [("source", &pair.source), ("target", &pair.target)] {
                            let path = format!("{path}.endpointPairs[{i}].{end}");
                            self.name(&role.role, &path);
                            self.types(&role.types, TypeKind::Element, &path);
                        }
                    }
                }
            }
        }
        for c in &p.constraints {
            let path = format!("{path}.constraints.{}", c.id);
            self.name(&c.id, &path);
            self.name(&c.rule.id, &format!("{path}.rule"));
            self.version(&c.rule.version, &format!("{path}.rule.version"));
            self.name(&c.rule.operator.id, &format!("{path}.operator"));
            self.version(
                &c.rule.operator.version,
                &format!("{path}.operator.version"),
            );
            self.unique(c.roles.iter().map(|r| &r.id), &format!("{path}.roles"));
            for r in &c.roles {
                let path = format!("{path}.roles.{}", r.id);
                self.name(&r.id, &path);
                self.cardinality(r.cardinality, &path);
                self.types(&r.member_types, TypeKind::Member, &path);
            }
        }
        self.unique(
            p.extensions
                .iter()
                .map(|e| format!("{}@{}", e.id, e.version)),
            &format!("{path}.extensions"),
        );
        for e in &p.extensions {
            self.name(&e.id, &format!("{path}.extensions"));
            self.version(&e.version, &format!("{path}.extensions.{}", e.id));
        }
    }
}

// Contract 1.2 pins this declaration. Evidence lookup belongs to its own operation.
fn valid_external(p: &PropertyDefinition) -> bool {
    let ValueDefinition::Record { fields } = &p.value else {
        return false;
    };
    let schema = [
        ("ref:encoding", true),
        ("ref:authority", true),
        ("ref:id", true),
        ("ref:kind", false),
        ("ref:type", false),
        ("ref:revision", false),
        ("ref:source", false),
    ];
    if p.external_reference.as_deref() != Some("1")
        || p.default_value.is_some()
        || fields.len() != schema.len()
    {
        return false;
    }
    schema.into_iter().all(|(id, required)| {
        fields.iter().any(|field| {
            let ValueDefinition::Scalar { value_type: ScalarType::String, permitted_values } = &field.value else {
                return false;
            };
            let allowed = match id {
                "ref:encoding" => matches!(permitted_values.as_deref(), Some([Scalar::String(s)]) if s == "foundation:external-reference/1"),
                _ => permitted_values.is_none(),
            };
            field.id == id && field.required == required && field.default_value.is_none()
                && field.external_reference.is_none() && allowed
        })
    })
}

pub(crate) fn inspect_definitions(packs: &[PackDefinition], errors: &mut Vec<Diagnostic>) {
    let mut i = Inspector {
        packs,
        required: None,
        errors,
    };
    i.unique(
        packs.iter().flat_map(|p| {
            p.types
                .iter()
                .map(|t| format!("{}/{}", t.shape.kind().as_str(), t.id))
        }),
        "types",
    );
    i.unique(
        packs
            .iter()
            .flat_map(|p| p.constraints.iter().map(|c| &c.id)),
        "constraints",
    );
    for p in packs {
        i.required = p.additive_profile.as_ref().map(|_| p.requires.as_slice());
        i.pack(p);
    }
}

pub(crate) fn inspect_attachments(packs: &[PackDefinition], errors: &mut Vec<Diagnostic>) {
    for add in packs.iter().filter(|p| p.additive_profile.is_some()) {
        let mut seen = HashSet::new();
        let mut pending: Vec<_> = add.requires.iter().collect();
        while let Some(pin) = pending.pop() {
            if *pin == add.pin {
                errors.push(Diagnostic::new(
                    "incompatible-profile",
                    format!("packs.{}.requires", add.pin.id),
                    "A dependency cycle reaches this additive profile.",
                ));
                break;
            }
            if seen.insert(pin)
                && let Some(p) = packs.iter().find(|p| p.pin == *pin)
            {
                pending.extend(&p.requires);
            }
        }
    }
    for p in packs {
        for t in &p.types {
            let Some(bound) = bound_type(packs, &p.pin, t) else {
                continue;
            };
            let mut collisions = |group: &str, ids: Vec<&String>| {
                let mut seen = HashSet::new();
                for id in ids {
                    if !seen.insert(id) {
                        errors.push(Diagnostic::new(
                            "duplicate-definition",
                            format!("types.{}.{}.{group}.{id}", t.shape.kind().as_str(), t.id),
                            "A binding cannot replace or repeat an existing declaration.",
                        ));
                    }
                }
            };
            collisions(
                "properties",
                bound.properties.iter().map(|d| &d.id).collect(),
            );
            collisions(
                "constraints",
                bound.constraints.iter().map(|d| &d.id).collect(),
            );
        }
    }
}
