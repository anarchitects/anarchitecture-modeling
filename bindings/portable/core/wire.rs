pub(crate) type Read<T> = Result<T, Problem>;
pub(crate) fn invalid(message: impl Into<String>) -> Problem {
    Problem::Invalid(message.into())
}
pub(crate) trait Wire: Sized {
    fn read(v: &Value) -> Read<Self>;
    fn write(&self) -> Value;
}
pub(crate) fn field<T: Wire>(v: &Value, key: &str) -> Read<T> {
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
