impl Wire for Scalar {
    fn read(v: &Value) -> Read<Self> {
        match v {
            Value::Null => Ok(Self::Null),
            Value::Bool(b) => Ok(Self::Boolean(*b)),
            Value::String(s) => Ok(Self::String(s.clone())),
            Value::Number(n) => n
                .as_f64()
                .map(Self::Number)
                .ok_or_else(|| invalid("invalid scalar number")),
            _ => Ok(Self::Number(f64::NAN)),
        }
    }
    fn write(&self) -> Value {
        match self {
            Self::Null => Value::Null,
            Self::Boolean(b) => json!(b),
            Self::String(s) => json!(s),
            Self::Number(n) => json!(n),
        }
    }
}
impl Wire for ModelEntityReference {
    fn read(v: &Value) -> Read<Self> {
        let id: String = field(v, "id")?;
        let err = |e: modeling_core::IdentityError| invalid(e.to_string());
        if v["kind"] == "model" {
            return Ok(Self::Model(ModelId::new(id).map_err(err)?));
        }
        let model_id = ModelId::new(field::<String>(v, "modelId")?).map_err(err)?;
        Ok(match v["kind"].as_str() {
            Some("element") => Self::Element(ScopedReference {
                model_id,
                id: ElementId::new(id).map_err(err)?,
            }),
            Some("member") => Self::Member(ScopedReference {
                model_id,
                id: MemberId::new(id).map_err(err)?,
            }),
            Some("relationship") => Self::Relationship(ScopedReference {
                model_id,
                id: RelationshipId::new(id).map_err(err)?,
            }),
            _ => return Err(invalid("unknown reference kind")),
        })
    }
    fn write(&self) -> Value {
        let (kind, model, id) = match self {
            Self::Model(id) => return json!({"kind":"model","id":id.as_str()}),
            Self::Element(r) => ("element", &r.model_id, r.id.as_str()),
            Self::Member(r) => ("member", &r.model_id, r.id.as_str()),
            Self::Relationship(r) => ("relationship", &r.model_id, r.id.as_str()),
        };
        json!({"kind":kind,"modelId":model.as_str(),"id":id})
    }
}
impl Wire for ModelValue {
    fn read(v: &Value) -> Read<Self> {
        match v["kind"].as_str() {
            Some("scalar") => Ok(Self::Scalar(field(v, "value")?)),
            Some("reference") => Ok(Self::Reference(field(v, "value")?)),
            Some("list") => Ok(Self::List(field(v, "items")?)),
            Some("record") => {
                let mut fields = ModelProperties::default();
                for (k, v) in v["fields"]
                    .as_object()
                    .ok_or_else(|| invalid("expected record fields"))?
                {
                    fields.insert(k, Self::read(v)?);
                }
                Ok(Self::Record(fields))
            }
            _ => Err(invalid("unknown model value kind")),
        }
    }
    fn write(&self) -> Value {
        match self {
            Self::Scalar(v) => json!({"kind":"scalar","value":v.write()}),
            Self::Reference(r) => json!({"kind":"reference","value":r.write()}),
            Self::List(v) => json!({"kind":"list","items":v.write()}),
            Self::Record(fields) => {
                json!({"kind":"record","fields":Value::Object(fields.iter().map(|(k,v)|(k.to_owned(),v.write())).collect())})
            }
        }
    }
}

impl Wire for f64 {
    fn read(value: &Value) -> Read<Self> {
        Ok(value.as_f64().unwrap_or(f64::NAN))
    }
    fn write(&self) -> Value {
        json!(self)
    }
}
primitive!(u32);

