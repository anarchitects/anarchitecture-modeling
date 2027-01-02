//! Version 1 of the renderer-neutral projection. Captions are optional.
//! The selected definitions and assessed occurrence notation remain authoritative.
use super::*;
use std::collections::{BTreeMap, HashMap};

pub const CONTRACT_VERSION: u32 = 1;

/// Optional pack-supplied descriptions for one exact composed profile.
#[derive(Clone, Debug, PartialEq)]
pub struct Presentation {
    pub contract_version: u32,
    pub profile: ProfileDefinition,
    pub types: Vec<TypePresentation>,
}

#[derive(Clone, Debug, PartialEq)]
pub struct TypePresentation {
    pub target: TypeReference,
    pub label: String,
    pub meaning: String,
    /// Optional declared string property for a relationship's instance label.
    pub label_property: Option<String>,
}

#[derive(Debug, PartialEq)]
pub enum ProjectionError {
    UnsupportedVersion(u32),
    ProfileMismatch,
    UnknownType(usize),
    DuplicateType(usize),
    MissingText(usize),
    UnsupportedLabelProperty(usize),
    Definition(Vec<Diagnostic>),
    UnresolvedEntity(ModelEntityReference),
    MissingConstraint(ConstraintReference),
    MissingNotation(NotationReference),
}

/// Available intent only. Exact connection and edit checks use [Authoring::prepare].
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum PaletteAction {
    CreateElement,
    AddMember,
    Connect,
    ReadOnly,
}

#[derive(Debug, PartialEq)]
pub struct PaletteEntry<'a> {
    pub target: TypeReference,
    pub label: String,
    pub meaning: Option<&'a str>,
    pub label_property: Option<&'a str>,
    pub action: PaletteAction,
    /// The effective shape carries owner types or the allowed endpoint pairs.
    pub shape: TypeShape,
    pub fields: Vec<PropertyDefinition>,
    pub constraints: Vec<(ConstraintReference, &'a ConstraintDefinition)>,
}

#[derive(Debug, PartialEq)]
pub enum Links<'a> {
    Element(&'a Container),
    Member(&'a ElementReference),
    Relationship {
        source: &'a ElementReference,
        target: &'a ElementReference,
    },
}

#[derive(Debug, PartialEq)]
pub struct Entity<'a> {
    pub target: ModelEntityReference,
    pub ty: TypeReference,
    pub label: String,
    pub links: Links<'a>,
    pub properties: &'a ModelProperties,
    /// Bound keys and endpoint roles retain exact member IDs and ordering.
    pub groups: Vec<&'a ConstraintInstance>,
}

/// One ordered group on a relationship. Each member reference retains
/// its identity, independent of an element's placement on any particular view.
#[derive(Debug, PartialEq)]
pub struct MemberPort<'a> {
    pub relationship: &'a RelationshipReference,
    pub constraint: &'a ConstraintReference,
    pub role: &'a BoundRole,
}

impl Entity<'_> {
    /// Element keys remain in `groups`. Only relationship roles expose ports.
    pub fn ports(&self) -> impl Iterator<Item = MemberPort<'_>> {
        self.groups.iter().flat_map(move |instance| {
            instance
                .roles
                .iter()
                .filter_map(move |role| match &self.target {
                    ModelEntityReference::Relationship(relationship) => Some(MemberPort {
                        relationship,
                        constraint: &instance.definition,
                        role,
                    }),
                    _ => None,
                })
        })
    }
}

/// Join to the canonical view by the full view and occurrence identity.
/// Deliberately omit the host's resolved theme values.
#[derive(Debug, PartialEq)]
pub struct Appearance<'a> {
    pub binding: &'a OccurrenceNotationBinding,
    pub notation: &'a ValidatedNotation,
    pub allowed_overrides: &'a BTreeMap<PresentationKey, Vec<String>>,
}

