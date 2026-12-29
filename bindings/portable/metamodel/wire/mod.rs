//! Conversion between portable JSON and the native, dependency-free manifest types.
use super::Problem;
use modeling_core::*;
use modeling_metamodel::*;
use serde_json::{Value, json};

include!("../../core/wire.rs");
enumeration!(Dimension,
    "abstraction" => Abstraction,
    "method" => Method,
    "processing-architecture" => ProcessingArchitecture,
    "provenance" => Provenance,
    "target" => Target,
);
enumeration!(Implementation, "complete" => Complete, "scaffold" => Scaffold);
enumeration!(TypeKind, "element" => Element, "member" => Member, "relationship" => Relationship);
enumeration!(ScalarType, "string" => String, "number" => Number, "boolean" => Boolean, "null" => Null);

record!(PackReference, { id: "id", version: "version", contract_version: "contractVersion" });
record!(TypeReference, { id: "id", kind: "kind", pack: "pack" });
record!(ConstraintReference, { id: "id", pack: "pack" });
record!(Cardinality, { min: "min", max: "max" });
record!(EndpointRole, { role: "role", types: "types" });
record!(EndpointPair, { source: "source", target: "target" });
record!(MemberRole, {
    id: "id", member_types: "memberTypes", cardinality: "cardinality",
    ordered: "ordered", distinct: "distinct",
});
record!(RuleReference, { id: "id", version: "version", operator: "operator" });
record!(MemberReferenceRole, { property: "property", binding: "binding", role: "role" });
record!(ConstraintDefinition, {
    id: "id", mandatory: "mandatory", roles: "roles", rule: "rule",
}, optional { member_reference: "memberReference" });
record!(TypeDefinition, { id: "id", properties: "properties", constraints: "constraints" }, flatten shape);
record!(PackDefinition, {
    display_name: "displayName",
    implementation: "implementation",
    dimensions: "dimensions",
    requires: "requires",
    conflicts: "conflicts",
    types: "types",
    constraints: "constraints",
    extensions: "extensions",
}, flatten pin, optional { additive_profile: "additiveProfile" });
record!(AdditiveProfile, { targets: "targets", properties: "properties" });
record!(ProfileDefinition, { selections: "selections" }, flatten identity);
record!(Selection, { dimension: "dimension", pack: "pack" });
record!(ComposedProfile, { profile: "profile", packs: "packs" });
record!(ExtensionEnvelope<Value>, { pack: "pack", extension: "extension", payload: "payload" });

impl Wire for Value {
    fn read(v: &Value) -> Read<Self> {
        Ok(v.clone())
    }
    fn write(&self) -> Value {
        self.clone()
    }
}
impl Wire for TypeShape {
    fn read(v: &Value) -> Read<Self> {
        Ok(match field(v, "kind")? {
            TypeKind::Element => Self::Element,
            TypeKind::Member => Self::Member {
                owners: field(v, "owners")?,
            },
            TypeKind::Relationship => Self::Relationship {
                endpoint_pairs: field(v, "endpointPairs")?,
            },
        })
    }
    fn write(&self) -> Value {
        match self {
            Self::Element => json!({"kind":"element"}),
            Self::Member { owners } => json!({"kind":"member","owners":owners.write()}),
            Self::Relationship { endpoint_pairs } => {
                json!({"kind":"relationship","endpointPairs":endpoint_pairs.write()})
            }
        }
    }
}
impl Wire for ReferenceTarget {
    fn read(v: &Value) -> Read<Self> {
        if v["kind"] == "model" {
            Ok(Self::Model)
        } else {
            Ok(Self::Typed {
                kind: field(v, "kind")?,
                types: field(v, "types")?,
            })
        }
    }
    fn write(&self) -> Value {
        match self {
            Self::Model => json!({"kind":"model"}),
            Self::Typed { kind, types } => json!({"kind":kind.write(),"types":types.write()}),
        }
    }
}
impl Wire for ValueDefinition {
    fn read(v: &Value) -> Read<Self> {
        match v["kind"].as_str() {
            Some("scalar") => Ok(Self::Scalar {
                value_type: field(v, "valueType")?,
                permitted_values: optional(v, "permittedValues")?,
            }),
            Some("record") => Ok(Self::Record {
                fields: field(v, "fields")?,
            }),
            Some("list") => Ok(Self::List {
                items: Box::new(field(v, "items")?),
                cardinality: field(v, "cardinality")?,
            }),
            Some("reference") => Ok(Self::Reference(field(v, "target")?)),
            _ => Err(invalid("unknown value definition kind")),
        }
    }
    fn write(&self) -> Value {
        match self {
            Self::Scalar {
                value_type,
                permitted_values,
            } => {
                let mut out = json!({"kind":"scalar","valueType":value_type.write()});
                write_optional(&mut out, "permittedValues", permitted_values);
                out
            }
            Self::Record { fields } => json!({"kind":"record","fields":fields.write()}),
            Self::List { items, cardinality } => {
                json!({"kind":"list","items":items.write(),"cardinality":cardinality.write()})
            }
            Self::Reference(target) => json!({"kind":"reference","target":target.write()}),
        }
    }
}
impl Wire for PropertyDefinition {
    fn read(v: &Value) -> Read<Self> {
        Ok(Self {
            id: field(v, "id")?,
            required: field(v, "required")?,
            value: field(v, "value")?,
            default_value: optional(v, "defaultValue")?,
            external_reference: v
                .get("externalReference")
                .map(|m| field(m, "version"))
                .transpose()?,
        })
    }
    fn write(&self) -> Value {
        let mut out = json!({"id":self.id,"required":self.required,"value":self.value.write()});
        write_optional(&mut out, "defaultValue", &self.default_value);
        if let Some(version) = &self.external_reference {
            out["externalReference"] = json!({"version":version});
        }
        out
    }
}
include!("../../core/model.rs");
mod document;
mod evidence;
pub(crate) use evidence::read_evidence;
mod plans;
mod sessions;

record!(MissingPropertySelector, {target_type:"type", property:"property"});
record!(AuthoringPolicy, {id:"id", version:"version", contract_version:"contractVersion", profile:"profile", allow_missing:"allowMissing"});
record!(AuthoringBinding, {policy:"policy", definition_key:"definitionKey"});
record!(AuthoringDeficiency, {entity:"entity", property:"property", target_type:"type", policy:"policy"});
record!(AuthoringCheckpoint<Value>, {document:"document",binding:"binding",import_command_id:"importCommandId"});
record!(AuthoringSession<Value>, {checkpoint:"checkpoint",history:"history"});
record!(AuthoringCommand, {command:"command",binding:"binding"});
