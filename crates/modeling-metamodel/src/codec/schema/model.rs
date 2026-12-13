use super::*;
record!(ModelProfile, {id: "id" => text, version: "version" => version});
record!(
    PackReference,
    {
        id: "id" => text,
        version: "version" => version,
        contract_version: "contractVersion" => version
    }
);
record!(ConstraintReference, {pack: "pack", id: "id" => text});
record!(
    RuleReference,
    {
        id: "id" => text,
        version: "version" => version,
        operator: "operator"
    }
);
enumeration!(
    Dimension,
    "abstraction" => Abstraction,
    "method" => Method,
    "processing-architecture" => ProcessingArchitecture,
    "provenance" => Provenance,
    "target" => Target
);
record!(Selection, {dimension: "dimension", pack: "pack"});
impl Wire for ProfileDefinition {
    fn read(c: Cursor) -> Read<Self> {
        c.keys(&["id", "version", "selections"])?;
        Ok(Self {
            identity: ModelProfile {
                id: c.field("id")?.text()?,
                version: c.field("version")?.version()?,
            },
            selections: c.get("selections")?,
        })
    }
    fn node(&self) -> Node<'_> {
        object([
            ("id", Node::Text(&self.identity.id)),
            ("version", Node::Text(&self.identity.version)),
            ("selections", Node::Child(&self.selections)),
        ])
    }
}
record!(
    ExtensionEnvelope<DocumentJson>,
    {
        pack: "pack",
        extension: "extension",
        payload: "payload"
    }
);
record!(ElementReference, {model_id: "modelId" => scope, id: "id"}, tag "element");
record!(MemberReference, {model_id: "modelId" => scope, id: "id"}, tag "member");
record!(RelationshipReference, {model_id: "modelId" => scope, id: "id"}, tag "relationship");
impl Wire for ModelEntityReference {
    fn read(c: Cursor) -> Read<Self> {
        Ok(match c.tag()? {
            "model" => {
                c.keys(&["kind", "id"])?;
                Self::Model(c.field("id")?.scope()?)
            }
            "element" => Self::Element(ElementReference::read(c)?),
            "member" => Self::Member(MemberReference::read(c)?),
            "relationship" => Self::Relationship(RelationshipReference::read(c)?),
            _ => return Err(c.unknown()),
        })
    }
    fn node(&self) -> Node<'_> {
        match self {
            Self::Model(id) => object([("kind", Node::Text("model")), ("id", Node::Child(id))]),
            Self::Element(r) => r.node(),
            Self::Member(r) => r.node(),
            Self::Relationship(r) => r.node(),
        }
    }
}
impl Wire for Container {
    fn read(c: Cursor) -> Read<Self> {
        Ok(match ModelEntityReference::read(c.clone())? {
            ModelEntityReference::Model(id) => Self::Model(id),
            ModelEntityReference::Element(r) => Self::Element(r),
            _ => return Err(c.unknown()),
        })
    }
    fn node(&self) -> Node<'_> {
        match self {
            Self::Model(id) => object([("kind", Node::Text("model")), ("id", Node::Child(id))]),
            Self::Element(r) => r.node(),
        }
    }
}
impl Wire for Scalar {
    fn read(c: Cursor) -> Read<Self> {
        Ok(match c.value {
            DocumentJson::Null => Self::Null,
            DocumentJson::Number(n) => Self::Number(*n),
            DocumentJson::String(s) => Self::String(s.clone()),
            DocumentJson::Bool(b) => Self::Boolean(*b),
            _ => return Err(c.error("Expected a JSON scalar.")),
        })
    }
    fn node(&self) -> Node<'_> {
        match self {
            Self::Null => Node::Null,
            Self::Number(n) => Node::Number(*n),
            Self::Boolean(b) => Node::Bool(*b),
            Self::String(s) => Node::Text(s),
        }
    }
}
impl Wire for ModelProperties {
    fn read(c: Cursor) -> Read<Self> {
        let mut properties = Self::default();
        for (k, v) in c.entries()? {
            properties.insert(k, ModelValue::read(c.child(k.as_str(), v))?);
        }
        Ok(properties)
    }
    fn node(&self) -> Node<'_> {
        Node::Object(
            self.iter().count(),
            Box::new(self.iter().map(|(k, v)| (k, Node::Child(v)))),
        )
    }
}
macro_rules! tagged_value {
    ($ty:ty,$($kind:literal=>$variant:ident($key:literal)),+) => {
        impl Wire for $ty {
            fn read(c: Cursor) -> Read<Self> {
                match c.tag()? {
                    $($kind => {
                        c.keys(&["kind", $key])?;
                        Ok(Self::$variant(c.get($key)?))
                    },)*
                    _ => Err(c.unknown()),
                }
            }
            fn node(&self) -> Node<'_> {
                match self {
                    $(Self::$variant(v) => object([("kind", Node::Text($kind)), ($key, Node::Child(v))]),)*
                }
            }
        }
    };
}
tagged_value!(
    ModelValue,
    "scalar" => Scalar("value"),
    "reference" => Reference("value"),
    "list" => List("items"),
    "record" => Record("fields")
);
record!(
    ModelElement,
    {
        id: "id",
        type_id: "type" => text,
        name: "name",
        container: "container",
        properties: "properties"
    }
);
record!(
    ModelMember,
    {
        id: "id",
        type_id: "type" => text,
        name: "name",
        owner: "owner",
        properties: "properties"
    }
);
record!(
    ModelRelationship,
    {
        id: "id",
        type_id: "type" => text,
        source: "source",
        target: "target",
        properties: "properties"
    }
);
impl Cursor<'_> {
    fn model_format(&self) -> Read<u32> {
        match self.value {
            DocumentJson::Number(2.) => Ok(2),
            _ => Err(self.error("Unexpected discriminator or literal value.")),
        }
    }
}
impl Wire for u32 {
    fn read(c: Cursor) -> Read<Self> {
        u32::try_from(usize::read(c.clone())?)
            .map_err(|_| c.error("Expected an unsigned 32-bit integer."))
    }
    fn node(&self) -> Node<'_> {
        Node::Number(*self as f64)
    }
}
record!(
    ModelDocument,
    {
        format_version: "formatVersion" => model_format,
        id: "id" => scope,
        revision: "revision",
        name: "name",
        profile: "profile",
        elements: "elements",
        members: "members",
        relationships: "relationships"
    }
);
record!(ViewReference, {model_id: "modelId" => scope, id: "id"});
record!(ElementOccurrenceReference, {view: "view", id: "id"}, tag "element-occurrence");
record!(OccurrenceAccessibility, {label: "label"}, optional {description: "description"});
record!(ViewBounds, {x: "x", y: "y", width: "width", height: "height"});
record!(ViewPoint, {x: "x", y: "y"});
record!(
    PresentationOverrides,
    {},
    optional {
        shape: "shape",
        icon: "icon",
        fill_token: "fillToken",
        stroke_token: "strokeToken",
        text_token: "textToken",
        line_style: "lineStyle",
        source_marker: "sourceMarker",
        target_marker: "targetMarker"
    }
);
record!(
    ElementOccurrence,
    {
        id: "id",
        target: "target",
        bounds: "bounds",
        overrides: "overrides",
        accessibility: "accessibility"
    },
    tag "element-occurrence"
);
record!(
    ConnectorOccurrence,
    {
        id: "id",
        target: "target",
        source: "source",
        destination: "destination",
        waypoints: "waypoints",
        overrides: "overrides",
        accessibility: "accessibility"
    },
    tag "connector-occurrence"
);
record!(
    DiagramView,
    {
        model_id: "modelId" => scope,
        id: "id",
        name: "name",
        elements: "elements",
        connectors: "connectors"
    }
);
impl Wire for ViewOccurrenceIdentity {
    fn read(c: Cursor) -> Read<Self> {
        c.keys(&["kind", "id"])?;
        let kind = c.field("kind")?;
        match kind.value {
            DocumentJson::String(k) if k == "element-occurrence" => Ok(Self::Element(c.get("id")?)),
            DocumentJson::String(k) if k == "connector-occurrence" => {
                Ok(Self::Connector(c.get("id")?))
            }
            _ => Err(kind.error("Unexpected discriminator or literal value.")),
        }
    }
    fn node(&self) -> Node<'_> {
        let (kind, id) = match self {
            Self::Element(id) => ("element-occurrence", id.as_str()),
            Self::Connector(id) => ("connector-occurrence", id.as_str()),
        };
        object([("kind", Node::Text(kind)), ("id", Node::Text(id))])
    }
}

record!(NotationReference, {pack: "pack", id: "id" => text, version: "version" => version});
record!(
    OccurrenceNotationBinding,
    {
        view: "view",
        occurrence: "occurrence",
        notation: "notation"
    }
);
record!(MemberReferenceGroup, {members: "members"});
record!(BoundRole, {role: "role" => text, group: "group"});
record!(
    ConstraintInstance,
    {
        definition: "definition",
        roles: "roles",
        parameters: "parameters"
    }
);
record!(ConstraintBinding, {subject: "subject" => subject, instance: "instance"});
impl Cursor<'_> {
    pub(super) fn subject(&self) -> Read<ModelEntityReference> {
        let r = ModelEntityReference::read(self.clone())?;
        if matches!(r, ModelEntityReference::Model(_)) {
            return Err(self.unknown());
        }
        Ok(r)
    }
}