#[derive(Debug, PartialEq)]
pub struct Projection<'a> {
    pub contract_version: u32,
    pub profile: &'a ProfileDefinition,
    pub model: &'a ModelId,
    pub revision: &'a ModelRevision,
    pub capabilities: Capabilities,
    pub palette: Vec<PaletteEntry<'a>>,
    pub entities: Vec<Entity<'a>>,
    pub views: &'a [DiagramView],
    pub appearances: Vec<Appearance<'a>>,
    pub indicators: Vec<Indicator<'a>>,
}

impl Presentation {
    fn check(&self, selected: &ComposedProfile) -> Result<(), ProjectionError> {
        if self.contract_version != CONTRACT_VERSION {
            return Err(ProjectionError::UnsupportedVersion(self.contract_version));
        }
        if self.profile != selected.profile {
            return Err(ProjectionError::ProfileMismatch);
        }
        for (i, entry) in self.types.iter().enumerate() {
            let ty = resolve_type_definition(selected, &entry.target)
                .map_err(|_| ProjectionError::UnknownType(i))?;
            if self.types[..i]
                .iter()
                .any(|other| other.target == entry.target)
            {
                return Err(ProjectionError::DuplicateType(i));
            }
            if entry.label.trim().is_empty() || entry.meaning.trim().is_empty() {
                return Err(ProjectionError::MissingText(i));
            }
            if let Some(key) = &entry.label_property
                && (entry.target.kind != TypeKind::Relationship
                    || !ty.properties.iter().any(|p| {
                        p.id == *key
                            && matches!(
                                p.value,
                                ValueDefinition::Scalar {
                                    value_type: ScalarType::String,
                                    ..
                                }
                            )
                    }))
            {
                return Err(ProjectionError::UnsupportedLabelProperty(i));
            }
        }
        Ok(())
    }
}

fn build_palette<'a>(
    selected: &'a ComposedProfile,
    capabilities: Capabilities,
    presentation: Option<&'a Presentation>,
) -> Result<Vec<PaletteEntry<'a>>, ProjectionError> {
    if let Some(p) = presentation {
        p.check(selected)?;
    }
    let caption = |target: &TypeReference| {
        presentation.and_then(|p| p.types.iter().find(|entry| &entry.target == target))
    };
    let mut palette = Vec::new();
    for pack in &selected.packs {
        for base in &pack.types {
            let target = TypeReference {
                pack: pack.pin.clone(),
                kind: base.shape.kind(),
                id: base.id.clone(),
            };
            // Includes additive profile fields and constraints.
            let ty =
                resolve_type_definition(selected, &target).map_err(ProjectionError::Definition)?;
            let action = match target.kind {
                _ if !capabilities.semantic => PaletteAction::ReadOnly,
                TypeKind::Element => PaletteAction::CreateElement,
                TypeKind::Member => PaletteAction::AddMember,
                TypeKind::Relationship => PaletteAction::Connect,
            };
            let mut constraints = vec![];
            for pin in ty.constraints {
                let definition = selected
                    .packs
                    .iter()
                    .find(|p| p.pin == pin.pack)
                    .and_then(|p| p.constraints.iter().find(|d| d.id == pin.id))
                    .ok_or_else(|| ProjectionError::MissingConstraint(pin.clone()))?;
                constraints.push((pin, definition));
            }
            let description = caption(&target);
            palette.push(PaletteEntry {
                label: description.map_or(ty.id, |d| d.label.clone()),
                meaning: description.map(|d| d.meaning.as_str()),
                label_property: description.and_then(|d| d.label_property.as_deref()),
                target,
                action,
                shape: ty.shape,
                fields: ty.properties,
                constraints,
            });
        }
    }

    Ok(palette)
}

