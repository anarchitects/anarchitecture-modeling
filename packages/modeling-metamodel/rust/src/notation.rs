//! Pack-owned occurrence notation and host-supplied theme resolution.
use crate::{
    checks::{blank, exact_version, qualified},
    *,
};
use anarchitects_modeling_core::*;
use std::collections::BTreeMap;

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct NotationReference {
    pub pack: PackReference,
    pub id: String,
    pub version: String,
}
#[derive(Clone, Debug, PartialEq)]
pub struct NotationAccessibility {
    pub label_required: bool,
    pub non_color_cue_required: bool,
    pub minimum_text_contrast: f64,
    pub minimum_graphic_contrast: f64,
}
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct HostTheme {
    pub id: String,
    pub tokens: BTreeMap<String, String>,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord)]
pub enum PresentationKey {
    Shape,
    Icon,
    FillToken,
    StrokeToken,
    TextToken,
    LineStyle,
    SourceMarker,
    TargetMarker,
}
use PresentationKey::*;
const KEYS: [PresentationKey; 8] = [
    Shape,
    Icon,
    FillToken,
    StrokeToken,
    TextToken,
    LineStyle,
    SourceMarker,
    TargetMarker,
];
const TOKENS: [PresentationKey; 3] = [FillToken, StrokeToken, TextToken];
impl PresentationKey {
    pub fn as_str(self) -> &'static str {
        match self {
            Shape => "shape",
            Icon => "icon",
            FillToken => "fillToken",
            StrokeToken => "strokeToken",
            TextToken => "textToken",
            LineStyle => "lineStyle",
            SourceMarker => "sourceMarker",
            TargetMarker => "targetMarker",
        }
    }
    fn slot(self, p: &mut PresentationOverrides) -> &mut Option<String> {
        match self {
            Shape => &mut p.shape,
            Icon => &mut p.icon,
            FillToken => &mut p.fill_token,
            StrokeToken => &mut p.stroke_token,
            TextToken => &mut p.text_token,
            LineStyle => &mut p.line_style,
            SourceMarker => &mut p.source_marker,
            TargetMarker => &mut p.target_marker,
        }
    }
    fn get(self, p: &PresentationOverrides) -> Option<&str> {
        match self {
            Shape => &p.shape,
            Icon => &p.icon,
            FillToken => &p.fill_token,
            StrokeToken => &p.stroke_token,
            TextToken => &p.text_token,
            LineStyle => &p.line_style,
            SourceMarker => &p.source_marker,
            TargetMarker => &p.target_marker,
        }
        .as_deref()
    }
    fn allowed(self, kind: TypeKind) -> bool {
        match self {
            Shape | Icon | FillToken => kind == TypeKind::Element,
            LineStyle | SourceMarker | TargetMarker => kind == TypeKind::Relationship,
            StrokeToken | TextToken => true,
        }
    }
}
#[derive(Clone, Debug, PartialEq)]
pub struct NotationDefinition {
    pub reference: NotationReference,
    pub target_type: TypeReference,
    pub defaults: PresentationOverrides,
    pub allowed_overrides: BTreeMap<PresentationKey, Vec<String>>,
    pub accessibility: NotationAccessibility,
}
/// Diagnostic shared by typed validation and hosts handling an incomplete occurrence input.
pub const INCOMPATIBLE_OCCURRENCE: (&str, &str) = (
    "notation.incompatible-type",
    "Resolve one occurrence in the supplied view, semantic model and exact model profile.",
);
pub struct OccurrenceNotationInput<'a> {
    pub model: &'a ModelDocument,
    pub view: &'a DiagramView,
    pub occurrence: &'a ViewOccurrenceIdentity,
    pub notation: &'a NotationReference,
    pub registry: &'a [NotationDefinition],
    pub composition: &'a ComposedProfile,
}
#[derive(Clone, Debug, PartialEq)]
pub struct NotationLocation {
    pub model_id: ModelId,
    pub view_id: ViewId,
    pub occurrence_id: ViewOccurrenceIdentity,
    pub path: Vec<PathSegment>,
}
#[derive(Clone, Debug, PartialEq)]
pub struct NotationDiagnostic {
    pub code: &'static str,
    pub message: &'static str,
    pub severity: Severity,
    pub notation: NotationReference,
    pub location: NotationLocation,
    pub semantic_target: Option<ModelEntityReference>,
}
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum AccessibilityAssessment {
    PendingHostVerification,
}
#[derive(Clone, Debug, PartialEq)]
pub struct ValidatedNotation {
    pub notation: NotationReference,
    pub appearance: PresentationOverrides,
    pub accessibility: NotationAccessibility,
    pub accessibility_assessment: AccessibilityAssessment,
}
#[derive(Clone, Debug, PartialEq)]
pub struct ResolvedNotation {
    pub validated: ValidatedNotation,
    pub theme_id: String,
    pub token_values: BTreeMap<String, String>,
}

