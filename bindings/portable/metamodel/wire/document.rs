use super::*;
use std::collections::BTreeMap;

primitive!(BTreeMap<String,String>);
record!(BoundRole, {role:"role",group:"group"});
record!(ConstraintInstance, {definition:"definition",roles:"roles",parameters:"parameters"});
record!(ConstraintBinding, {subject:"subject",instance:"instance"});
record!(RuleRegistration, {pack:"pack",rule:"rule"});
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