fn project_entities<'a, T>(
    snapshot: &'a DocumentSnapshot<T>,
    palette: &[PaletteEntry<'_>],
) -> Result<Vec<Entity<'a>>, ProjectionError> {
    let model = &snapshot.model;
    // Index group bindings once. Emit entities and members in document order.
    let mut groups = HashMap::<_, Vec<_>>::new();
    for binding in &snapshot.constraints {
        groups
            .entry(&binding.subject)
            .or_default()
            .push(&binding.instance);
    }
    let mut entities = Vec::new();
    let mut add = |target: ModelEntityReference,
                   kind,
                   id: &str,
                   name: Option<&str>,
                   links,
                   properties: &'a ModelProperties| {
        // Strict admission already proved one definition for this kind and ID.
        let entry = palette
            .iter()
            .find(|e| e.target.kind == kind && e.target.id == id)
            .ok_or_else(|| ProjectionError::UnresolvedEntity(target.clone()))?;
        let label = name
            .or_else(|| {
                let key = entry.label_property?;
                match properties.get(key) {
                    Some(ModelValue::Scalar(Scalar::String(s))) if !s.trim().is_empty() => {
                        Some(s.as_str())
                    }
                    _ => None,
                }
            })
            .unwrap_or(&entry.label)
            .to_owned();
        let groups = groups.remove(&target).unwrap_or_default();
        entities.push(Entity {
            target,
            ty: entry.target.clone(),
            label,
            links,
            properties,
            groups,
        });
        Ok::<_, ProjectionError>(())
    };
    for e in &model.elements {
        add(
            ModelEntityReference::Element(ElementReference {
                model_id: model.id.clone(),
                id: e.id.clone(),
            }),
            TypeKind::Element,
            &e.type_id,
            Some(&e.name),
            Links::Element(&e.container),
            &e.properties,
        )?;
    }
    for m in &model.members {
        add(
            ModelEntityReference::Member(MemberReference {
                model_id: model.id.clone(),
                id: m.id.clone(),
            }),
            TypeKind::Member,
            &m.type_id,
            Some(&m.name),
            Links::Member(&m.owner),
            &m.properties,
        )?;
    }
    for r in &model.relationships {
        add(
            ModelEntityReference::Relationship(RelationshipReference {
                model_id: model.id.clone(),
                id: r.id.clone(),
            }),
            TypeKind::Relationship,
            &r.type_id,
            None,
            Links::Relationship {
                source: &r.source,
                target: &r.target,
            },
            &r.properties,
        )?;
    }
    Ok(entities)
}

impl<T> Authoring<'_, T> {
    /// Project the same strict checkpoint used to prepare commands. A supplied
    /// but incompatible descriptor fails as a unit. Omitted entries use type IDs.
    ///
    /// ```
    /// use anarchitects_modeling_workbench::{Authoring, projection::{Presentation, ProjectionError}};
    /// fn palette<T>(editor: &Authoring<T>, descriptions: Option<&Presentation>)
    ///     -> Result<Vec<String>, ProjectionError> {
    ///     let scene = editor.project(descriptions)?;
    ///     Ok(scene.palette.into_iter().map(|entry| entry.label).collect())
    /// }
    /// ```
    pub fn project<'a>(
        &'a self,
        presentation: Option<&'a Presentation>,
    ) -> Result<Projection<'a>, ProjectionError> {
        let selected = self.workbench.profile;
        let capabilities = self.workbench.capabilities;
        let palette = build_palette(selected, capabilities, presentation)?;
        let snapshot = self.snapshot();
        let model = &snapshot.model;
        let entities = project_entities(snapshot, &palette)?;
        let mut appearances = Vec::new();
        for (binding, result) in &self.assessment.notation {
            let definition = self
                .workbench
                .context
                .assessment
                .notations
                .iter()
                .find(|d| d.reference == binding.notation)
                .ok_or_else(|| ProjectionError::MissingNotation(binding.notation.clone()))?;
            appearances.push(Appearance {
                binding,
                notation: &result
                    .as_ref()
                    .map_err(|_| ProjectionError::MissingNotation(binding.notation.clone()))?
                    .validated,
                allowed_overrides: &definition.allowed_overrides,
            });
        }
        Ok(Projection {
            contract_version: CONTRACT_VERSION,
            profile: &selected.profile,
            model: &model.id,
            revision: &model.revision,
            capabilities,
            palette,
            entities,
            views: &snapshot.views,
            appearances,
            indicators: indicators(Some(&self.assessment), &[]),
        })
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum FieldAction {
    ReadOnly,
    SetProperty,
}

