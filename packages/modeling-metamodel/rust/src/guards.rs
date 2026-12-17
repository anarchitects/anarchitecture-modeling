//! Exact equality for authored edit guards, generated changes and receipt replay.
use anarchitects_modeling_core::*;

pub(crate) fn subject_reference(s: &PropertySubject) -> ModelEntityReference {
    match s {
        PropertySubject::Element(r) => ModelEntityReference::Element(r.clone()),
        PropertySubject::Member(r) => ModelEntityReference::Member(r.clone()),
    }
}
// Guards and receipts use SameValue for numbers, including signed zero. Property maps
// compare by key; list and rule member order are significant.
pub(crate) fn same_value(a: &ModelValue, b: &ModelValue) -> bool {
    match (a, b) {
        (ModelValue::Scalar(Scalar::Number(x)), ModelValue::Scalar(Scalar::Number(y))) => {
            same_number(*x, *y)
        }
        (ModelValue::Record(x), ModelValue::Record(y)) => same_properties(x, y),
        (ModelValue::List(x), ModelValue::List(y)) => {
            x.len() == y.len() && x.iter().zip(y).all(|(a, b)| same_value(a, b))
        }
        _ => a == b,
    }
}
pub(crate) fn same_properties(a: &ModelProperties, b: &ModelProperties) -> bool {
    a.iter().count() == b.iter().count()
        && a.iter()
            .all(|(k, v)| b.get(k).is_some_and(|other| same_value(v, other)))
}
pub(crate) fn same_member(a: &ModelMember, b: &ModelMember) -> bool {
    a.id == b.id
        && a.type_id == b.type_id
        && a.name == b.name
        && a.owner == b.owner
        && same_properties(&a.properties, &b.properties)
}
pub(crate) fn same_property_state(left: &PropertyState, right: &PropertyState) -> bool {
    match (left, right) {
        (PropertyState::Absent, PropertyState::Absent) => true,
        (PropertyState::Present(a), PropertyState::Present(b)) => same_value(a, b),
        _ => false,
    }
}

pub(crate) fn same_number(a: f64, b: f64) -> bool {
    a.to_bits() == b.to_bits() || a.is_nan() && b.is_nan()
}
