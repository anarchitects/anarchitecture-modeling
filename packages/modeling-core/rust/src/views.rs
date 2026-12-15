use crate::{
    ConnectorOccurrenceId, ElementOccurrenceId, ElementReference, ModelDocument,
    ModelEntityReference, ModelId, PathSegment, RelationshipReference, Severity, ViewId,
    identity::blank,
    validation::{ModelIndex, index_by_id},
};
use std::collections::HashSet;

#[derive(Clone, Debug, Eq, PartialEq)]
pub struct ViewReference {
    pub model_id: ModelId,
    pub id: ViewId,
}

#[derive(Clone, Debug, Eq, PartialEq)]
pub struct ElementOccurrenceReference {
    pub view: ViewReference,
    pub id: ElementOccurrenceId,
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct ViewPoint {
    pub x: f64,
    pub y: f64,
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct ViewBounds {
    pub x: f64,
    pub y: f64,
    pub width: f64,
    pub height: f64,
}

#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct PresentationOverrides {
    pub shape: Option<String>,
    pub icon: Option<String>,
    pub fill_token: Option<String>,
    pub stroke_token: Option<String>,
    pub text_token: Option<String>,
    pub line_style: Option<String>,
    pub source_marker: Option<String>,
    pub target_marker: Option<String>,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct OccurrenceAccessibility {
    pub label: String,
    pub description: Option<String>,
}

#[derive(Clone, Debug, PartialEq)]
pub struct ElementOccurrence {
    pub id: ElementOccurrenceId,
    pub target: ElementReference,
    pub bounds: ViewBounds,
    pub overrides: PresentationOverrides,
    pub accessibility: OccurrenceAccessibility,
}

#[derive(Clone, Debug, PartialEq)]
pub struct ConnectorOccurrence {
    pub id: ConnectorOccurrenceId,
    pub target: RelationshipReference,
    pub source: ElementOccurrenceReference,
    pub destination: ElementOccurrenceReference,
    pub waypoints: Vec<ViewPoint>,
    pub overrides: PresentationOverrides,
    pub accessibility: OccurrenceAccessibility,
}

/// A borrowed occurrence, discriminated by its role in the view.
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum ViewOccurrence<'a> {
    Element(&'a ElementOccurrence),
    Connector(&'a ConnectorOccurrence),
}

#[derive(Clone, Debug, PartialEq)]
pub struct DiagramView {
    pub id: ViewId,
    pub model_id: ModelId,
    pub name: String,
    pub elements: Vec<ElementOccurrence>,
    pub connectors: Vec<ConnectorOccurrence>,
}

#[derive(Clone, Debug, Eq, PartialEq)]
pub enum ViewOccurrenceIdentity {
    Element(ElementOccurrenceId),
    Connector(ConnectorOccurrenceId),
}

#[derive(Clone, Debug, Eq, PartialEq)]
pub struct ViewLocation {
    pub model_id: ModelId,
    pub view_id: ViewId,
    pub view_index: usize,
    pub occurrence_id: Option<ViewOccurrenceIdentity>,
    pub path: Vec<PathSegment>,
}

#[derive(Clone, Debug, Eq, PartialEq)]
pub struct ViewDiagnostic {
    pub code: &'static str,
    pub severity: Severity,
    pub message: &'static str,
    pub location: ViewLocation,
    pub semantic_target: Option<ModelEntityReference>,
}

pub fn validate_views(model: &ModelDocument, views: &[DiagramView]) -> Vec<ViewDiagnostic> {
    let index = ModelIndex::new(model);
    let mut diagnostics = Vec::new();
    let mut view_ids = HashSet::new();
    for (view_index, view) in views.iter().enumerate() {
        let mut report = |code, message, path, occurrence_id, semantic_target| {
            diagnostics.push(ViewDiagnostic {
                code,
                message,
                severity: Severity::Error,
                semantic_target,
                location: ViewLocation {
                    model_id: view.model_id.clone(),
                    view_id: view.id.clone(),
                    view_index,
                    occurrence_id,
                    path,
                },
            });
        };
        if !view_ids.insert(&view.id) {
            report(
                "view.duplicate-id",
                "Assign a unique view ID within this model.",
                vec!["id".into()],
                None,
                None,
            );
        }
        if view.model_id != model.id {
            report(
                "view.foreign-model",
                "Supply the semantic model referenced by this view.",
                vec!["modelId".into()],
                None,
                None,
            );
        }
        let occurrences = index_by_id(&view.elements, |e| &e.id);
        // Finish each occurrence's diagnostics before inspecting the next occurrence.
        let mut element_ids = HashSet::new();
        let mut connector_ids = HashSet::new();
        let elements = view
            .elements
            .iter()
            .enumerate()
            .map(|(i, e)| (i, ViewOccurrence::Element(e)));
        let connectors = view
            .connectors
            .iter()
            .enumerate()
            .map(|(i, c)| (i, ViewOccurrence::Connector(c)));
        for (i, occurrence) in elements.chain(connectors) {
            let (collection, id, target, label, duplicate, scope, unique) = match &occurrence {
                ViewOccurrence::Element(e) => (
                    "elements",
                    ViewOccurrenceIdentity::Element(e.id.clone()),
                    ModelEntityReference::Element(e.target.clone()),
                    &e.accessibility.label,
                    !element_ids.insert(&e.id),
                    &e.target.model_id,
                    index.elements.get(&e.target.id).map(Option::is_some),
                ),
                ViewOccurrence::Connector(c) => (
                    "connectors",
                    ViewOccurrenceIdentity::Connector(c.id.clone()),
                    ModelEntityReference::Relationship(c.target.clone()),
                    &c.accessibility.label,
                    !connector_ids.insert(&c.id),
                    &c.target.model_id,
                    index.relationships.get(&c.target.id).map(Option::is_some),
                ),
            };
            let mut error = |code, message, suffix: &[PathSegment]| {
                let mut path = vec![collection.into(), i.into()];
                path.extend_from_slice(suffix);
                report(code, message, path, Some(id.clone()), Some(target.clone()));
            };
            if duplicate {
                error(
                    "view.duplicate-id",
                    "Assign a unique occurrence ID within this view and kind.",
                    &["id".into()],
                );
            }
            if blank(label) {
                error(
                    "view.missing-accessible-label",
                    "Provide a nonblank accessible text label.",
                    &["accessibility".into(), "label".into()],
                );
            }
            if scope != &model.id {
                error(
                    "view.foreign-model",
                    "Reference a semantic target in this model.",
                    &["target".into()],
                );
            } else if unique != Some(true) {
                error(
                    if unique.is_some() {
                        "view.ambiguous-semantic-target"
                    } else {
                        "view.missing-semantic-target"
                    },
                    "Restore one semantic target or explicitly retarget/remove the occurrence.",
                    &["target".into()],
                );
            }
            match occurrence {
                ViewOccurrence::Element(e) => {
                    let b = e.bounds;
                    if ![b.x, b.y, b.width, b.height].iter().all(|v| v.is_finite())
                        || b.width <= 0.0
                        || b.height <= 0.0
                    {
                        error(
                            "view.invalid-geometry",
                            "Use finite coordinates and positive finite width/height.",
                            &["bounds".into()],
                        );
                    }
                }
                ViewOccurrence::Connector(c) => {
                    for (n, p) in c.waypoints.iter().enumerate() {
                        if !p.x.is_finite() || !p.y.is_finite() {
                            error(
                                "view.invalid-geometry",
                                "Use finite waypoint coordinates.",
                                &["waypoints".into(), n.into()],
                            );
                        }
                    }
                    let relation = index
                        .relationships
                        .get(&c.target.id)
                        .copied()
                        .flatten()
                        .filter(|_| c.target.model_id == model.id);
                    for (name, endpoint, expected) in [
                        ("source", &c.source, relation.map(|r| &r.source)),
                        ("destination", &c.destination, relation.map(|r| &r.target)),
                    ] {
                        let found = occurrences
                            .get(&endpoint.id)
                            .copied()
                            .flatten()
                            .filter(|_| {
                                endpoint.view.model_id == view.model_id
                                    && endpoint.view.id == view.id
                            });
                        match found {
                            None => error(
                                "view.invalid-endpoint",
                                "Select exactly one element occurrence in this same view.",
                                &[name.into()],
                            ),
                            Some(e) if expected.is_some_and(|r| r != &e.target) => error(
                                "view.endpoint-mismatch",
                                "Select an occurrence of the corresponding semantic relation endpoint; layout cannot reverse or retarget the relation.",
                                &[name.into()],
                            ),
                            _ => (),
                        }
                    }
                }
            }
        }
    }
    diagnostics
}