#[derive(Debug, PartialEq)]
pub struct Field<'a> {
    pub target: &'a ModelEntityReference,
    pub definition: &'a PropertyDefinition,
    pub current: Option<&'a ModelValue>,
    pub action: FieldAction,
}

impl Field<'_> {
    /// Build the exact presence/value guard. Admission remains with the session.
    pub fn edit(&self, value: PropertyState) -> Result<DocumentEdit, Refusal> {
        if self.action == FieldAction::ReadOnly {
            return Err(Refusal::Unavailable(Capabilities {
                semantic: true,
                views: false,
            }));
        }
        Ok(DocumentEdit::SetProperty(PropertyEdit {
            target: self.target.clone(),
            property: self.definition.id.clone(),
            expected: self
                .current
                .cloned()
                .map_or(PropertyState::Absent, PropertyState::Present),
            value,
        }))
    }
}

impl Projection<'_> {
    /// Includes absent optional fields. Nested values are edited as a whole.
    pub fn inspector(&self, target: &ModelEntityReference) -> Result<Vec<Field<'_>>, Refusal> {
        let entity = self
            .entities
            .iter()
            .find(|e| &e.target == target)
            .ok_or(Refusal::MissingTarget)?;
        let entry = self
            .palette
            .iter()
            .find(|p| p.target == entity.ty)
            .ok_or(Refusal::UnsupportedTarget)?;
        let action = if self.capabilities.semantic {
            FieldAction::SetProperty
        } else {
            FieldAction::ReadOnly
        };
        Ok(entry
            .fields
            .iter()
            .map(|definition| Field {
                target: &entity.target,
                definition,
                current: entity.properties.get(&definition.id),
                action,
            })
            .collect())
    }
}

/// A renderer can place the same diagnostic beside a field or an occurrence.
/// Preserve the source location for diagnostics without an entity target.
#[derive(Debug, PartialEq)]
pub struct Indicator<'a> {
    pub code: &'a str,
    pub severity: Severity,
    pub message: &'a str,
    pub target: Option<&'a ModelEntityReference>,
    pub location: Location<'a>,
}

#[derive(Debug, PartialEq)]
pub enum Location<'a> {
    Semantic(&'a ModelLocation),
    View(&'a ViewLocation),
    Notation(&'a NotationLocation),
    Document(&'a DocumentLocation),
    Command {
        id: Option<&'a str>,
        location: &'a EditLocation,
    },
}

/// Project evidence from a checkpoint refusal or a prepared/rejected command
/// separately from the accepted scene. Never attach rejected edits to it.
pub fn indicators<'a>(
    assessment: Option<&'a EditAssessment>,
    commands: &'a [SessionDiagnostic],
) -> Vec<Indicator<'a>> {
    let mut result = Vec::new();
    if let Some(a) = assessment {
        result.extend(a.semantic_diagnostics.iter().map(|d| Indicator {
            code: &d.code,
            severity: d.severity,
            message: &d.message,
            target: d.location.entity.as_ref(),
            location: Location::Semantic(&d.location),
        }));
        result.extend(a.views.iter().map(|d| Indicator {
            code: d.code,
            severity: d.severity,
            message: d.message,
            target: d.semantic_target.as_ref(),
            location: Location::View(&d.location),
        }));
        for (_, notation) in &a.notation {
            if let Err(errors) = notation {
                result.extend(errors.iter().map(|d| Indicator {
                    code: d.code,
                    severity: d.severity,
                    message: d.message,
                    target: d.semantic_target.as_ref(),
                    location: Location::Notation(&d.location),
                }));
            }
        }
        result.extend(a.diagnostics.iter().map(|d| Indicator {
            code: d.code,
            severity: d.severity,
            message: d.message,
            target: None,
            location: Location::Document(&d.location),
        }));
    }
    result.extend(commands.iter().map(|d| Indicator {
        code: &d.code,
        severity: d.severity,
        message: &d.message,
        target: None,
        location: Location::Command {
            id: d.command_id.as_deref(),
            location: &d.location,
        },
    }));
    result
}

mod multiplicity;
pub use multiplicity::*;
