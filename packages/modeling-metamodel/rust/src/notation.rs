//! Pack-owned notation registries, occurrence validation and host-supplied theme resolution.
use crate::{
    checks::{blank, exact_version, qualified},
    *,
};
use anarchitects_modeling_core::*;
use std::collections::{BTreeMap, HashSet};

#[derive(Clone, Debug, PartialEq, Eq, Hash)]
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

/// A configuration error located in the supplied registry, independent of any view.
#[derive(Clone, Debug, PartialEq)]
pub struct NotationRegistryDiagnostic {
    pub code: &'static str,
    pub message: &'static str,
    pub severity: Severity,
    pub notation: NotationReference,
    /// Path into the supplied registry or theme, with zero-based array indices.
    pub path: Vec<PathSegment>,
}

fn compatible_type(def: &NotationDefinition, composition: &ComposedProfile) -> bool {
    def.target_type.pack == def.reference.pack
        && def.target_type.kind != TypeKind::Member
        && resolve_type_definition(composition, &def.target_type).is_ok()
}

fn has_cue(kind: TypeKind, appearance: &PresentationOverrides) -> bool {
    let cues: &[_] = match kind {
        TypeKind::Element => &[Shape, Icon],
        TypeKind::Relationship => &[LineStyle, SourceMarker, TargetMarker],
        TypeKind::Member => return false,
    };
    cues.iter()
        .any(|key| key.get(appearance).is_some_and(|s| !blank(s)))
}

// Keep the two phases separate so occurrence diagnostics still bracket override checks.
fn check_defaults(
    def: &NotationDefinition,
    kind: TypeKind,
    report: &mut impl FnMut(&[&str], &'static str),
) {
    let pin = &def.reference;
    let fields = [
        ("id", qualified(&pin.id)),
        ("version", exact_version(&pin.version)),
    ];
    if let Some((field, _)) = fields.into_iter().find(|(_, valid)| !valid) {
        report(
            &["reference", field],
            "Pin a concrete notation version and namespaced ID.",
        );
    }
    for key in KEYS {
        if key
            .get(&def.defaults)
            .is_some_and(|s| !key.allowed(kind) || blank(s))
        {
            report(
                &["defaults", key.as_str()],
                "Provide a nonblank presentation identifier allowed for this occurrence kind.",
            );
        }
    }
    for (key, values) in &def.allowed_overrides {
        if !key.allowed(kind) || values.iter().any(|s| blank(s)) {
            report(
                &["allowedOverrides", key.as_str()],
                "Declare only nonblank allowed values for presentation keys of this occurrence kind.",
            );
        }
    }
}

fn check_requirements(
    def: &NotationDefinition,
    kind: TypeKind,
    report: &mut impl FnMut(&[&str], &'static str),
) {
    for key in TOKENS {
        if key.allowed(kind) && key.get(&def.defaults).is_none_or(blank) {
            report(
                &["defaults", key.as_str()],
                "Declare a default theme token; overrides cannot repair an incomplete notation.",
            );
        }
    }
    let access = &def.accessibility;
    let requirements = [
        ("labelRequired", access.label_required),
        ("nonColorCueRequired", access.non_color_cue_required),
        (
            "minimumTextContrast",
            (1.0..=21.0).contains(&access.minimum_text_contrast),
        ),
        (
            "minimumGraphicContrast",
            (1.0..=21.0).contains(&access.minimum_graphic_contrast),
        ),
    ];
    if let Some((field, _)) = requirements.into_iter().find(|(_, valid)| !valid) {
        report(
            &["accessibility", field],
            "Require text labels, non-color cues and finite contrast ratios between 1 and 21.",
        );
    }
    if !has_cue(kind, &def.defaults) {
        report(
            &["defaults"],
            "Declare a default non-color cue for this occurrence kind.",
        );
    }
}

fn theme_value<'a>(theme: &'a HostTheme, token: &str) -> Option<&'a String> {
    theme.tokens.get(token).filter(|s| !blank(s))
}

