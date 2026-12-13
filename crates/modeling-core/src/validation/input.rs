//! Diagnostics for host values that cannot be constructed as a typed ModelValue.
#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub enum ValueShapeIssue {
    NotRecord,
    Cycle,
    ExtraField,
    Scalar,
    List,
    Record,
    Kind,
}

impl ValueShapeIssue {
    pub fn diagnostic(self) -> (&'static str, &'static str) {
        use ValueShapeIssue::*;
        match self {
            NotRecord => (
                "model.invalid-value",
                "Use a tagged scalar, reference, list or record value.",
            ),
            Cycle => (
                "model.cyclic-value",
                "Remove the cycle in structured values.",
            ),
            ExtraField => (
                "model.unsupported-value-field",
                "Remove unsupported fields from the tagged value or represent them explicitly in a record.",
            ),
            Scalar => (
                "model.invalid-value",
                "Use a string, boolean, null or finite number scalar.",
            ),
            List => (
                "model.invalid-value",
                "Provide an array of tagged list items.",
            ),
            Record => (
                "model.invalid-value",
                "Provide a plain record of tagged fields.",
            ),
            Kind => ("model.invalid-value", "Use a recognized value kind."),
        }
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum ReferenceResolution {
    Invalid,
    WrongKind,
    ForeignModel,
    ForeignEntity,
    Local(usize),
}
impl ReferenceResolution {
    pub fn diagnostic(self) -> Option<(&'static str, &'static str)> {
        use ReferenceResolution::*;
        Some(match self {
            Invalid => (
                "model.invalid-reference",
                "Provide a tagged reference with a nonblank identity.",
            ),
            WrongKind => (
                "model.wrong-reference-kind",
                "Use a reference of the kind required at this location.",
            ),
            ForeignModel => (
                "model.foreign-reference",
                "Reference the current model; external model loading is not supported.",
            ),
            ForeignEntity => (
                "model.foreign-reference",
                "Reference an entity in the current model.",
            ),
            Local(1) => return None,
            Local(count) => (
                if count == 0 {
                    "model.missing-reference"
                } else {
                    "model.ambiguous-reference"
                },
                "Restore exactly one target of the stated kind or explicitly update the reference.",
            ),
        })
    }
}

/// Runtime identities can be interned by a host without converting its strings
/// to UTF-8. Tokens are local to one validation and never enter a document.
pub struct InputScope {
    pub model: u32,
    pub elements: Vec<u32>,
    pub members: Vec<u32>,
    pub relationships: Vec<u32>,
}
pub struct InputReference {
    pub kind: Option<crate::EntityKind>,
    pub id: Option<u32>,
    pub model: Option<u32>,
}
impl InputScope {
    pub fn resolve(
        &self,
        r: &InputReference,
        allowed: &[crate::EntityKind],
    ) -> ReferenceResolution {
        use crate::EntityKind;
        let (Some(kind), Some(id)) = (r.kind, r.id) else {
            return ReferenceResolution::Invalid;
        };
        if !allowed.contains(&kind) {
            return ReferenceResolution::WrongKind;
        }
        let targets = match kind {
            EntityKind::Model => {
                return if id == self.model {
                    ReferenceResolution::Local(1)
                } else {
                    ReferenceResolution::ForeignModel
                };
            }
            EntityKind::Element => &self.elements,
            EntityKind::Member => &self.members,
            EntityKind::Relationship => &self.relationships,
        };
        if r.model != Some(self.model) {
            return ReferenceResolution::ForeignEntity;
        }
        ReferenceResolution::Local(targets.iter().filter(|x| **x == id).count())
    }
}

pub enum TaggedInput {
    NonRecord,
    Cycle,
    Scalar { valid: bool },
    Reference(InputReference),
    List { array: bool },
    Record { plain: bool },
    Unknown,
}
pub struct InputValue {
    pub shape: TaggedInput,
    pub keys: Vec<String>,
}
pub struct InputDiagnostic {
    pub node: usize,
    pub reference: bool,
    pub code: &'static str,
    pub message: &'static str,
}
/// Nodes are in the host's property/array traversal order. The returned offsets
/// refer to its original locations, including keys outside Unicode scalar text.
pub fn validate_input_values(scope: &InputScope, nodes: &[InputValue]) -> Vec<InputDiagnostic> {
    use crate::EntityKind::*;
    let mut result = Vec::new();
    for (node, v) in nodes.iter().enumerate() {
        let mut report = |issue: ValueShapeIssue| {
            let (code, message) = issue.diagnostic();
            result.push(InputDiagnostic {
                node,
                reference: false,
                code,
                message,
            });
        };
        let field = match v.shape {
            TaggedInput::NonRecord => {
                report(ValueShapeIssue::NotRecord);
                continue;
            }
            TaggedInput::Cycle => {
                report(ValueShapeIssue::Cycle);
                continue;
            }
            TaggedInput::Scalar { .. } | TaggedInput::Reference(_) => "value",
            TaggedInput::List { .. } => "items",
            _ => "fields",
        };
        if v.keys.iter().any(|k| k != "kind" && k != field) {
            report(ValueShapeIssue::ExtraField)
        }
        match &v.shape {
            TaggedInput::Scalar { valid: false } => report(ValueShapeIssue::Scalar),
            TaggedInput::List { array: false } => report(ValueShapeIssue::List),
            TaggedInput::Record { plain: false } => report(ValueShapeIssue::Record),
            TaggedInput::Unknown => report(ValueShapeIssue::Kind),
            TaggedInput::Reference(r) => {
                if let Some((code, message)) = scope
                    .resolve(r, &[Model, Element, Member, Relationship])
                    .diagnostic()
                {
                    result.push(InputDiagnostic {
                        node,
                        reference: true,
                        code,
                        message,
                    });
                }
            }
            _ => (),
        }
    }
    result
}
