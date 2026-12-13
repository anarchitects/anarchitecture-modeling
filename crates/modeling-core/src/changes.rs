//! Data for bounded semantic writes and their guards. Execution belongs to the metamodel.
use crate::{ElementReference, MemberId, MemberReference, ModelMember, ModelValue};

#[derive(Clone, Debug, PartialEq)]
pub enum PropertyState {
    Absent,
    Present(ModelValue),
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub enum PropertySubject {
    Element(ElementReference),
    Member(MemberReference),
}

#[derive(Clone, Debug, PartialEq)]
pub enum ModelChange {
    AddMember {
        member: ModelMember,
    },
    UpdateMember {
        expected: ModelMember,
        member: ModelMember,
    },
    SetProperty {
        subject: PropertySubject,
        property: String,
        expected: PropertyState,
        value: ModelValue,
    },
}

#[derive(Clone, Debug, PartialEq)]
pub enum InverseModelChange {
    RemoveAddedMember {
        id: MemberId,
        expected: ModelMember,
    },
    RestoreMember {
        expected: ModelMember,
        value: ModelMember,
    },
    RestoreProperty {
        subject: PropertySubject,
        property: String,
        expected: ModelValue,
        value: PropertyState,
    },
}
