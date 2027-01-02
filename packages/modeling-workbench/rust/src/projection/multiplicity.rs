//! Instance bounds on the two ends of one assessed relationship.
//! Never use a group size, occurrence count or presentation as evidence.
use super::*;
use std::collections::HashSet;

/// Trusted pack policy, separate from a document or its presentation.
#[derive(Clone, Debug)]
pub struct MultiplicityRule {
    pub relationship: TypeReference,
    pub evidence: MultiplicityEvidence,
}

#[derive(Clone, Debug)]
pub enum MultiplicityEvidence {
    /// Each property holds one of 0..1, 1..1, 0..* or 1..*.
    Declared {
        source_property: String,
        target_property: String,
    },
    /// A target-member-group references a unique key. The listed roles
    /// exhaust the keys that can make the referencing tuple unique.
    Reference {
        pairs: String,
        nullable_property: String,
        keys: String,
        unique_roles: Vec<String>,
    },
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub enum Bound<T> {
    Declared(T),
    Derived(T),
    #[default]
    Unspecified,
}
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Maximum {
    One,
    Unbounded,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct EndpointBounds {
    pub min: Bound<u8>,
    pub max: Bound<Maximum>,
}

impl EndpointBounds {
    const UNKNOWN: Self = Self {
        min: Bound::Unspecified,
        max: Bound::Unspecified,
    };

    fn declared(value: Option<&ModelValue>) -> Self {
        let Some(ModelValue::Scalar(Scalar::String(value))) = value else {
            return Self::UNKNOWN;
        };
        let (min, max) = match value.as_str() {
            "0..1" => (0, Maximum::One),
            "1..1" => (1, Maximum::One),
            "0..*" => (0, Maximum::Unbounded),
            "1..*" => (1, Maximum::Unbounded),
            _ => return Self::UNKNOWN,
        };
        Self {
            min: Bound::Declared(min),
            max: Bound::Declared(max),
        }
    }
}

#[derive(Debug, PartialEq, Eq)]
pub struct RelationshipMultiplicity<'a> {
    pub relationship: &'a RelationshipReference,
    /// Number of source instances per one target instance.
    pub source: EndpointBounds,
    /// Number of target instances per one source instance.
    pub target: EndpointBounds,
}

fn field(entry: &PaletteEntry<'_>, id: &str, ty: ScalarType) -> bool {
    entry.fields.iter().any(|f| {
        f.id == id
            && matches!(f.value, ValueDefinition::Scalar { value_type, .. } if value_type == ty)
    })
}

impl MultiplicityRule {
    fn check(&self, palette: &[PaletteEntry<'_>]) -> Result<(), &'static str> {
        let entry = palette
            .iter()
            .find(|e| e.target == self.relationship && e.target.kind == TypeKind::Relationship)
            .ok_or("unknown multiplicity relationship or pack pin")?;
        match &self.evidence {
            MultiplicityEvidence::Declared {
                source_property,
                target_property,
            } => {
                if source_property == target_property
                    || ![source_property, target_property]
                        .iter()
                        .all(|id| field(entry, id, ScalarType::String))
                {
                    return Err("expected distinct string properties for endpoint multiplicities");
                }
            }
            MultiplicityEvidence::Reference {
                pairs,
                keys,
                unique_roles,
                nullable_property,
            } => {
                let pack = &self.relationship.pack;
                let pair = entry
                    .constraints
                    .iter()
                    .find(|(pin, d)| {
                        pin.pack == *pack
                            && pin.id == *pairs
                            && matches!(
                                (
                                    d.rule.operator.id.as_str(),
                                    d.rule.operator.version.as_str()
                                ),
                                TARGET_MEMBER_GROUP_OPERATOR | FIXED_TARGET_MEMBER_GROUP_OPERATOR
                            )
                    })
                    .ok_or("expected a target member group for multiplicity")?
                    .1;
                let source = pair
                    .roles
                    .iter()
                    .find(|r| r.id == "foundation:source")
                    .ok_or("missing source role")?;
                if !source.member_types.iter().all(|ty| {
                    palette.iter().any(|e| {
                        e.target == *ty && field(e, nullable_property, ScalarType::Boolean)
                    })
                }) {
                    return Err("expected boolean nullability on source members");
                }
                let key = palette
                    .iter()
                    .filter(|e| e.target.kind == TypeKind::Element)
                    .flat_map(|e| &e.constraints)
                    .find(|(pin, d)| {
                        pin.pack == *pack
                            && pin.id == *keys
                            && (
                                d.rule.operator.id.as_str(),
                                d.rule.operator.version.as_str(),
                            ) == MEMBER_GROUP_OPERATOR
                    })
                    .ok_or("expected a key member group for multiplicity")?
                    .1;
                if unique_roles.is_empty()
                    || unique_roles.iter().collect::<HashSet<_>>().len() != unique_roles.len()
                    || !unique_roles
                        .iter()
                        .all(|id| key.roles.iter().any(|r| r.id == *id))
                {
                    return Err("expected distinct key roles for multiplicity");
                }
            }
        }
        Ok(())
    }
}

fn selected_tuple<'a>(
    entity: &'a Entity<'_>,
    pairs: &str,
    keys: &str,
    unique_roles: &[String],
) -> Option<&'a [MemberReference]> {
    // Strict assessment already proved ownership and exact target selection.
    // Only one unambiguous binding to a designated unique role is evidence.
    let mut groups = entity
        .groups
        .iter()
        .filter(|g| g.definition.pack == entity.ty.pack && g.definition.id == pairs);
    let pair = groups.next()?;
    let parameter = |key: &str| match pair.parameters.get(key) {
        Some(ModelValue::Scalar(Scalar::String(value))) => Some(value),
        _ => None,
    };
    if groups.next().is_some()
        || parameter("foundation:targetConstraint")? != keys
        || !unique_roles.contains(parameter("foundation:targetRole")?)
    {
        return None;
    }
    let source = pair.roles.iter().find(|r| r.role == "foundation:source")?;
    (!source.group.members.is_empty()).then_some(&source.group.members)
}

fn source_bounds(
    owner: &Entity<'_>,
    members: &[MemberReference],
    pack: &PackReference,
    keys: &str,
    unique_roles: &[String],
) -> EndpointBounds {
    // A complete key contained in the tuple suffices in any order.
    // A partial key, an empty alternative or a target key does not.
    let tuple: HashSet<_> = members.iter().collect();
    let unique = owner
        .groups
        .iter()
        .filter(|g| g.definition.pack == *pack && g.definition.id == keys)
        .flat_map(|g| &g.roles)
        .any(|role| {
            unique_roles.contains(&role.role)
                && !role.group.members.is_empty()
                && role
                    .group
                    .members
                    .iter()
                    .all(|member| tuple.contains(member))
        });
    EndpointBounds {
        min: Bound::Derived(0),
        max: Bound::Derived(if unique {
            Maximum::One
        } else {
            Maximum::Unbounded
        }),
    }
}

fn target_bounds(
    entities: &HashMap<&ModelEntityReference, &Entity<'_>>,
    members: &[MemberReference],
    nullable_property: &str,
) -> EndpointBounds {
    let mut min = Bound::Derived(1);
    for member in members {
        let nullable = entities
            .get(&ModelEntityReference::Member(member.clone()))
            .and_then(|m| m.properties.get(nullable_property));
        match nullable {
            Some(ModelValue::Scalar(Scalar::Boolean(true))) => {
                min = Bound::Derived(0);
                break;
            }
            Some(ModelValue::Scalar(Scalar::Boolean(false))) => {}
            _ => min = Bound::Unspecified,
        }
    }
    EndpointBounds {
        min,
        max: Bound::Derived(Maximum::One),
    }
}

impl Projection<'_> {
    /// Interpret trusted, exactly pinned rules against the strict projection.
    /// The output follows relationship order, independent of views and ports.
    /// An absent rule leaves both bounds at both ends unspecified.
    pub fn multiplicities(
        &self,
        rules: &[MultiplicityRule],
    ) -> Result<Vec<RelationshipMultiplicity<'_>>, &'static str> {
        let mut policy = HashMap::new();
        for rule in rules {
            rule.check(&self.palette)?;
            if policy.insert(&rule.relationship, &rule.evidence).is_some() {
                return Err("duplicate multiplicity rule");
            }
        }
        let by_target: HashMap<_, _> = self.entities.iter().map(|e| (&e.target, e)).collect();
        let mut results = Vec::new();
        for entity in &self.entities {
            let ModelEntityReference::Relationship(relationship) = &entity.target else {
                continue;
            };
            let mut item = RelationshipMultiplicity {
                relationship,
                source: EndpointBounds::UNKNOWN,
                target: EndpointBounds::UNKNOWN,
            };
            match policy.get(&entity.ty) {
                Some(MultiplicityEvidence::Declared {
                    source_property,
                    target_property,
                }) => {
                    item.source = EndpointBounds::declared(entity.properties.get(source_property));
                    item.target = EndpointBounds::declared(entity.properties.get(target_property));
                }
                Some(MultiplicityEvidence::Reference {
                    pairs,
                    nullable_property,
                    keys,
                    unique_roles,
                }) => {
                    if let Links::Relationship { source, .. } = entity.links
                        && let Some(members) = selected_tuple(entity, pairs, keys, unique_roles)
                        && let Some(owner) =
                            by_target.get(&ModelEntityReference::Element(source.clone()))
                    {
                        item.source =
                            source_bounds(owner, members, &entity.ty.pack, keys, unique_roles);
                        item.target = target_bounds(&by_target, members, nullable_property);
                    }
                }
                None => {}
            }
            results.push(item);
        }
        Ok(results)
    }
}
