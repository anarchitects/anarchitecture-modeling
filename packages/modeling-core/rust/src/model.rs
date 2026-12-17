use crate::{ElementId, MemberId, ModelId, ModelRevision, RelationshipId, identity::blank};
use std::fmt;

#[derive(Clone, Debug, PartialEq, Eq, Hash)]
pub struct ModelProfile {
    pub id: String,
    pub version: String,
}

#[derive(Clone, Debug, PartialEq, Eq, Hash)]
pub struct ScopedReference<I> {
    pub model_id: ModelId,
    pub id: I,
}

pub type ElementReference = ScopedReference<ElementId>;
/// A member ID cannot be substituted with an element ID, even with the same spelling.
/// ```compile_fail
/// use anarchitects_modeling_core::{ElementId, MemberReference, ModelId};
/// let reference = MemberReference {
///     model_id: ModelId::new("model").unwrap(),
///     id: ElementId::new("001").unwrap(),
/// };
/// ```
pub type MemberReference = ScopedReference<MemberId>;
pub type RelationshipReference = ScopedReference<RelationshipId>;

#[derive(Clone, Debug, PartialEq, Eq, Hash)]
pub enum ModelEntityReference {
    Model(ModelId),
    Element(ElementReference),
    Member(MemberReference),
    Relationship(RelationshipReference),
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum EntityKind {
    Model,
    Element,
    Member,
    Relationship,
}

impl ModelEntityReference {
    pub fn kind(&self) -> EntityKind {
        match self {
            Self::Model(_) => EntityKind::Model,
            Self::Element(_) => EntityKind::Element,
            Self::Member(_) => EntityKind::Member,
            Self::Relationship(_) => EntityKind::Relationship,
        }
    }
}

#[derive(Clone, Debug, PartialEq, Eq, Hash)]
pub enum Container {
    Model(ModelId),
    Element(ElementReference),
}

#[derive(Clone, Debug, PartialEq, Eq, Hash)]
pub struct MemberReferenceGroup {
    pub members: Vec<MemberReference>,
}

#[derive(Clone, Debug, PartialEq)]
pub enum Scalar {
    Null,
    Boolean(bool),
    Number(f64),
    String(String),
}

#[derive(Clone, Debug, PartialEq)]
pub enum ModelValue {
    Scalar(Scalar),
    Reference(ModelEntityReference),
    List(Vec<ModelValue>),
    Record(ModelProperties),
}

/// Unique property names. Iteration visits
/// canonical array indexes first, then other names in insertion order.
#[derive(Clone, Debug, Default)]
pub struct ModelProperties(Vec<(String, ModelValue)>);

fn array_index(name: &str) -> Option<u32> {
    let n: u32 = name.parse().ok()?;
    (n < u32::MAX && n.to_string() == name).then_some(n)
}

impl ModelProperties {
    pub fn insert(&mut self, name: impl Into<String>, value: ModelValue) -> Option<ModelValue> {
        let name = name.into();
        if let Some((_, old)) = self.0.iter_mut().find(|(k, _)| k == &name) {
            return Some(std::mem::replace(old, value));
        }
        let index = array_index(&name).map_or(self.0.len(), |n| {
            self.0
                .partition_point(|(k, _)| array_index(k).is_some_and(|i| i < n))
        });
        self.0.insert(index, (name, value));
        None
    }
    pub fn get(&self, name: &str) -> Option<&ModelValue> {
        self.0.iter().find(|(k, _)| k == name).map(|(_, v)| v)
    }
    pub fn iter(&self) -> impl DoubleEndedIterator<Item = (&str, &ModelValue)> {
        self.0.iter().map(|(k, v)| (k.as_str(), v))
    }
}

impl PartialEq for ModelProperties {
    fn eq(&self, other: &Self) -> bool {
        self.0.len() == other.0.len() && self.iter().all(|(k, v)| other.get(k) == Some(v))
    }
}

#[derive(Clone, Debug, PartialEq)]
pub struct ModelElement {
    pub id: ElementId,
    pub type_id: String,
    pub name: String,
    pub container: Container,
    pub properties: ModelProperties,
}

#[derive(Clone, Debug, PartialEq)]
pub struct ModelMember {
    pub id: MemberId,
    pub type_id: String,
    pub name: String,
    pub owner: ElementReference,
    pub properties: ModelProperties,
}

#[derive(Clone, Debug, PartialEq)]
pub struct ModelRelationship {
    pub id: RelationshipId,
    pub type_id: String,
    pub source: ElementReference,
    pub target: ElementReference,
    pub properties: ModelProperties,
}

#[derive(Clone, Debug, PartialEq)]
pub struct ModelDocument {
    pub format_version: u32,
    pub id: ModelId,
    pub revision: ModelRevision,
    pub name: String,
    pub profile: ModelProfile,
    pub elements: Vec<ModelElement>,
    pub members: Vec<ModelMember>,
    pub relationships: Vec<ModelRelationship>,
}

#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub struct CreateModelError;
impl fmt::Display for CreateModelError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str("Model identity, name and profile must be non-empty.")
    }
}
impl std::error::Error for CreateModelError {}

impl ModelDocument {
    pub fn new(
        id: impl Into<String>,
        name: impl Into<String>,
        profile: ModelProfile,
    ) -> Result<Self, CreateModelError> {
        let id = ModelId::new(id).map_err(|_| CreateModelError)?;
        let name = name.into();
        if blank(&name) || blank(&profile.id) || blank(&profile.version) {
            return Err(CreateModelError);
        }
        Ok(Self {
            format_version: 2,
            id,
            revision: ModelRevision::new("0").expect("literal initial revision"),
            name,
            profile,
            elements: Vec::new(),
            members: Vec::new(),
            relationships: Vec::new(),
        })
    }
}
