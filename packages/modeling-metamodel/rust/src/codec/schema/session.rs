use super::*;
enumeration!(
    EditSection,
    "model" => Model,
    "profile" => Profile,
    "views" => Views,
    "constraints" => Constraints,
    "extensions" => Extensions,
    "notationBindings" => NotationBindings,
    "applied" => Applied,
    "baselines" => Baselines,
    "command" => Command
);
impl Wire for PathSegment {
    fn read(c: Cursor) -> Read<Self> {
        match c.value {
            DocumentJson::String(s) => Ok(Self::Key(s.clone())),
            _ => usize::read(c).map(Self::Index),
        }
    }
    fn node(&self) -> Node<'_> {
        match self {
            Self::Key(k) => Node::Text(k),
            Self::Index(i) => Node::Number(*i as f64),
        }
    }
}
record!(
    EditLocation,
    {
        model_id: "modelId" => scope,
        section: "section",
        path: "path"
    },
    optional {
        view: "view",
        occurrence: "occurrence"
    }
);
record!(ReviewedDependent, {location: "location", resolved_by: "resolvedBy"});
record!(DeletionReview, {operation_index: "operationIndex", dependents: "dependents"});
record!(
    PropertyEdit,
    {
        target: "target" => subject,
        property: "property" => text,
        expected: "expected",
        value: "value"
    },
    tag "set-property"
);
impl Wire for DocumentOccurrence {
    fn read(c: Cursor) -> Read<Self> {
        match c.tag()? {
            "element-occurrence" => Ok(ElementOccurrence::read(c)?.into()),
            "connector-occurrence" => Ok(ConnectorOccurrence::read(c)?.into()),
            _ => Err(c.unknown()),
        }
    }
    fn node(&self) -> Node<'_> {
        match self {
            Self::Element(v) => v.node(),
            Self::Connector(v) => v.node(),
        }
    }
}
fn entity(kind: &str, c: Cursor) -> Read<DocumentEntity> {
    match kind {
        "element" => Ok(DocumentEntity::Element(ModelElement::read(c)?)),
        "member" => Ok(DocumentEntity::Member(ModelMember::read(c)?)),
        "relationship" => Ok(DocumentEntity::Relationship(ModelRelationship::read(c)?)),
        _ => Err(c.unknown()),
    }
}
// Keep each persisted discriminator next to the native entity it describes.
fn entity_fields(entity: &DocumentEntity) -> (&dyn Wire, [&'static str; 3]) {
    match entity {
        DocumentEntity::Element(v) => (v, ["create-element", "replace-element", "remove-element"]),
        DocumentEntity::Member(v) => (v, ["create-member", "replace-member", "remove-member"]),
        DocumentEntity::Relationship(v) => (
            v,
            [
                "create-relationship",
                "replace-relationship",
                "remove-relationship",
            ],
        ),
    }
}
impl Wire for DocumentEdit {
    fn read(c: Cursor) -> Read<Self> {
        let kind = c.tag()?;
        Ok(match kind {
            "rename" => {
                c.keys(&["kind", "target", "expected", "value"])?;
                Self::Rename {
                    target: c.get("target")?,
                    expected: c.get("expected")?,
                    value: c.get("value")?,
                }
            }
            "set-property" => Self::SetProperty(PropertyEdit::read(c)?),
            "add-constraint" => {
                c.keys(&["kind", "value"])?;
                Self::Constraint(RecordEdit::Create(c.get("value")?))
            }
            "remove-constraint" => {
                c.keys(&["kind", "expected"])?;
                Self::Constraint(RecordEdit::Remove(c.get("expected")?))
            }
            "replace-constraint" => {
                c.keys(&["kind", "expected", "value"])?;
                Self::Constraint(RecordEdit::Replace {
                    expected: c.get("expected")?,
                    value: c.get("value")?,
                })
            }
            "create-view" => {
                c.keys(&["kind", "value", "notationBindings"])?;
                Self::CreateView(BoundView {
                    view: c.get("value")?,
                    bindings: c.get("notationBindings")?,
                })
            }
            "remove-view" => {
                c.keys(&["kind", "expected", "expectedNotations"])?;
                Self::RemoveView(BoundView {
                    view: c.get("expected")?,
                    bindings: c.get("expectedNotations")?,
                })
            }
            "rename-view" => {
                c.keys(&["kind", "view", "expected", "value"])?;
                Self::RenameView {
                    view: c.get("view")?,
                    expected: c.get("expected")?,
                    value: c.get("value")?,
                }
            }
            "add-occurrence" | "remove-occurrence" | "replace-occurrence" => {
                let edit = match kind {
                    "add-occurrence" => {
                        c.keys(&["kind", "view", "value", "notation"])?;
                        OccurrenceEdit::Add {
                            value: c.get("value")?,
                            notation: c.get("notation")?,
                        }
                    }
                    "remove-occurrence" => {
                        c.keys(&["kind", "view", "expected", "expectedNotation"])?;
                        OccurrenceEdit::Remove {
                            expected: c.get("expected")?,
                            notation: c.get("expectedNotation")?,
                        }
                    }
                    _ => {
                        c.keys(&["kind", "view", "expected", "value"])?;
                        OccurrenceEdit::Replace {
                            expected: c.get("expected")?,
                            value: c.get("value")?,
                        }
                    }
                };
                Self::Occurrence {
                    view: c.get("view")?,
                    edit,
                }
            }
            _ => {
                let Some((action, tag @ ("element" | "member" | "relationship"))) =
                    kind.split_once('-')
                else {
                    return Err(c.unknown());
                };
                Self::Entity(match action {
                    "create" => {
                        c.keys(&["kind", "value"])?;
                        RecordEdit::Create(entity(tag, c.field("value")?)?)
                    }
                    "remove" => {
                        c.keys(&["kind", "expected"])?;
                        RecordEdit::Remove(entity(tag, c.field("expected")?)?)
                    }
                    "replace" => {
                        c.keys(&["kind", "expected", "value"])?;
                        RecordEdit::Replace {
                            expected: entity(tag, c.field("expected")?)?,
                            value: entity(tag, c.field("value")?)?,
                        }
                    }
                    _ => return Err(c.unknown()),
                })
            }
        })
    }
    fn node(&self) -> Node<'_> {
        macro_rules! edit {
            ($tag:expr, $($key:literal => $value:expr),+) => {
                object([("kind", Node::Text($tag)), $(($key, Node::Child($value))),+])
            };
        }
        match self {
            Self::SetProperty(p) => p.node(),
            Self::Entity(op) => match op {
                RecordEdit::Create(value) => {
                    let (value, [create, _, _]) = entity_fields(value);
                    edit!(create, "value" => value)
                }
                RecordEdit::Remove(expected) => {
                    let (expected, [_, _, remove]) = entity_fields(expected);
                    edit!(remove, "expected" => expected)
                }
                RecordEdit::Replace { expected, value } => {
                    let (expected, [_, replace, _]) = entity_fields(expected);
                    edit!(replace, "expected" => expected, "value" => entity_fields(value).0)
                }
            },
            Self::Rename {
                target,
                expected,
                value,
            } => edit!("rename", "target" => target,"expected" => expected,"value" => value),
            Self::Constraint(r) => match r {
                RecordEdit::Create(v) => edit!("add-constraint", "value" => v),
                RecordEdit::Remove(v) => edit!("remove-constraint", "expected" => v),
                RecordEdit::Replace { expected, value } => {
                    edit!("replace-constraint", "expected" => expected,"value" => value)
                }
            },
            Self::CreateView(v) => {
                edit!("create-view", "value" => &v.view,"notationBindings" => &v.bindings)
            }
            Self::RemoveView(v) => {
                edit!("remove-view", "expected" => &v.view,"expectedNotations" => &v.bindings)
            }
            Self::RenameView {
                view,
                expected,
                value,
            } => edit!("rename-view", "view" => view,"expected" => expected,"value" => value),
            Self::Occurrence { view, edit: e } => match e {
                OccurrenceEdit::Add { value, notation } => {
                    edit!("add-occurrence", "view" => view,"value" => value,"notation" => notation)
                }
                OccurrenceEdit::Remove { expected, notation } => {
                    edit!("remove-occurrence", "view" => view,"expected" => expected,"expectedNotation" => notation)
                }
                OccurrenceEdit::Replace { expected, value } => {
                    edit!("replace-occurrence", "view" => view,"expected" => expected,"value" => value)
                }
            },
        }
    }
}
impl Wire for DocumentCommand {
    fn read(c: Cursor) -> Read<Self> {
        let kind = c.tag()?;
        let extra: &[&str] = match kind {
            "edit" => &["edits", "deletionReviews"],
            "apply-defaults" => &["plan"],
            "undo" | "redo" => &["transactionId", "deletionReviews"],
            _ => return Err(c.unknown()),
        };
        let mut keys = vec![
            "kind",
            "id",
            "actor",
            "source",
            "modelId",
            "expectedRevision",
            "nextRevision",
        ];
        keys.extend_from_slice(extra);
        c.keys(&keys)?;
        let intent = match kind {
            "edit" => SessionIntent::Edit {
                edits: c.get("edits")?,
                deletion_reviews: c.get("deletionReviews")?,
            },
            "apply-defaults" => SessionIntent::ApplyDefaults(c.get("plan")?),
            _ => SessionIntent::Reverse {
                direction: if kind == "undo" {
                    Reversal::Undo
                } else {
                    Reversal::Redo
                },
                transaction_id: c.field("transactionId")?.text()?,
                deletion_reviews: c.opt("deletionReviews")?,
            },
        };
        Ok(Self {
            id: c.field("id")?.text()?,
            model_id: c.field("modelId")?.scope()?,
            expected_revision: c.get("expectedRevision")?,
            next_revision: c.get("nextRevision")?,
            actor: c.field("actor")?.text()?,
            source: c.get("source")?,
            intent,
        })
    }
    fn node(&self) -> Node<'_> {
        let mut fields = vec![
            ("id", Node::Text(&self.id)),
            ("modelId", Node::Child(&self.model_id)),
            ("expectedRevision", Node::Child(&self.expected_revision)),
            ("nextRevision", Node::Child(&self.next_revision)),
            ("actor", Node::Text(&self.actor)),
            ("source", Node::Child(&self.source)),
        ];
        match &self.intent {
            SessionIntent::Edit {
                edits,
                deletion_reviews,
            } => fields.extend([
                ("kind", Node::Text("edit")),
                ("edits", Node::Child(edits)),
                ("deletionReviews", Node::Child(deletion_reviews)),
            ]),
            SessionIntent::ApplyDefaults(p) => fields.extend([
                ("kind", Node::Text("apply-defaults")),
                ("plan", Node::Child(p)),
            ]),
            SessionIntent::Reverse {
                direction,
                transaction_id,
                deletion_reviews,
            } => {
                fields.extend([
                    (
                        "kind",
                        Node::Text(match direction {
                            Reversal::Undo => "undo",
                            Reversal::Redo => "redo",
                        }),
                    ),
                    ("transactionId", Node::Text(transaction_id)),
                ]);
                if let Some(r) = deletion_reviews {
                    fields.push(("deletionReviews", Node::Child(r)));
                }
            }
        }
        Node::Object(fields.len(), Box::new(fields.into_iter()))
    }
}
record!(BaselineChange, {target: "target"}, optional {before: "before", after: "after"});
record!(DocumentExecution, {edits: "edits", baselines: "baselines"});
record!(
    DocumentCommandReceipt,
    {
        command: "command",
        before_revision: "beforeRevision",
        after_revision: "afterRevision"
    },
    optional {
        inverse: "inverse",
        execution: "execution"
    }
);
impl Wire for DocumentCheckpoint<DocumentJson> {
    fn read(c: Cursor) -> Read<Self> {
        c.keys(&["snapshot", "commands"])?;
        let s = c.field("snapshot")?;
        s.keys(&[
            "model",
            "profile",
            "views",
            "constraints",
            "extensions",
            "notationBindings",
            "baselines",
            "applied",
        ])?;
        Ok(Self {
            snapshot: DocumentSnapshot {
                model: s.get("model")?,
                profile: s.get("profile")?,
                views: s.get("views")?,
                constraints: s.get("constraints")?,
                extensions: s.get("extensions")?,
                notation_bindings: s.get("notationBindings")?,
            },
            baselines: s.get("baselines")?,
            applied: s.get("applied")?,
            commands: c.get("commands")?,
        })
    }
    fn node(&self) -> Node<'_> {
        let s = &self.snapshot;
        let snapshot = object([
            ("model", Node::Child(&s.model)),
            ("profile", Node::Child(&s.profile)),
            ("views", Node::Child(&s.views)),
            ("constraints", Node::Child(&s.constraints)),
            ("extensions", Node::Child(&s.extensions)),
            ("notationBindings", Node::Child(&s.notation_bindings)),
            ("baselines", Node::Child(&self.baselines)),
            ("applied", Node::Child(&self.applied)),
        ]);
        object([
            ("snapshot", snapshot),
            ("commands", Node::Child(&self.commands)),
        ])
    }
}
