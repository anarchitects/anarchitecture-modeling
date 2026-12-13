//! Conversion between portable JSON and the native, dependency-free manifest types.
use super::super::fixture::Problem;
use modeling_core::{
    ElementId, MemberId, ModelEntityReference, ModelId, ModelProfile, ModelProperties, ModelValue,
    RelationshipId, Scalar, ScopedReference,
};
use modeling_metamodel::*;
use serde_json::{Value, json};

pub(super) type Read<T> = Result<T, Problem>;
fn invalid(message: impl Into<String>) -> Problem {
    Problem::Invalid(message.into())
}
pub(super) trait Wire: Sized {
    fn read(v: &Value) -> Read<Self>;
    fn write(&self) -> Value;
}
fn field<T: Wire>(v: &Value, key: &str) -> Read<T> {
    T::read(
        v.get(key)
            .ok_or_else(|| invalid(format!("missing manifest field {key}")))?,
    )
}
fn optional<T: Wire>(v: &Value, key: &str) -> Read<Option<T>> {
    v.get(key).map(T::read).transpose()
}
fn write_optional<T: Wire>(out: &mut Value, key: &str, value: &Option<T>) {
    if let Some(value) = value {
        out[key] = value.write();
    }
}
impl<T: Wire> Wire for Vec<T> {
    fn read(v: &Value) -> Read<Self> {
        v.as_array()
            .ok_or_else(|| invalid("expected an array"))?
            .iter()
            .map(T::read)
            .collect()
    }
    fn write(&self) -> Value {
        Value::Array(self.iter().map(T::write).collect())
    }
}
macro_rules! primitive {
    ($ty:ty) => {
        impl Wire for $ty {
            fn read(v: &Value) -> Read<Self> {
                serde_json::from_value(v.clone()).map_err(|e| invalid(e.to_string()))
            }
            fn write(&self) -> Value {
                json!(self)
            }
        }
    };
}
primitive!(String);
primitive!(bool);
primitive!(u64);
primitive!(Option<u64>);
macro_rules! enumeration {
    ($ty:ty, $($text:literal => $variant:ident),+ $(,)?) => {
        impl Wire for $ty {
            fn read(value: &Value) -> Read<Self> {
                match value.as_str() {
                    $(Some($text) => Ok(Self::$variant),)+
                    _ => Err(invalid(format!("invalid {}: {value}", stringify!($ty)))),
                }
            }

            fn write(&self) -> Value {
                Value::from(match self { $(Self::$variant => $text,)+ })
            }
        }
    };
}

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

// A single field mapping serves both directions. Flattened fields share the
// containing object, as pack references do in the fixture contract.
macro_rules! record {
    ($ty:ty, { $($member:ident : $key:literal),* $(,)? }
        $(, tag $kind:literal)?
        $(, flatten $base:ident)?
        $(, optional { $($opt:ident : $opt_key:literal),* })?
    ) => {
        impl Wire for $ty {
            fn read(value: &Value) -> Read<Self> {
                $(if value.get("kind").and_then(Value::as_str) != Some($kind) {
                    return Err(invalid(concat!("expected ", $kind)));
                })?
                Ok(Self {
                    $($member: field(value, $key)?,)*
                    $($base: Wire::read(value)?,)?
                    $( $( $opt: optional(value, $opt_key)?, )* )?
                })
            }

            fn write(&self) -> Value {
                let mut out = record!(@base self $($base)?);
                $(out["kind"] = Value::from($kind);)?
                $(out[$key] = self.$member.write();)*
                $( $( write_optional(&mut out, $opt_key, &self.$opt); )* )?
                out
            }
        }
    };
    (@base $value:ident $base:ident) => { $value.$base.write() };
    (@base $value:ident) => { json!({}) };
}

record!(ModelProfile, { id: "id", version: "version" });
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
record!(ConstraintDefinition, { id: "id", mandatory: "mandatory", roles: "roles", rule: "rule" });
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
            _ => Err(invalid("expected scalar")),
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
impl Wire for ModelEntityReference {
    fn read(v: &Value) -> Read<Self> {
        let id: String = field(v, "id")?;
        let err = |e: modeling_core::IdentityError| invalid(e.to_string());
        if v["kind"] == "model" {
            return Ok(Self::Model(ModelId::new(id).map_err(err)?));
        }
        let model_id = ModelId::new(field::<String>(v, "modelId")?).map_err(err)?;
        Ok(match field(v, "kind")? {
            TypeKind::Element => Self::Element(ScopedReference {
                model_id,
                id: ElementId::new(id).map_err(err)?,
            }),
            TypeKind::Member => Self::Member(ScopedReference {
                model_id,
                id: MemberId::new(id).map_err(err)?,
            }),
            TypeKind::Relationship => Self::Relationship(ScopedReference {
                model_id,
                id: RelationshipId::new(id).map_err(err)?,
            }),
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

mod document;
mod evidence;
pub(super) use evidence::read_evidence;
mod plans;
mod sessions;

record!(MissingPropertySelector, {target_type:"type", property:"property"});
record!(AuthoringPolicy, {id:"id", version:"version", contract_version:"contractVersion", profile:"profile", allow_missing:"allowMissing"});
record!(AuthoringBinding, {policy:"policy", definition_key:"definitionKey"});
record!(AuthoringDeficiency, {entity:"entity", property:"property", target_type:"type", policy:"policy"});
record!(AuthoringCheckpoint<Value>, {document:"document",binding:"binding",import_command_id:"importCommandId"});
record!(AuthoringSession<Value>, {checkpoint:"checkpoint",history:"history"});
record!(AuthoringCommand, {command:"command",binding:"binding"});
