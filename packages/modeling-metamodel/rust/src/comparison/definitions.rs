//! Normalize only definition collections declared unordered in contract 1.
//! In particular, a default ModelValue can itself contain an ordered property list.
use super::*;
use DocumentJson::{Bool, Null, Number, Object};
use data::{object, plain, text, unordered};

fn cardinality(c: &Cardinality) -> DocumentJson {
    object([
        ("min", Number(c.min as f64)),
        ("max", c.max.map_or(Null, |v| Number(v as f64))),
    ])
}
fn property(p: &mut PropertyDefinition) -> DocumentJson {
    let mut fields = vec![
        ("id".into(), text(&p.id)),
        ("required".into(), Bool(p.required)),
        ("value".into(), value_definition(&mut p.value)),
    ];
    if let Some(v) = &p.default_value {
        fields.push(("defaultValue".into(), v.document_data()));
    }
    if let Some(v) = &p.external_reference {
        fields.push(("externalReference".into(), object([("version", text(v))])));
    }
    Object(fields)
}
fn value_definition(d: &mut ValueDefinition) -> DocumentJson {
    match d {
        ValueDefinition::Scalar {
            value_type,
            permitted_values,
        } => {
            let name = match value_type {
                ScalarType::Number => "number",
                ScalarType::String => "string",
                ScalarType::Boolean => "boolean",
                ScalarType::Null => "null",
            };
            let mut fields = vec![
                ("kind".into(), text("scalar")),
                ("valueType".into(), text(name)),
            ];
            if let Some(values) = permitted_values {
                fields.push(("permittedValues".into(), unordered(values, plain)));
            }
            Object(fields)
        }
        ValueDefinition::Reference(target) => {
            let target = match target {
                ReferenceTarget::Model => object([("kind", text("model"))]),
                ReferenceTarget::Typed { kind, types } => object([
                    ("kind", text(kind.as_str())),
                    ("types", unordered(types, plain)),
                ]),
            };
            object([("kind", text("reference")), ("target", target)])
        }
        ValueDefinition::List {
            items,
            cardinality: bounds,
        } => object([
            ("kind", text("list")),
            ("items", value_definition(items)),
            ("cardinality", cardinality(bounds)),
        ]),
        ValueDefinition::Record { fields } => object([
            ("kind", text("record")),
            ("fields", unordered(fields, property)),
        ]),
    }
}
fn endpoint(r: &mut EndpointRole) -> DocumentJson {
    object([
        ("role", text(&r.role)),
        ("types", unordered(&mut r.types, plain)),
    ])
}
fn type_def(t: &mut TypeDefinition) -> DocumentJson {
    let mut fields = vec![
        ("id".into(), text(&t.id)),
        ("kind".into(), text(t.shape.kind().as_str())),
        ("properties".into(), unordered(&mut t.properties, property)),
        ("constraints".into(), unordered(&mut t.constraints, plain)),
    ];
    match &mut t.shape {
        TypeShape::Element => {}
        TypeShape::Member { owners } => fields.push(("owners".into(), unordered(owners, plain))),
        TypeShape::Relationship { endpoint_pairs } => fields.push((
            "endpointPairs".into(),
            unordered(endpoint_pairs, |p| {
                object([
                    ("source", endpoint(&mut p.source)),
                    ("target", endpoint(&mut p.target)),
                ])
            }),
        )),
    }
    Object(fields)
}
fn constraint(d: &mut ConstraintDefinition) -> DocumentJson {
    let roles = unordered(&mut d.roles, |r| {
        object([
            ("id", text(&r.id)),
            ("ordered", Bool(r.ordered)),
            ("distinct", Bool(r.distinct)),
            ("cardinality", cardinality(&r.cardinality)),
            ("memberTypes", unordered(&mut r.member_types, plain)),
        ])
    });
    let mut fields = vec![
        ("id".into(), text(&d.id)),
        ("mandatory".into(), Bool(d.mandatory)),
        ("rule".into(), d.rule.document_data()),
        ("roles".into(), roles),
    ];
    if let Some(check) = &d.member_reference {
        fields.push((
            "memberReference".into(),
            object([
                ("property", text(&check.property)),
                ("binding", check.binding.document_data()),
                ("role", text(&check.role)),
            ]),
        ));
    }
    Object(fields)
}
pub(crate) fn pack(p: &mut PackDefinition) -> DocumentJson {
    let mut fields = vec![
        ("id".into(), text(&p.pin.id)),
        ("version".into(), text(&p.pin.version)),
        ("contractVersion".into(), text(&p.pin.contract_version)),
        ("displayName".into(), text(&p.display_name)),
        (
            "implementation".into(),
            text(match p.implementation {
                Implementation::Complete => "complete",
                Implementation::Scaffold => "scaffold",
            }),
        ),
        ("dimensions".into(), unordered(&mut p.dimensions, plain)),
        ("requires".into(), unordered(&mut p.requires, plain)),
        ("conflicts".into(), unordered(&mut p.conflicts, plain)),
        ("types".into(), unordered(&mut p.types, type_def)),
        (
            "constraints".into(),
            unordered(&mut p.constraints, constraint),
        ),
        ("extensions".into(), unordered(&mut p.extensions, plain)),
    ];
    if let Some(a) = &mut p.additive_profile {
        fields.push((
            "additiveProfile".into(),
            object([
                ("targets", unordered(&mut a.targets, plain)),
                ("properties", unordered(&mut a.properties, property)),
            ]),
        ));
    }
    Object(fields)
}
pub(crate) fn registration(r: &mut RuleRegistration) -> DocumentJson {
    object([
        ("pack", r.pack.document_data()),
        ("rule", r.rule.document_data()),
    ])
}
