mod input;
use crate::{ElementId, MemberId, ModelId, RelationshipId, identity::blank, model::*};
pub use input::*;
use std::collections::{HashMap, HashSet};
use std::hash::Hash;

#[derive(Clone, Debug, Eq, PartialEq)]
pub enum PathSegment {
    Key(String),
    Index(usize),
}
impl From<&str> for PathSegment {
    fn from(key: &str) -> Self {
        Self::Key(key.into())
    }
}
impl From<usize> for PathSegment {
    fn from(index: usize) -> Self {
        Self::Index(index)
    }
}

#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub enum Severity {
    Error,
    Warning,
}

#[derive(Clone, Debug, Eq, PartialEq)]
pub struct ModelLocation {
    pub model_id: ModelId,
    pub entity: Option<ModelEntityReference>,
    pub path: Vec<PathSegment>,
}
impl ModelLocation {
    fn child(&self, key: &str) -> Self {
        let mut next = self.clone();
        next.path.push(key.into());
        next
    }
}

#[derive(Clone, Debug, Eq, PartialEq)]
pub struct ModelDiagnostic {
    pub code: &'static str,
    pub message: &'static str,
    pub severity: Severity,
    pub location: ModelLocation,
}
impl ModelDiagnostic {
    fn error(code: &'static str, message: &'static str, location: ModelLocation) -> Self {
        Self {
            code,
            message,
            location,
            severity: Severity::Error,
        }
    }
}

#[derive(Clone, Debug, Eq, PartialEq)]
pub struct StructuralValidationResult {
    pub valid: bool,
    pub diagnostics: Vec<ModelDiagnostic>,
}

// An occupied key with no value is ambiguous. Preserve all duplicate entities in the document.
pub(crate) fn index_by_id<K: Eq + Hash, T>(
    items: &[T],
    key: impl Fn(&T) -> &K,
) -> HashMap<&K, Option<&T>> {
    let mut index = HashMap::with_capacity(items.len());
    for item in items {
        index
            .entry(key(item))
            .and_modify(|entry| *entry = None)
            .or_insert(Some(item));
    }
    index
}

pub(crate) struct ModelIndex<'a> {
    pub elements: HashMap<&'a ElementId, Option<&'a ModelElement>>,
    pub relationships: HashMap<&'a RelationshipId, Option<&'a ModelRelationship>>,
    members: HashMap<&'a MemberId, Option<&'a ModelMember>>,
    model_id: &'a ModelId,
}

impl<'a> ModelIndex<'a> {
    pub fn new(model: &'a ModelDocument) -> Self {
        Self {
            elements: index_by_id(&model.elements, |e| &e.id),
            relationships: index_by_id(&model.relationships, |r| &r.id),
            members: index_by_id(&model.members, |m| &m.id),
            model_id: &model.id,
        }
    }
    fn reference(&self, r: &ModelEntityReference, at: ModelLocation) -> Option<ModelDiagnostic> {
        use ModelEntityReference::*;
        let resolution = match r {
            Model(id) if id != self.model_id => ReferenceResolution::ForeignModel,
            Model(_) => ReferenceResolution::Local(1),
            _ => {
                let (scope, unique) = match r {
                    Element(e) => (&e.model_id, self.elements.get(&e.id).map(Option::is_some)),
                    Member(m) => (&m.model_id, self.members.get(&m.id).map(Option::is_some)),
                    Relationship(r) => (
                        &r.model_id,
                        self.relationships.get(&r.id).map(Option::is_some),
                    ),
                    Model(_) => unreachable!(),
                };
                if scope != self.model_id {
                    ReferenceResolution::ForeignEntity
                } else {
                    ReferenceResolution::Local(match unique {
                        None => 0,
                        Some(true) => 1,
                        Some(false) => 2,
                    })
                }
            }
        };
        resolution
            .diagnostic()
            .map(|(code, message)| ModelDiagnostic::error(code, message, at))
    }

    fn value(&self, value: &ModelValue, at: ModelLocation, diagnostics: &mut Vec<ModelDiagnostic>) {
        let mut pending = vec![(value, at)];
        while let Some((value, location)) = pending.pop() {
            match value {
                ModelValue::Scalar(Scalar::Number(n)) if !n.is_finite() => {
                    diagnostics.push(ModelDiagnostic::error(
                        "model.invalid-value",
                        "Use a string, boolean, null or finite number scalar.",
                        location,
                    ))
                }
                ModelValue::Scalar(_) => (),
                ModelValue::Reference(r) => {
                    diagnostics.extend(self.reference(r, location.child("value")))
                }
                ModelValue::List(items) => {
                    let base = location.child("items");
                    for (i, item) in items.iter().enumerate().rev() {
                        let mut at = base.clone();
                        at.path.push(i.into());
                        pending.push((item, at));
                    }
                }
                ModelValue::Record(fields) => {
                    let base = location.child("fields");
                    pending.extend(fields.iter().rev().map(|(k, v)| (v, base.child(k))));
                }
            }
        }
    }
}

/// Validate a typed reference in the supplied scope. Pass `None` to allow every kind.
pub fn validate_model_reference(
    model: &ModelDocument,
    reference: &ModelEntityReference,
    location: ModelLocation,
    allowed_kinds: Option<&[EntityKind]>,
) -> Vec<ModelDiagnostic> {
    if allowed_kinds.is_some_and(|kinds| !kinds.contains(&reference.kind())) {
        return vec![ModelDiagnostic::error(
            "model.wrong-reference-kind",
            "Use a reference of the kind required at this location.",
            location,
        )];
    }
    ModelIndex::new(model)
        .reference(reference, location)
        .into_iter()
        .collect()
}

