//! Pure preparation of authored document edits. All guards address the original
//! checkpoint. Only a completely assessed transaction can produce a candidate.
use crate::guards::same_number;
use crate::*;
use anarchitects_modeling_core::*;

mod deletion;
mod prepare;
mod session;
pub use session::*;
mod stage;
mod view;
pub use deletion::{
    DeletionCoverage, DeletionDependent, DeletionImpact, DeletionInspection, DeletionReviewIssue,
    ReviewPosition, inspect_document_deletion, inspect_document_deletions, review_deletion,
};
pub use prepare::{
    DocumentEditScope, prepare_document_edits, prepare_semantic_command, prepare_view_command,
};

#[derive(Clone, Debug, PartialEq)]
pub enum RecordEdit<T> {
    Create(T),
    Replace { expected: T, value: T },
    Remove(T),
}
impl<T: Clone> RecordEdit<T> {
    fn inverse(&self) -> Self {
        match self {
            Self::Create(v) => Self::Remove(v.clone()),
            Self::Remove(v) => Self::Create(v.clone()),
            Self::Replace { expected, value } => Self::Replace {
                expected: value.clone(),
                value: expected.clone(),
            },
        }
    }
    fn basis(&self) -> &T {
        match self {
            Self::Create(v) | Self::Remove(v) | Self::Replace { expected: v, .. } => v,
        }
    }
}

