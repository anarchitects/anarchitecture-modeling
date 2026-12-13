use super::*;
enumeration!(EditSection, "profile"=>Profile,"extensions"=>Extensions,"applied"=>Applied,"model"=>Model,"views"=>Views,"constraints"=>Constraints,"notationBindings"=>NotationBindings,"command"=>Command,"baselines"=>Baselines);
record!(EditLocation,{model_id:"modelId",section:"section",path:"path"},optional{view:"view",occurrence:"occurrence"});
record!(ReviewedDependent,{location:"location",resolved_by:"resolvedBy"});
record!(DeletionReview,{operation_index:"operationIndex",dependents:"dependents"});
record!(PropertyEdit,{target:"target",property:"property",expected:"expected",value:"value"},tag "set-property");
impl Wire for DocumentOccurrence {
    fn read(v: &Value) -> Read<Self> {
        match v["kind"].as_str() {
            Some("element-occurrence") => Ok(ElementOccurrence::read(v)?.into()),
            Some("connector-occurrence") => Ok(ConnectorOccurrence::read(v)?.into()),
            _ => Err(invalid("unknown occurrence kind")),
        }
    }
    fn write(&self) -> Value {
        match self {
            Self::Element(o) => o.write(),
            Self::Connector(o) => o.write(),
        }
    }
}
fn entity(kind: &str, v: &Value) -> Read<DocumentEntity> {
    match kind {
        "element" => Ok(DocumentEntity::Element(ModelElement::read(v)?)),
        "member" => Ok(DocumentEntity::Member(ModelMember::read(v)?)),
        "relationship" => Ok(DocumentEntity::Relationship(ModelRelationship::read(v)?)),
        _ => Err(invalid("unknown entity kind")),
    }
}
fn entity_value(e: &DocumentEntity) -> (&str, Value) {
    match e {
        DocumentEntity::Element(v) => ("element", v.write()),
        DocumentEntity::Member(v) => ("member", v.write()),
        DocumentEntity::Relationship(v) => ("relationship", v.write()),
    }
}
impl Wire for DocumentEdit {
    fn read(v: &Value) -> Read<Self> {
        let kind = field::<String>(v, "kind")?;
        Ok(match kind.as_str() {
            "rename" => Self::Rename {
                target: field(v, "target")?,
                expected: field(v, "expected")?,
                value: field(v, "value")?,
            },
            "set-property" => Self::SetProperty(PropertyEdit::read(v)?),
            "add-constraint" => Self::Constraint(RecordEdit::Create(field(v, "value")?)),
            "remove-constraint" => Self::Constraint(RecordEdit::Remove(field(v, "expected")?)),
            "replace-constraint" => Self::Constraint(RecordEdit::Replace {
                expected: field(v, "expected")?,
                value: field(v, "value")?,
            }),
            "create-view" => Self::CreateView(BoundView {
                view: field(v, "value")?,
                bindings: field(v, "notationBindings")?,
            }),
            "remove-view" => Self::RemoveView(BoundView {
                view: field(v, "expected")?,
                bindings: field(v, "expectedNotations")?,
            }),
            "rename-view" => Self::RenameView {
                view: field(v, "view")?,
                expected: field(v, "expected")?,
                value: field(v, "value")?,
            },
            "add-occurrence" | "remove-occurrence" | "replace-occurrence" => Self::Occurrence {
                view: field(v, "view")?,
                edit: match kind.as_str() {
                    "add-occurrence" => OccurrenceEdit::Add {
                        value: field(v, "value")?,
                        notation: field(v, "notation")?,
                    },
                    "remove-occurrence" => OccurrenceEdit::Remove {
                        expected: field(v, "expected")?,
                        notation: field(v, "expectedNotation")?,
                    },
                    _ => OccurrenceEdit::Replace {
                        expected: field(v, "expected")?,
                        value: field(v, "value")?,
                    },
                },
            },
            _ => {
                let (action, tag) = kind
                    .split_once('-')
                    .ok_or_else(|| invalid("unknown edit"))?;
                Self::Entity(match action {
                    "create" => RecordEdit::Create(entity(tag, &v["value"])?),
                    "remove" => RecordEdit::Remove(entity(tag, &v["expected"])?),
                    "replace" => RecordEdit::Replace {
                        expected: entity(tag, &v["expected"])?,
                        value: entity(tag, &v["value"])?,
                    },
                    _ => return Err(invalid("unknown entity edit")),
                })
            }
        })
    }
    fn write(&self) -> Value {
        match self {
            Self::Entity(e) => match e {
                RecordEdit::Create(e) => {
                    let (k, v) = entity_value(e);
                    json!({"kind":format!("create-{k}"),"value":v})
                }
                RecordEdit::Remove(e) => {
                    let (k, v) = entity_value(e);
                    json!({"kind":format!("remove-{k}"),"expected":v})
                }
                RecordEdit::Replace { expected, value } => {
                    let (k, e) = entity_value(expected);
                    json!({"kind":format!("replace-{k}"),"expected":e,"value":entity_value(value).1})
                }
            },
            Self::Rename {
                target,
                expected,
                value,
            } => json!({"kind":"rename","target":target.write(),"expected":expected,"value":value}),
            Self::SetProperty(p) => p.write(),
            Self::Constraint(r) => match r {
                RecordEdit::Create(v) => json!({"kind":"add-constraint","value":v.write()}),
                RecordEdit::Remove(v) => json!({"kind":"remove-constraint","expected":v.write()}),
                RecordEdit::Replace { expected, value } => {
                    json!({"kind":"replace-constraint","expected":expected.write(),"value":value.write()})
                }
            },
            Self::CreateView(v) => {
                json!({"kind":"create-view","value":v.view.write(),"notationBindings":v.bindings.write()})
            }
            Self::RemoveView(v) => {
                json!({"kind":"remove-view","expected":v.view.write(),"expectedNotations":v.bindings.write()})
            }
            Self::RenameView {
                view,
                expected,
                value,
            } => {
                json!({"kind":"rename-view","view":view.write(),"expected":expected,"value":value})
            }
            Self::Occurrence { view, edit } => {
                let mut v = match edit {
                    OccurrenceEdit::Add { value, notation } => {
                        json!({"kind":"add-occurrence","value":value.write(),"notation":notation.write()})
                    }
                    OccurrenceEdit::Remove { expected, notation } => {
                        json!({"kind":"remove-occurrence","expected":expected.write(),"expectedNotation":notation.write()})
                    }
                    OccurrenceEdit::Replace { expected, value } => {
                        json!({"kind":"replace-occurrence","expected":expected.write(),"value":value.write()})
                    }
                };
                v["view"] = view.write();
                v
            }
        }
    }
}
impl Wire for SessionIntent {
    fn read(v: &Value) -> Read<Self> {
        match v["kind"].as_str() {
            Some("edit") => Ok(Self::Edit {
                edits: field(v, "edits")?,
                deletion_reviews: field(v, "deletionReviews")?,
            }),
            Some("apply-defaults") => Ok(Self::ApplyDefaults(field(v, "plan")?)),
            Some(k @ ("undo" | "redo")) => Ok(Self::Reverse {
                direction: if k == "undo" {
                    Reversal::Undo
                } else {
                    Reversal::Redo
                },
                transaction_id: field(v, "transactionId")?,
                deletion_reviews: optional(v, "deletionReviews")?,
            }),
            _ => Err(invalid("unknown session command")),
        }
    }
    fn write(&self) -> Value {
        match self {
            Self::Edit {
                edits,
                deletion_reviews,
            } => {
                json!({"kind":"edit","edits":edits.write(),"deletionReviews":deletion_reviews.write()})
            }
            Self::ApplyDefaults(p) => json!({"kind":"apply-defaults","plan":p.write()}),
            Self::Reverse {
                direction,
                transaction_id,
                deletion_reviews,
            } => {
                let mut v = json!({"kind":match direction {Reversal::Undo=>"undo",Reversal::Redo=>"redo"},"transactionId":transaction_id});
                write_optional(&mut v, "deletionReviews", deletion_reviews);
                v
            }
        }
    }
}
record!(DocumentCommand,{id:"id",model_id:"modelId",expected_revision:"expectedRevision",next_revision:"nextRevision",actor:"actor",source:"source"},flatten intent);
record!(BaselineChange,{target:"target"},optional{before:"before",after:"after"});
record!(DocumentExecution,{edits:"edits",baselines:"baselines"});
record!(DocumentCommandReceipt,{command:"command",before_revision:"beforeRevision",after_revision:"afterRevision"},optional{execution:"execution",inverse:"inverse"});
impl Wire for DocumentCheckpoint<Value> {
    fn read(v: &Value) -> Read<Self> {
        let s = &v["snapshot"];
        Ok(Self {
            snapshot: DocumentSnapshot::read(s)?,
            commands: field(v, "commands")?,
            applied: field(s, "applied")?,
            baselines: field(s, "baselines")?,
        })
    }
    fn write(&self) -> Value {
        let mut s = self.snapshot.write();
        s["baselines"] = self.baselines.write();
        s["applied"] = self.applied.write();
        json!({"snapshot":s,"commands":self.commands.write()})
    }
}
record!(DocumentHistory,{undo:"undo",redo:"redo"});
impl Wire for DocumentHistoryPolicy {
    fn read(v: &Value) -> Read<Self> {
        // A safe JS capacity can exceed wasm32's address space. Saturation
        // preserves comparisons with every allocatable history. For malformed
        // input use a zero receipt capacity, which the domain rejects on all hosts.
        let capacity = |key: &str| {
            v[key]
                .as_u64()
                .filter(|n| *n <= (1u64 << 53) - 1)
                .map(|n| usize::try_from(n).unwrap_or(usize::MAX))
        };
        Ok(
            match (capacity("maxTransactions"), capacity("maxReceipts")) {
                (Some(max_transactions), Some(max_receipts)) => Self {
                    max_transactions,
                    max_receipts,
                },
                _ => Self {
                    max_transactions: 0,
                    max_receipts: 0,
                },
            },
        )
    }
    fn write(&self) -> Value {
        json!({"maxTransactions":self.max_transactions,"maxReceipts":self.max_receipts})
    }
}
record!(DocumentSession<Value>,{checkpoint:"checkpoint",history:"history"});
