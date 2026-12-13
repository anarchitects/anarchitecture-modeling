use super::*;
use crate::guards::{same_member, same_properties, same_property_state, same_value};
use std::fmt::Write;

// The wire identity is the compact JSON array of strings used by the public reference.
fn string_tuple(parts: &[&str]) -> String {
    write_tuple(parts.iter().map(|part| part.chars().map(Ok)))
}

fn write_tuple<I>(parts: impl Iterator<Item = I>) -> String
where
    I: Iterator<Item = Result<char, std::char::DecodeUtf16Error>>,
{
    let mut out = String::from("[");
    for (i, part) in parts.enumerate() {
        if i > 0 {
            out.push(',');
        }
        out.push('"');
        for unit in part {
            let c = match unit {
                Ok(c) => c,
                Err(err) => {
                    write!(out, "\\u{:04x}", err.unpaired_surrogate()).unwrap();
                    continue;
                }
            };
            match c {
                '"' => out.push_str("\\\""),
                '\\' => out.push_str("\\\\"),
                '\n' => out.push_str("\\n"),
                '\r' => out.push_str("\\r"),
                '\t' => out.push_str("\\t"),
                '\u{8}' => out.push_str("\\b"),
                '\u{c}' => out.push_str("\\f"),
                c if c < ' ' => write!(out, "\\u{:04x}", c as u32).unwrap(),
                c => out.push(c),
            }
        }
        out.push('"');
    }
    out.push(']');
    out
}
pub fn generated_member_identity(
    model_id: &str,
    subject_id: &str,
    pack_id: &str,
    rule_id: &str,
    output_key: &str,
) -> MemberId {
    let tuple = string_tuple(&[model_id, subject_id, pack_id, rule_id, output_key]);
    MemberId::new(format!("generated:{tuple}")).expect("prefixed identity")
}
/// JSON string tuples retain standalone JavaScript surrogate code units as escapes.
pub fn generated_member_identity_utf16(parts: [&[u16]; 5]) -> MemberId {
    let tuple = write_tuple(
        parts
            .into_iter()
            .map(|part| char::decode_utf16(part.iter().copied())),
    );
    MemberId::new(format!("generated:{tuple}")).expect("prefixed identity")
}
impl ChangeTarget {
    pub(super) fn key(&self) -> String {
        match self {
            Self::Member(id) => string_tuple(&["member", id.as_str()]),
            Self::Property { subject, property } => {
                let (model, kind, id) = match subject {
                    PropertySubject::Element(r) => (&r.model_id, "element", r.id.as_str()),
                    PropertySubject::Member(r) => (&r.model_id, "member", r.id.as_str()),
                };
                string_tuple(&["property", model.as_str(), kind, id, property])
            }
        }
    }
    pub(crate) fn current(&self, model: &ModelDocument) -> ChangeSnapshot {
        match self {
            Self::Member(id) => model
                .members
                .iter()
                .find(|m| m.id == *id)
                .cloned()
                .map(ChangeSnapshot::Member),
            Self::Property { subject, property } => {
                let props = match subject {
                    PropertySubject::Element(r) if r.model_id == model.id => model
                        .elements
                        .iter()
                        .find(|e| e.id == r.id)
                        .map(|e| &e.properties),
                    PropertySubject::Member(r) if r.model_id == model.id => model
                        .members
                        .iter()
                        .find(|e| e.id == r.id)
                        .map(|e| &e.properties),
                    _ => None,
                };
                props
                    .and_then(|p| p.get(property))
                    .cloned()
                    .map(ChangeSnapshot::Property)
            }
        }
        .unwrap_or(ChangeSnapshot::Absent)
    }
}
pub(crate) fn target(change: &ModelChange) -> ChangeTarget {
    match change {
        ModelChange::SetProperty {
            subject, property, ..
        } => ChangeTarget::Property {
            subject: subject.clone(),
            property: property.clone(),
        },
        ModelChange::AddMember { member } | ModelChange::UpdateMember { member, .. } => {
            ChangeTarget::Member(member.id.clone())
        }
    }
}
impl PartialEq for ChangeSnapshot {
    fn eq(&self, other: &Self) -> bool {
        match (self, other) {
            (Self::Absent, Self::Absent) => true,
            (Self::Member(a), Self::Member(b)) => same_member(a, b),
            (Self::Property(a), Self::Property(b)) => same_value(a, b),
            _ => false,
        }
    }
}
impl From<&PropertyState> for ChangeSnapshot {
    fn from(p: &PropertyState) -> Self {
        match p {
            PropertyState::Absent => Self::Absent,
            PropertyState::Present(v) => Self::Property(v.clone()),
        }
    }
}
impl PartialEq for MemberTemplate {
    fn eq(&self, other: &Self) -> bool {
        self.key == other.key
            && self.name == other.name
            && self.member_type == other.member_type
            && same_properties(&self.properties, &other.properties)
    }
}
impl PartialEq for PlannedChange {
    fn eq(&self, other: &Self) -> bool {
        self.origin == other.origin
            && match (&self.change, &other.change) {
                (ModelChange::AddMember { member: a }, ModelChange::AddMember { member: b }) => {
                    same_member(a, b)
                }
                (
                    ModelChange::UpdateMember {
                        member: a,
                        expected: x,
                    },
                    ModelChange::UpdateMember {
                        member: b,
                        expected: y,
                    },
                ) => same_member(a, b) && same_member(x, y),
                (
                    ModelChange::SetProperty {
                        subject: a,
                        property: k,
                        expected: x,
                        value: v,
                    },
                    ModelChange::SetProperty {
                        subject: b,
                        property: l,
                        expected: y,
                        value: w,
                    },
                ) => a == b && k == l && same_property_state(x, y) && same_value(v, w),
                _ => false,
            }
    }
}