macro_rules! identity {
    ($($ty:ty),+) => {$(
        impl Wire for $ty {
            fn read(v:&Value)->Read<Self> {
                Self::new(String::read(v)?).map_err(|e|invalid(e.to_string()))
            }
            fn write(&self)->Value {Value::from(self.as_str())}
        }
    )+};
}
identity!(
    ModelId,
    ModelRevision,
    ElementId,
    RelationshipId,
    MemberId,
    ViewId,
    ElementOccurrenceId,
    ConnectorOccurrenceId
);
record!(ElementReference, {model_id:"modelId", id:"id"}, tag "element");
record!(RelationshipReference, {model_id:"modelId", id:"id"}, tag "relationship");
record!(MemberReference, {model_id:"modelId", id:"id"}, tag "member");
impl Wire for Container {
    fn read(v: &Value) -> Read<Self> {
        match ModelEntityReference::read(v)? {
            ModelEntityReference::Element(r) => Ok(Self::Element(r)),
            ModelEntityReference::Model(id) => Ok(Self::Model(id)),
            _ => Err(invalid("expected model or element container")),
        }
    }
    fn write(&self) -> Value {
        match self {
            Self::Element(r) => r.write(),
            Self::Model(id) => json!({"kind":"model","id":id.write()}),
        }
    }
}
impl Wire for ModelProperties {
    fn read(v: &Value) -> Read<Self> {
        let mut properties = Self::default();
        for (k, v) in v
            .as_object()
            .ok_or_else(|| invalid("expected properties"))?
        {
            properties.insert(k, ModelValue::read(v)?);
        }
        Ok(properties)
    }
    fn write(&self) -> Value {
        Value::Object(
            self.iter()
                .map(|(k, v)| (k.to_owned(), v.write()))
                .collect(),
        )
    }
}
record!(ModelElement, {id:"id",type_id:"type",name:"name",container:"container",properties:"properties"});
record!(ModelMember, {id:"id",type_id:"type",name:"name",owner:"owner",properties:"properties"});
record!(ModelRelationship, {id:"id",type_id:"type",source:"source",target:"target",properties:"properties"});
record!(ModelDocument, {
    format_version:"formatVersion", id:"id", revision:"revision", name:"name",profile:"profile",
    elements:"elements", members:"members", relationships:"relationships",
});
record!(MemberReferenceGroup, {members:"members"});
record!(ViewReference, {model_id:"modelId",id:"id"});
record!(ElementOccurrenceReference, {id:"id",view:"view"}, tag "element-occurrence");
record!(OccurrenceAccessibility, {label:"label"}, optional {description:"description"});
record!(ViewBounds, {x:"x",y:"y",width:"width",height:"height"});
record!(ViewPoint, {x:"x",y:"y"});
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
record!(ElementOccurrence, {id:"id",target:"target",bounds:"bounds",overrides:"overrides",accessibility:"accessibility"}, tag "element-occurrence");
record!(ConnectorOccurrence, {
    id:"id",target:"target",source:"source",destination:"destination",waypoints:"waypoints",
    overrides:"overrides",accessibility:"accessibility"
}, tag "connector-occurrence");
record!(DiagramView, {model_id:"modelId",id:"id",name:"name",elements:"elements",connectors:"connectors"});
impl Wire for ViewOccurrenceIdentity {
    fn read(v: &Value) -> Read<Self> {
        match v["kind"].as_str() {
            Some("element-occurrence") => Ok(Self::Element(field(v, "id")?)),
            Some("connector-occurrence") => Ok(Self::Connector(field(v, "id")?)),
            _ => Err(invalid("unknown occurrence kind")),
        }
    }
    fn write(&self) -> Value {
        match self {
            Self::Element(id) => json!({"kind":"element-occurrence","id":id.write()}),
            Self::Connector(id) => json!({"kind":"connector-occurrence","id":id.write()}),
        }
    }
}
primitive!(usize);
impl Wire for PathSegment {
    fn read(v: &Value) -> Read<Self> {
        match v {
            Value::String(s) => Ok(Self::Key(s.clone())),
            _ => Ok(Self::Index(usize::read(v)?)),
        }
    }
    fn write(&self) -> Value {
        match self {
            Self::Key(s) => json!(s),
            Self::Index(i) => json!(i),
        }
    }
}

record!(ModelLocation,{model_id:"modelId",path:"path"},optional{entity:"entity"});