struct Occurrence<'a> {
    target: ModelEntityReference,
    kind: TypeKind,
    overrides: &'a PresentationOverrides,
    label: &'a str,
}
struct Located<'a> {
    collection: &'static str,
    index: Option<usize>,
    occurrence: Option<Occurrence<'a>>,
}
impl<'a> OccurrenceNotationInput<'a> {
    fn locate(&self) -> Located<'a> {
        fn unique<'a>(
            collection: &'static str,
            mut matches: impl Iterator<Item = (usize, Occurrence<'a>)>,
        ) -> Located<'a> {
            let first = matches.next();
            let index = first.as_ref().map(|(i, _)| *i);
            Located {
                collection,
                index,
                occurrence: first.filter(|_| matches.next().is_none()).map(|(_, o)| o),
            }
        }
        match self.occurrence {
            ViewOccurrenceIdentity::Element(id) => unique(
                "elements",
                self.view
                    .elements
                    .iter()
                    .enumerate()
                    .filter(|(_, o)| o.id == *id)
                    .map(|(i, o)| {
                        (
                            i,
                            Occurrence {
                                target: ModelEntityReference::Element(o.target.clone()),
                                kind: TypeKind::Element,
                                overrides: &o.overrides,
                                label: &o.accessibility.label,
                            },
                        )
                    }),
            ),
            ViewOccurrenceIdentity::Connector(id) => unique(
                "connectors",
                self.view
                    .connectors
                    .iter()
                    .enumerate()
                    .filter(|(_, o)| o.id == *id)
                    .map(|(i, o)| {
                        (
                            i,
                            Occurrence {
                                target: ModelEntityReference::Relationship(o.target.clone()),
                                kind: TypeKind::Relationship,
                                overrides: &o.overrides,
                                label: &o.accessibility.label,
                            },
                        )
                    }),
            ),
        }
    }
    fn diagnostic(
        &self,
        located: &Located,
        code: &'static str,
        suffix: &[&str],
        message: &'static str,
    ) -> NotationDiagnostic {
        let mut path = vec![located.collection.into()];
        path.extend(located.index.map(PathSegment::Index));
        path.extend(suffix.iter().map(|s| PathSegment::from(*s)));
        NotationDiagnostic {
            code,
            severity: Severity::Error,
            message,
            notation: self.notation.clone(),
            location: NotationLocation {
                model_id: self.view.model_id.clone(),
                view_id: self.view.id.clone(),
                occurrence_id: self.occurrence.clone(),
                path,
            },
            semantic_target: located.occurrence.as_ref().map(|o| o.target.clone()),
        }
    }
}
pub fn validate_occurrence_notation(
    input: &OccurrenceNotationInput,
) -> Result<ValidatedNotation, Vec<NotationDiagnostic>> {
    let found = input.locate();
    validate(input, &found, &[])
}
pub fn validate_notation_input(
    input: &OccurrenceNotationInput,
    override_keys: &[String],
) -> Result<ValidatedNotation, Vec<NotationDiagnostic>> {
    validate(input, &input.locate(), override_keys)
}
fn validate(
    input: &OccurrenceNotationInput,
    found: &Located,
    override_keys: &[String],
) -> Result<ValidatedNotation, Vec<NotationDiagnostic>> {
    let mut errors = vec![];
    let mut report =
        |code, path: &[&str], msg| errors.push(input.diagnostic(found, code, path, msg));
    let target_model = |o: &Occurrence| match &o.target {
        ModelEntityReference::Element(r) => r.model_id == input.model.id,
        ModelEntityReference::Relationship(r) => r.model_id == input.model.id,
        _ => false,
    };
    let Some(o) = found.occurrence.as_ref().filter(|o| {
        target_model(o)
            && input.view.model_id == input.model.id
            && input.model.profile == input.composition.profile.identity
    }) else {
        report(
            INCOMPATIBLE_OCCURRENCE.0,
            &["target"],
            INCOMPATIBLE_OCCURRENCE.1,
        );
        return Err(errors);
    };
    let pin = input.notation;
    let selected = input
        .composition
        .packs
        .iter()
        .filter(|p| p.pin == pin.pack)
        .count();
    let defs: Vec<_> = input
        .registry
        .iter()
        .filter(|d| d.reference == *pin)
        .collect();
    if selected != 1 || defs.len() != 1 {
        report(
            if selected > 1 || defs.len() > 1 {
                "notation.duplicate-definition"
            } else {
                "notation.missing-definition"
            },
            &["notation"],
            "Register one exact notation version owned by one selected pack; no fallback is used.",
        );
        return Err(errors);
    }
    let def = defs[0];
    let exact = |types: Vec<&str>| matches!(types.as_slice(),[id] if *id==def.target_type.id);
    let matches = match &o.target {
        ModelEntityReference::Element(r) => exact(
            input
                .model
                .elements
                .iter()
                .filter(|e| e.id == r.id)
                .map(|e| e.type_id.as_str())
                .collect(),
        ),
        ModelEntityReference::Relationship(r) => exact(
            input
                .model
                .relationships
                .iter()
                .filter(|e| e.id == r.id)
                .map(|e| e.type_id.as_str())
                .collect(),
        ),
        _ => false,
    };
    if !matches
        || def.target_type.pack != pin.pack
        || o.kind != def.target_type.kind
        || resolve_type_definition(input.composition, &def.target_type).is_err()
    {
        report(
            "notation.incompatible-type",
            &["target"],
            "Use notation owned by the defining pack for this exact semantic type and kind.",
        );
    }
    if !exact_version(&pin.version) || !qualified(&pin.id) {
        report(
            "notation.invalid-definition",
            &["notation"],
            "Pin a concrete notation version and namespaced ID.",
        );
    }
    for key in KEYS {
        if key
            .get(&def.defaults)
            .is_some_and(|s| !key.allowed(o.kind) || blank(s))
        {
            report(
                "notation.invalid-definition",
                &["notation", "defaults", key.as_str()],
                "Provide a nonblank presentation identifier allowed for this occurrence kind.",
            );
        }
    }
    for (key, values) in &def.allowed_overrides {
        if !key.allowed(o.kind) || values.iter().any(|s| blank(s)) {
            report(
                "notation.invalid-definition",
                &["notation", "allowedOverrides", key.as_str()],
                "Declare only nonblank allowed values for presentation keys of this occurrence kind.",
            );
        }
    }
    let mut appearance = def.defaults.clone();
    let names = if override_keys.is_empty() {
        KEYS.iter()
            .filter(|k| k.get(o.overrides).is_some())
            .map(|k| k.as_str())
            .collect()
    } else {
        override_keys.iter().map(String::as_str).collect::<Vec<_>>()
    };
    for name in names {
        let Some(key) = KEYS.into_iter().find(|k| k.as_str() == name) else {
            report(
                "notation.forbidden-override",
                &["overrides", name],
                "Remove this override or choose a value explicitly permitted by the pinned notation.",
            );
            continue;
        };
        if let Some(value) = key.get(o.overrides) {
            if !key.allowed(o.kind)
                || !def
                    .allowed_overrides
                    .get(&key)
                    .is_some_and(|values| values.iter().any(|s| s == value))
            {
                report(
                    "notation.forbidden-override",
                    &["overrides", key.as_str()],
                    "Remove this override or choose a value explicitly permitted by the pinned notation.",
                );
            }
            *key.slot(&mut appearance) = Some(value.into());
        }
    }
    for key in TOKENS {
        if key.allowed(o.kind) && key.get(&def.defaults).is_none_or(blank) {
            report(
                "notation.invalid-definition",
                &["notation", "defaults", key.as_str()],
                "Declare a default theme token; overrides cannot repair an incomplete notation.",
            );
        }
    }
    let access = &def.accessibility;
    if !access.label_required
        || !access.non_color_cue_required
        || !(1.0..=21.0).contains(&access.minimum_text_contrast)
        || !(1.0..=21.0).contains(&access.minimum_graphic_contrast)
    {
        report(
            "notation.invalid-definition",
            &["notation", "accessibility"],
            "Require text labels, non-color cues and finite contrast ratios between 1 and 21.",
        );
    }
    let cues: &[_] = if o.kind == TypeKind::Element {
        &[Shape, Icon]
    } else {
        &[LineStyle, SourceMarker, TargetMarker]
    };
    let has_cue = |appearance: &PresentationOverrides| {
        cues.iter()
            .any(|key| key.get(appearance).is_some_and(|s| !blank(s)))
    };
    if !has_cue(&def.defaults) {
        report(
            "notation.invalid-definition",
            &["notation", "defaults"],
            "Declare a default non-color cue for this occurrence kind.",
        );
    }
    if blank(o.label) || !has_cue(&appearance) {
        report(
            "notation.missing-accessibility",
            &["accessibility"],
            "Provide an accessible label and a notation-defined non-color cue.",
        );
    }
    if !errors.is_empty() {
        return Err(errors);
    }
    Ok(ValidatedNotation {
        notation: pin.clone(),
        appearance,
        accessibility: access.clone(),
        accessibility_assessment: AccessibilityAssessment::PendingHostVerification,
    })
}

