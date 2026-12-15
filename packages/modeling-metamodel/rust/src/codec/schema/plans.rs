use super::*;
impl Wire for PropertySubject {
    fn read(c: Cursor) -> Read<Self> {
        match c.tag()? {
            "element" => Ok(Self::Element(ElementReference::read(c)?)),
            "member" => Ok(Self::Member(MemberReference::read(c)?)),
            _ => Err(c.unknown()),
        }
    }
    fn node(&self) -> Node<'_> {
        match self {
            Self::Element(r) => r.node(),
            Self::Member(r) => r.node(),
        }
    }
}
fn present(c: &Cursor) -> Read<bool> {
    let present = matches!(c.value.get("present"), Some(DocumentJson::Bool(true)));
    c.keys(if present {
        &["present", "value"]
    } else {
        &["present"]
    })?;
    if !matches!(c.field("present")?.value, DocumentJson::Bool(_)) {
        return Err(c
            .field("present")?
            .error("Unexpected discriminator or literal value."));
    }
    Ok(present)
}
impl Wire for PropertyState {
    fn read(c: Cursor) -> Read<Self> {
        if present(&c)? {
            Ok(Self::Present(c.get("value")?))
        } else {
            Ok(Self::Absent)
        }
    }
    fn node(&self) -> Node<'_> {
        match self {
            Self::Present(v) => object([("present", Node::Bool(true)), ("value", Node::Child(v))]),
            Self::Absent => object([("present", Node::Bool(false))]),
        }
    }
}
macro_rules! variants {
    ($ty:ty,$($tag:literal=>$variant:ident{$($f:ident:$key:literal $(=>$check:ident)?),+}),+) => {
        impl Wire for $ty {
            fn read(c: Cursor) -> Read<Self> {
                match c.tag()? {
                    $($tag => {
                        c.keys(&["kind", $($key),+])?;
                        Ok(Self::$variant { $($f: field!(c, $key $(, $check)?)),+ })
                    },)*
                    _ => Err(c.unknown())
                }
            }
            fn node(&self) -> Node<'_> {
                match self {
                    $(Self::$variant { $($f),+ } => object([
                        ("kind", Node::Text($tag)),
                        $(($key, Node::Child($f))),+
                    ]),)*
                }
            }
        }
    };
}
variants!(
    ModelChange,
    "add-member" => AddMember{member: "member"},
    "update-member" => UpdateMember{expected: "expected", member: "member"},
    "set-property" => SetProperty{subject: "subject", property: "property" => text, expected: "expected", value: "value"}
);
variants!(
    InverseModelChange,
    "remove-added-member" => RemoveAddedMember{id: "id", expected: "expected"},
    "restore-member" => RestoreMember{expected: "expected", value: "value"},
    "restore-property" => RestoreProperty{subject: "subject", property: "property" => text, expected: "expected", value: "value"}
);
record!(ChangeSource, {id: "id" => text, revision: "revision" => text});
record!(GenerationOrigin, {pack: "pack", rule: "rule"}, tag "generated");
impl Wire for ChangeOrigin {
    fn read(c: Cursor) -> Read<Self> {
        match c.tag()? {
            "generated" => Ok(Self::Generated(GenerationOrigin::read(c)?)),
            "authored" => {
                c.keys(&["kind", "actor"])?;
                Ok(Self::Authored {
                    actor: c.field("actor")?.text()?,
                })
            }
            _ => Err(c.unknown()),
        }
    }
    fn node(&self) -> Node<'_> {
        match self {
            Self::Generated(g) => g.node(),
            Self::Authored { actor } => object([
                ("kind", Node::Text("authored")),
                ("actor", Node::Text(actor)),
            ]),
        }
    }
}
impl Cursor<'_> {
    fn type_ref(&self, kind: TypeKind) -> Read<TypeReference> {
        self.keys(&["kind", "pack", "id"])?;
        self.field("kind")?.literal(match kind {
            TypeKind::Element => "element",
            TypeKind::Member => "member",
            TypeKind::Relationship => "relationship",
        })?;
        Ok(TypeReference {
            kind,
            pack: self.get("pack")?,
            id: self.field("id")?.text()?,
        })
    }
    fn member_type(&self) -> Read<TypeReference> {
        self.type_ref(TypeKind::Member)
    }
    fn text_list(&self) -> Read<Vec<String>> {
        let DocumentJson::Array(items) = self.value else {
            return Err(self.error("Expected an array."));
        };
        items
            .iter()
            .enumerate()
            .map(|(i, v)| self.child(i, v).text())
            .collect()
    }
}
impl Wire for TypeReference {
    fn read(c: Cursor) -> Read<Self> {
        match c.tag()? {
            "element" => c.type_ref(TypeKind::Element),
            "member" => c.type_ref(TypeKind::Member),
            "relationship" => c.type_ref(TypeKind::Relationship),
            _ => Err(c.unknown()),
        }
    }
    fn node(&self) -> Node<'_> {
        object([
            (
                "kind",
                Node::Text(match self.kind {
                    TypeKind::Element => "element",
                    TypeKind::Member => "member",
                    TypeKind::Relationship => "relationship",
                }),
            ),
            ("pack", Node::Child(&self.pack)),
            ("id", Node::Text(&self.id)),
        ])
    }
}
record!(
    MemberTemplate,
    {
        key: "key" => text,
        member_type: "type" => member_type,
        name: "name",
        properties: "properties"
    }
);
impl Wire for DefaultRule {
    fn read(c: Cursor) -> Read<Self> {
        c.keys(&[
            "pack",
            "rule",
            "subjectType",
            "dependsOn",
            "conflicts",
            "propertyDefaults",
            "members",
        ])?;
        Ok(Self {
            origin: GenerationOrigin {
                pack: c.get("pack")?,
                rule: c.get("rule")?,
            },
            subject_type: c.field("subjectType")?.type_ref(TypeKind::Element)?,
            depends_on: c.field("dependsOn")?.text_list()?,
            conflicts: c.field("conflicts")?.text_list()?,
            property_defaults: c.get("propertyDefaults")?,
            members: c.get("members")?,
        })
    }
    fn node(&self) -> Node<'_> {
        object([
            ("pack", Node::Child(&self.origin.pack)),
            ("rule", Node::Child(&self.origin.rule)),
            ("subjectType", Node::Child(&self.subject_type)),
            ("dependsOn", Node::Child(&self.depends_on)),
            ("conflicts", Node::Child(&self.conflicts)),
            ("propertyDefaults", Node::Bool(self.property_defaults)),
            ("members", Node::Child(&self.members)),
        ])
    }
}
impl Wire for ChangeTarget {
    fn read(c: Cursor) -> Read<Self> {
        match c.tag()? {
            "member" => {
                c.keys(&["kind", "id"])?;
                Ok(Self::Member(c.get("id")?))
            }
            "property" => {
                c.keys(&["kind", "subject", "property"])?;
                Ok(Self::Property {
                    subject: c.get("subject")?,
                    property: c.field("property")?.text()?,
                })
            }
            _ => Err(c.unknown()),
        }
    }
    fn node(&self) -> Node<'_> {
        match self {
            Self::Member(id) => object([("kind", Node::Text("member")), ("id", Node::Child(id))]),
            Self::Property { subject, property } => object([
                ("kind", Node::Text("property")),
                ("subject", Node::Child(subject)),
                ("property", Node::Text(property)),
            ]),
        }
    }
}
impl Wire for GeneratedBaseline {
    fn read(c: Cursor) -> Read<Self> {
        c.keys(&["target", "snapshot", "origin", "source"])?;
        let target = c.get("target")?;
        let s = c.field("snapshot")?;
        let snapshot = if present(&s)? {
            match &target {
                ChangeTarget::Member(id) => {
                    let m: ModelMember = s.get("value")?;
                    if m.id != *id {
                        return Err(corrupt(
                            "codec.metadata",
                            &c.path,
                            "A member baseline snapshot must retain its target identity.",
                        ));
                    }
                    ChangeSnapshot::Member(m)
                }
                ChangeTarget::Property { .. } => ChangeSnapshot::Property(s.get("value")?),
            }
        } else {
            ChangeSnapshot::Absent
        };
        Ok(Self {
            target,
            snapshot,
            origin: c.get("origin")?,
            source: c.get("source")?,
        })
    }
    fn node(&self) -> Node<'_> {
        let s = match &self.snapshot {
            ChangeSnapshot::Absent => object([("present", Node::Bool(false))]),
            ChangeSnapshot::Member(m) => {
                object([("present", Node::Bool(true)), ("value", Node::Child(m))])
            }
            ChangeSnapshot::Property(v) => {
                object([("present", Node::Bool(true)), ("value", Node::Child(v))])
            }
        };
        object([
            ("target", Node::Child(&self.target)),
            ("snapshot", s),
            ("origin", Node::Child(&self.origin)),
            ("source", Node::Child(&self.source)),
        ])
    }
}
record!(BaselineUpdate, {next: "next"}, optional {expected: "expected"});
record!(PlannedChange, {change: "change", origin: "origin"});
record!(
    ChangePlan,
    {
        id: "id" => text,
        model_id: "modelId" => scope,
        expected_revision: "expectedRevision",
        next_revision: "nextRevision",
        source: "source",
        rules: "rules",
        operations: "operations",
        baseline_updates: "baselineUpdates"
    }
);
record!(
    AppliedChangeRecord,
    {
        plan: "plan",
        inverse: "inverse",
        before_revision: "beforeRevision",
        after_revision: "afterRevision"
    }
);