fn check_theme(
    def: &NotationDefinition,
    index: usize,
    theme: &HostTheme,
    errors: &mut Vec<NotationRegistryDiagnostic>,
) {
    let mut missing = |path, message| {
        errors.push(NotationRegistryDiagnostic {
            code: "notation.missing-theme-token",
            message,
            severity: Severity::Error,
            notation: def.reference.clone(),
            path,
        });
    };
    if blank(&theme.id) {
        missing(
            vec!["theme".into(), "id".into()],
            "Supply a named host theme.",
        );
    }
    for key in TOKENS {
        if let Some(token) = key.get(&def.defaults)
            && theme_value(theme, token).is_none()
        {
            missing(
                vec![
                    "registry".into(),
                    index.into(),
                    "defaults".into(),
                    key.as_str().into(),
                ],
                "Define this default token in the host theme.",
            );
        }
        if let Some(values) = def.allowed_overrides.get(&key) {
            for (i, token) in values.iter().enumerate() {
                if theme_value(theme, token).is_none() {
                    missing(
                        vec![
                            "registry".into(),
                            index.into(),
                            "allowedOverrides".into(),
                            key.as_str().into(),
                            i.into(),
                        ],
                        "Define this allowed override token in the host theme.",
                    );
                }
            }
        }
    }
}

/// Check every definition against a successfully composed profile, even if unused.
/// Pass an empty slice for an absent registry. With a theme, check all default
/// and permitted override tokens. Labels, applied overrides and rendered contrast
/// still need occurrence validation and renderer verification.
pub fn validate_notation_registry(
    composition: &ComposedProfile,
    registry: &[NotationDefinition],
    theme: Option<&HostTheme>,
) -> Result<(), Vec<NotationRegistryDiagnostic>> {
    let mut seen = HashSet::new();
    let mut errors = Vec::new();
    for (index, def) in registry.iter().enumerate() {
        let pin = &def.reference;
        let mut report = |code, suffix: &[&str], message| {
            let mut path = vec!["registry".into(), index.into()];
            path.extend(suffix.iter().map(|s| PathSegment::from(*s)));
            errors.push(NotationRegistryDiagnostic {
                code,
                message,
                severity: Severity::Error,
                notation: pin.clone(),
                path,
            });
        };
        if !seen.insert(pin) {
            report(
                "notation.duplicate-definition",
                &["reference"],
                "Register each exact notation reference once.",
            );
        }
        let owners = composition
            .packs
            .iter()
            .filter(|p| p.pin == pin.pack)
            .count();
        if owners != 1
            || !composition
                .profile
                .selections
                .iter()
                .any(|s| s.pack == pin.pack)
        {
            report(
                if owners > 1 {
                    "notation.duplicate-definition"
                } else {
                    "notation.missing-definition"
                },
                &["reference", "pack"],
                "Select exactly one owning pack at the pinned version.",
            );
        } else if !compatible_type(def, composition) {
            report(
                "notation.incompatible-type",
                &["type"],
                "Use an element or relationship defined by the exact owning pack.",
            );
        }
        let kind = def.target_type.kind;
        if kind == TypeKind::Member {
            // Members have no occurrence kind against which to check presentation.
            continue;
        }
        let mut invalid =
            |path: &[&str], message| report("notation.invalid-definition", path, message);
        check_defaults(def, kind, &mut invalid);
        check_requirements(def, kind, &mut invalid);
        if let Some(theme) = theme {
            check_theme(def, index, theme, &mut errors);
        }
    }
    if errors.is_empty() {
        Ok(())
    } else {
        Err(errors)
    }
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
// Occurrence diagnostics address the binding and retain the original grouped
// pin and accessibility paths. Registry diagnostics point into the definition.
fn occurrence_path<'a>(field: &[&'a str]) -> Vec<&'a str> {
    match field {
        ["reference", _] => vec!["notation"],
        ["accessibility", _] => vec!["notation", "accessibility"],
        _ => std::iter::once("notation")
            .chain(field.iter().copied())
            .collect(),
    }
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
    if !matches || o.kind != def.target_type.kind || !compatible_type(def, input.composition) {
        report(
            "notation.incompatible-type",
            &["target"],
            "Use notation owned by the defining pack for this exact semantic type and kind.",
        );
    }
    check_defaults(def, o.kind, &mut |field, message| {
        report(
            "notation.invalid-definition",
            &occurrence_path(field),
            message,
        );
    });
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
    check_requirements(def, o.kind, &mut |field, message| {
        report(
            "notation.invalid-definition",
            &occurrence_path(field),
            message,
        );
    });
    let access = &def.accessibility;
    if blank(o.label) || !has_cue(o.kind, &appearance) {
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
            if let Some(value) = theme_value(theme, token) {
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