pub fn validate_model_value(
    model: &ModelDocument,
    value: &ModelValue,
    location: ModelLocation,
) -> Vec<ModelDiagnostic> {
    let mut diagnostics = Vec::new();
    ModelIndex::new(model).value(value, location, &mut diagnostics);
    diagnostics
}

pub fn validate_model_structure(model: &ModelDocument) -> StructuralValidationResult {
    validate_model_structure_input(model, |_| true)
}

/// Validate interned host identities while keeping malformed values distinguishable
/// for duplicate detection and ordered diagnostics.
pub fn validate_model_structure_input(
    model: &ModelDocument,
    valid_id: impl Fn(&str) -> bool,
) -> StructuralValidationResult {
    let mut diagnostics = Vec::new();
    let root = ModelLocation {
        model_id: model.id.clone(),
        entity: None,
        path: vec!["model".into()],
    };
    if model.format_version != 2 {
        diagnostics.push(ModelDiagnostic::error(
            "model.unsupported-format",
            "Use an explicitly migrated format-2 document.",
            root.child("formatVersion"),
        ));
    }
    for (field, valid) in [
        ("id", valid_id(model.id.as_str())),
        ("revision", valid_id(model.revision.as_str())),
        ("name", !blank(&model.name)),
    ] {
        if valid {
            continue;
        }
        diagnostics.push(ModelDiagnostic::error(
            "model.invalid-identity",
            "Supply a nonblank model identity, revision and name.",
            root.child(field),
        ));
    }
    if blank(&model.profile.id) || blank(&model.profile.version) {
        diagnostics.push(ModelDiagnostic::error(
            "model.invalid-profile",
            "Supply a named, versioned profile.",
            root.child("profile"),
        ));
    }

    let index = ModelIndex::new(model);
    let mut seen = HashSet::new();
    let mut entity = |collection: &str,
                      position: usize,
                      target: ModelEntityReference,
                      type_id: &str,
                      references: &[(&str, ModelEntityReference)],
                      properties: &ModelProperties| {
        let at = ModelLocation {
            model_id: model.id.clone(),
            entity: Some(target.clone()),
            path: vec!["model".into(), collection.into(), position.into()],
        };
        let id = match &target {
            ModelEntityReference::Element(r) => r.id.as_str(),
            ModelEntityReference::Member(r) => r.id.as_str(),
            ModelEntityReference::Relationship(r) => r.id.as_str(),
            ModelEntityReference::Model(id) => id.as_str(),
        };
        if !valid_id(id) {
            diagnostics.push(ModelDiagnostic::error(
                "model.invalid-identity",
                "Supply a nonblank entity identity.",
                at.child("id"),
            ));
        }
        if !seen.insert(target) {
            diagnostics.push(ModelDiagnostic::error(
                "model.duplicate-id",
                "Assign a unique identity within this entity kind.",
                at.child("id"),
            ));
        }
        if blank(type_id) {
            diagnostics.push(ModelDiagnostic::error(
                "model.invalid-type",
                "Supply a nonblank type identifier.",
                at.child("type"),
            ));
        }
        for (field, reference) in references {
            diagnostics.extend(index.reference(reference, at.child(field)));
        }
        let base = at.child("properties");
        for (field, value) in properties.iter() {
            index.value(value, base.child(field), &mut diagnostics);
        }
    };
    for (i, e) in model.elements.iter().enumerate() {
        let container = match &e.container {
            Container::Model(id) => ModelEntityReference::Model(id.clone()),
            Container::Element(r) => ModelEntityReference::Element(r.clone()),
        };
        entity(
            "elements",
            i,
            ModelEntityReference::Element(ElementReference {
                model_id: model.id.clone(),
                id: e.id.clone(),
            }),
            &e.type_id,
            &[("container", container)],
            &e.properties,
        );
    }
    for (i, m) in model.members.iter().enumerate() {
        entity(
            "members",
            i,
            ModelEntityReference::Member(MemberReference {
                model_id: model.id.clone(),
                id: m.id.clone(),
            }),
            &m.type_id,
            &[("owner", ModelEntityReference::Element(m.owner.clone()))],
            &m.properties,
        );
    }
    for (i, r) in model.relationships.iter().enumerate() {
        entity(
            "relationships",
            i,
            ModelEntityReference::Relationship(RelationshipReference {
                model_id: model.id.clone(),
                id: r.id.clone(),
            }),
            &r.type_id,
            &[
                ("source", ModelEntityReference::Element(r.source.clone())),
                ("target", ModelEntityReference::Element(r.target.clone())),
            ],
            &r.properties,
        );
    }
    // Dangling, foreign and ambiguous parents have already been diagnosed.
    let mut complete = HashSet::new();
    for (i, element) in model.elements.iter().enumerate() {
        let mut current = element;
        let mut chain = HashSet::new();
        while !complete.contains(&current.id) {
            if !chain.insert(&current.id) {
                let location = ModelLocation {
                    model_id: model.id.clone(),
                    entity: Some(ModelEntityReference::Element(ElementReference {
                        model_id: model.id.clone(),
                        id: element.id.clone(),
                    })),
                    path: vec![
                        "model".into(),
                        "elements".into(),
                        i.into(),
                        "container".into(),
                    ],
                };
                diagnostics.push(ModelDiagnostic::error(
                    "model.containment-cycle",
                    "Break the semantic containment cycle so it terminates at the model root.",
                    location,
                ));
                break;
            }
            let Container::Element(parent) = &current.container else {
                break;
            };
            if parent.model_id != model.id {
                break;
            }
            let Some(Some(next)) = index.elements.get(&parent.id) else {
                break;
            };
            current = next;
        }
        complete.extend(chain);
    }
    StructuralValidationResult {
        valid: diagnostics.is_empty(),
        diagnostics,
    }
}
