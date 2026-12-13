use super::*;
use modeling_core::*;
use std::collections::BTreeMap;

primitive!(f64);
primitive!(u32);
primitive!(BTreeMap<String,String>);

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
record!(BoundRole, {role:"role",group:"group"});
record!(ConstraintInstance, {definition:"definition",roles:"roles",parameters:"parameters"});
record!(ConstraintBinding, {subject:"subject",instance:"instance"});
record!(RuleRegistration, {pack:"pack",rule:"rule"});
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
enumeration!(PresentationKey,
    "shape"=>Shape,"icon"=>Icon,"fillToken"=>FillToken,"strokeToken"=>StrokeToken,
    "textToken"=>TextToken,"lineStyle"=>LineStyle,"sourceMarker"=>SourceMarker,"targetMarker"=>TargetMarker
);
impl Wire for BTreeMap<PresentationKey, Vec<String>> {
    fn read(v: &Value) -> Read<Self> {
        v.as_object()
            .ok_or_else(|| invalid("expected allowedOverrides"))?
            .iter()
            .map(|(k, v)| Ok((PresentationKey::read(&json!(k))?, Vec::read(v)?)))
            .collect()
    }
    fn write(&self) -> Value {
        Value::Object(
            self.iter()
                .map(|(k, v)| (k.as_str().to_owned(), v.write()))
                .collect(),
        )
    }
}
record!(NotationReference, {pack:"pack",id:"id",version:"version"});
record!(OccurrenceNotationBinding, {view:"view",occurrence:"occurrence",notation:"notation"});
record!(NotationAccessibility, {label_required:"labelRequired",non_color_cue_required:"nonColorCueRequired",minimum_text_contrast:"minimumTextContrast",minimum_graphic_contrast:"minimumGraphicContrast"});
record!(NotationDefinition, {reference:"reference",target_type:"type",defaults:"defaults",allowed_overrides:"allowedOverrides",accessibility:"accessibility"});
record!(HostTheme, {id:"id",tokens:"tokens"});
record!(DocumentSnapshot<Value>, {model:"model",profile:"profile",constraints:"constraints",extensions:"extensions",views:"views",notation_bindings:"notationBindings"});