pub fn resolve_occurrence_notation(
    input: &OccurrenceNotationInput,
    theme: &HostTheme,
) -> Result<ResolvedNotation, Vec<NotationDiagnostic>> {
    resolve_notation_input(input, theme, &[])
}
pub fn resolve_notation_input(
    input: &OccurrenceNotationInput,
    theme: &HostTheme,
    override_keys: &[String],
) -> Result<ResolvedNotation, Vec<NotationDiagnostic>> {
    let found = input.locate();
    let validated = validate(input, &found, override_keys)?;
    let mut errors = vec![];
    let mut token_values = BTreeMap::new();
    if blank(&theme.id) {
        errors.push(input.diagnostic(
            &found,
            "notation.missing-theme-token",
            &["theme"],
            "Supply a named host theme.",
        ));
    }
    for key in TOKENS {
        if let Some(token) = key.get(&validated.appearance) {
            if let Some(value) = theme.tokens.get(token).filter(|s| !blank(s)) {
                token_values.insert(token.to_owned(), value.clone());
            } else {
                errors.push(input.diagnostic(
                    &found,
                    "notation.missing-theme-token",
                    &["theme", token],
                    "Define this token in the host theme or select a supported override.",
                ));
            }
        }
    }
    if !errors.is_empty() {
        return Err(errors);
    }
    Ok(ResolvedNotation {
        validated,
        theme_id: theme.id.clone(),
        token_values,
    })
}