#[derive(Clone, Debug)]
pub enum DocumentEntity {
    Element(ModelElement),
    Member(ModelMember),
    Relationship(ModelRelationship),
}
impl PartialEq for DocumentEntity {
    fn eq(&self, other: &Self) -> bool {
        use crate::guards::{same_member, same_properties};
        match (self, other) {
            (Self::Element(a), Self::Element(b)) => {
                a.id == b.id
                    && a.type_id == b.type_id
                    && a.name == b.name
                    && a.container == b.container
                    && same_properties(&a.properties, &b.properties)
            }
            (Self::Member(a), Self::Member(b)) => same_member(a, b),
            (Self::Relationship(a), Self::Relationship(b)) => {
                a.id == b.id
                    && a.type_id == b.type_id
                    && a.source == b.source
                    && a.target == b.target
                    && same_properties(&a.properties, &b.properties)
            }
            _ => false,
        }
    }
}
impl DocumentEntity {
    fn reference(&self, model: &ModelId) -> ModelEntityReference {
        match self {
            Self::Element(e) => ModelEntityReference::Element(ElementReference {
                model_id: model.clone(),
                id: e.id.clone(),
            }),
            Self::Member(m) => ModelEntityReference::Member(MemberReference {
                model_id: model.clone(),
                id: m.id.clone(),
            }),
            Self::Relationship(r) => ModelEntityReference::Relationship(RelationshipReference {
                model_id: model.clone(),
                id: r.id.clone(),
            }),
        }
    }
}
#[derive(Clone, Debug)]
pub struct PropertyEdit {
    pub target: ModelEntityReference,
    pub property: String,
    pub expected: PropertyState,
    pub value: PropertyState,
}
impl PartialEq for PropertyEdit {
    fn eq(&self, other: &Self) -> bool {
        use crate::guards::same_property_state;
        self.target == other.target
            && self.property == other.property
            && same_property_state(&self.expected, &other.expected)
            && same_property_state(&self.value, &other.value)
    }
}
#[derive(Clone, Debug)]
pub enum DocumentOccurrence {
    Element(Box<ElementOccurrence>),
    Connector(Box<ConnectorOccurrence>),
}
impl From<ElementOccurrence> for DocumentOccurrence {
    fn from(value: ElementOccurrence) -> Self {
        Self::Element(Box::new(value))
    }
}
impl From<ConnectorOccurrence> for DocumentOccurrence {
    fn from(value: ConnectorOccurrence) -> Self {
        Self::Connector(Box::new(value))
    }
}
impl DocumentOccurrence {
    fn identity(&self) -> ViewOccurrenceIdentity {
        match self {
            Self::Element(o) => ViewOccurrenceIdentity::Element(o.id.clone()),
            Self::Connector(o) => ViewOccurrenceIdentity::Connector(o.id.clone()),
        }
    }
    fn target(&self) -> ModelEntityReference {
        match self {
            Self::Element(o) => ModelEntityReference::Element(o.target.clone()),
            Self::Connector(o) => ModelEntityReference::Relationship(o.target.clone()),
        }
    }
}
fn same_element(a: &ElementOccurrence, b: &ElementOccurrence) -> bool {
    a.id == b.id
        && a.target == b.target
        && a.overrides == b.overrides
        && a.accessibility == b.accessibility
        && [
            (a.bounds.x, b.bounds.x),
            (a.bounds.y, b.bounds.y),
            (a.bounds.width, b.bounds.width),
            (a.bounds.height, b.bounds.height),
        ]
        .into_iter()
        .all(|(x, y)| same_number(x, y))
}
fn same_connector(a: &ConnectorOccurrence, b: &ConnectorOccurrence) -> bool {
    a.id == b.id
        && a.target == b.target
        && a.source == b.source
        && a.destination == b.destination
        && a.overrides == b.overrides
        && a.accessibility == b.accessibility
        && a.waypoints.len() == b.waypoints.len()
        && a.waypoints
            .iter()
            .zip(&b.waypoints)
            .all(|(p, q)| same_number(p.x, q.x) && same_number(p.y, q.y))
}
impl PartialEq for DocumentOccurrence {
    fn eq(&self, other: &Self) -> bool {
        match (self, other) {
            (Self::Element(a), Self::Element(b)) => same_element(a, b),
            (Self::Connector(a), Self::Connector(b)) => same_connector(a, b),
            _ => false,
        }
    }
}
#[derive(Clone, Debug)]
pub struct BoundView {
    pub view: DiagramView,
    pub bindings: Vec<OccurrenceNotationBinding>,
}
impl PartialEq for BoundView {
    fn eq(&self, other: &Self) -> bool {
        let (a, b) = (&self.view, &other.view);
        self.bindings == other.bindings
            && a.id == b.id
            && a.model_id == b.model_id
            && a.name == b.name
            && a.elements.len() == b.elements.len()
            && a.elements
                .iter()
                .zip(&b.elements)
                .all(|(a, b)| same_element(a, b))
            && a.connectors.len() == b.connectors.len()
            && a.connectors
                .iter()
                .zip(&b.connectors)
                .all(|(a, b)| same_connector(a, b))
    }
}
impl BoundView {
    fn reference(&self) -> ViewReference {
        ViewReference {
            model_id: self.view.model_id.clone(),
            id: self.view.id.clone(),
        }
    }
}
#[derive(Clone, Debug, PartialEq)]
pub enum OccurrenceEdit {
    Add {
        value: DocumentOccurrence,
        notation: NotationReference,
    },
    Replace {
        expected: DocumentOccurrence,
        value: DocumentOccurrence,
    },
    Remove {
        expected: DocumentOccurrence,
        notation: NotationReference,
    },
}
impl OccurrenceEdit {
    fn basis(&self) -> &DocumentOccurrence {
        match self {
            Self::Add { value, .. } => value,
            Self::Replace { expected, .. } | Self::Remove { expected, .. } => expected,
        }
    }
    fn inverse(&self) -> Self {
        match self {
            Self::Add { value, notation } => Self::Remove {
                expected: value.clone(),
                notation: notation.clone(),
            },
            Self::Remove { expected, notation } => Self::Add {
                value: expected.clone(),
                notation: notation.clone(),
            },
            Self::Replace { expected, value } => Self::Replace {
                expected: value.clone(),
                value: expected.clone(),
            },
        }
    }
}
#[derive(Clone, Debug, PartialEq)]
pub enum DocumentEdit {
    Entity(RecordEdit<DocumentEntity>),
    Rename {
        target: PropertySubject,
        expected: String,
        value: String,
    },
    SetProperty(PropertyEdit),
    Constraint(RecordEdit<ConstraintBinding>),
    CreateView(BoundView),
    RemoveView(BoundView),
    RenameView {
        view: ViewReference,
        expected: String,
        value: String,
    },
    Occurrence {
        view: ViewReference,
        edit: OccurrenceEdit,
    },
}
impl DocumentEdit {
    fn inverse(&self) -> Self {
        match self {
            Self::Entity(edit) => Self::Entity(edit.inverse()),
            Self::Constraint(edit) => Self::Constraint(edit.inverse()),
            Self::Rename {
                target,
                expected,
                value,
            } => Self::Rename {
                target: target.clone(),
                expected: value.clone(),
                value: expected.clone(),
            },
            Self::SetProperty(p) => Self::SetProperty(PropertyEdit {
                expected: p.value.clone(),
                value: p.expected.clone(),
                ..p.clone()
            }),
            Self::CreateView(v) => Self::RemoveView(v.clone()),
            Self::RemoveView(v) => Self::CreateView(v.clone()),
            Self::RenameView {
                view,
                expected,
                value,
            } => Self::RenameView {
                view: view.clone(),
                expected: value.clone(),
                value: expected.clone(),
            },
            Self::Occurrence { view, edit } => Self::Occurrence {
                view: view.clone(),
                edit: edit.inverse(),
            },
        }
    }
}
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum EditSection {
    Model,
    Profile,
    Extensions,
    Applied,
    Constraints,
    Views,
    NotationBindings,
    Baselines,
    Command,
}
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct EditLocation {
    pub model_id: ModelId,
    pub section: EditSection,
    pub path: Vec<PathSegment>,
    pub view: Option<ViewReference>,
    pub occurrence: Option<ViewOccurrenceIdentity>,
}
impl EditLocation {
    fn new(model: &ModelId, section: EditSection, path: Vec<PathSegment>) -> Self {
        Self {
            model_id: model.clone(),
            section,
            path,
            view: None,
            occurrence: None,
        }
    }
    fn child(&self, key: impl Into<PathSegment>) -> Self {
        let mut loc = self.clone();
        loc.path.push(key.into());
        loc
    }
}
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct ReviewedDependent {
    pub location: EditLocation,
    pub resolved_by: Vec<usize>,
}
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct DeletionReview {
    pub operation_index: usize,
    pub dependents: Vec<ReviewedDependent>,
}
#[derive(Clone, Debug, PartialEq)]
pub struct EditCommand {
    pub id: String,
    pub model_id: ModelId,
    pub expected_revision: ModelRevision,
    pub next_revision: ModelRevision,
    pub actor: String,
    pub source: ChangeSource,
    pub edits: Vec<DocumentEdit>,
    pub deletion_reviews: Vec<DeletionReview>,
}
#[derive(Clone, Debug, PartialEq)]
pub struct EditReceipt {
    pub command: EditCommand,
    pub before_revision: ModelRevision,
    pub after_revision: ModelRevision,
    pub inverse: Option<Vec<DocumentEdit>>,
}
#[derive(Clone, Debug, PartialEq)]
pub struct EditCheckpoint<T, R = EditReceipt> {
    pub snapshot: DocumentSnapshot<T>,
    pub commands: Vec<R>,
    pub applied: Vec<AppliedChangeRecord>,
    pub baselines: Vec<GeneratedBaseline>,
}
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct EditDiagnostic {
    pub command_id: String,
    pub code: &'static str,
    pub severity: Severity,
    pub message: &'static str,
    pub location: EditLocation,
}
/// Owned assessment evidence can outlive a rejected private candidate. Extension
/// registrations correspond in order to the original opaque envelopes.
#[derive(Debug, PartialEq)]
pub struct EditAssessment {
    pub status: AssessmentStatus,
    pub lifecycle: LifecycleStatus,
    pub semantic_status: AssessmentStatus,
    pub structure: StructureStatus,
    pub semantics: SemanticCoverage,
    pub semantic_diagnostics: Vec<ValidationDiagnostic>,
    pub external_references: Vec<ExternalReferenceResult>,
    pub extensions: Vec<Registration>,
    pub views: Vec<ViewDiagnostic>,
    pub notation: Vec<(
        OccurrenceNotationBinding,
        Result<ResolvedNotation, Vec<NotationDiagnostic>>,
    )>,
    pub diagnostics: Vec<DocumentDiagnostic>,
}
#[derive(Debug, PartialEq)]
pub enum PrepareEditResult<T, R = EditReceipt> {
    Prepared {
        expected_revision: ModelRevision,
        candidate: Box<EditCheckpoint<T, R>>,
        assessment: EditAssessment,
    },
    Replayed {
        receipt: R,
    },
    Rejected {
        diagnostics: Vec<EditDiagnostic>,
        assessment: Option<EditAssessment>,
    },
}
