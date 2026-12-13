pub(crate) mod assessment;
pub(crate) mod authoring;
pub(crate) mod codec;
pub(crate) mod comparison;
pub(crate) mod sessions;
pub(crate) mod wire;
use super::{Outcome, Problem, same};
pub(crate) use assessment::assess;
use modeling_metamodel::*;
use serde_json::{Value, json};
use wire::{Read, Wire};

pub(crate) fn args<A: Wire, B: Wire>(args: &[Value]) -> Read<(A, B)> {
    let [a, b] = args else {
        return Err(Problem::Invalid("expected two metamodel arguments".into()));
    };
    Ok((read_argument(a)?, read_argument(b)?))
}

// A future manifest can contain fields that this adapter cannot represent.
// Fail the case instead of silently discarding them at the native boundary.
pub(crate) fn read_argument<T: Wire>(input: &Value) -> Read<T> {
    if super::REQUIRE_LOSSLESS_PROJECTION {
        read_exact(input)
    } else {
        T::read(input)
    }
}
fn read_exact<T: Wire>(input: &Value) -> Read<T> {
    let parsed = T::read(input)?;
    if !same(input, &parsed.write()) {
        return Err(Problem::Invalid(
            "metamodel argument cannot be represented losslessly".into(),
        ));
    }
    Ok(parsed)
}
pub(crate) fn result<T: Wire>(result: MetamodelResult<T>) -> Outcome {
    Outcome::Returned(match result {
        Ok(value) => json!({"ok":true,"value":value.write()}),
        Err(diagnostics) => {
            let diagnostics: Vec<_> = diagnostics
                .iter()
                .map(|d| {
                    json!({
                        "code": d.code, "path": d.path, "message": d.message
                    })
                })
                .collect();
            json!({ "ok": false, "diagnostics": diagnostics })
        }
    })
}
pub fn resolve(input: &[Value]) -> Read<Outcome> {
    let (composition, reference) = args(input)?;
    Ok(result(resolve_type_definition(&composition, &reference)))
}

pub(crate) fn extension_result(support: &ExtensionSupport<Value>) -> Value {
    let status = match support.status {
        Registration::Supported => "supported",
        Registration::Unsupported => "unsupported",
    };
    let validation = match support.semantic_validation {
        SemanticValidation::NotPerformed => "not-performed",
    };
    json!({"status":status,"semanticValidation":validation,"envelope":support.envelope.write()})
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn unmapped_input_fields_cannot_silently_disappear() {
        let input = json!({"id":"example","version":"1","selections":[],"unknown":true});
        assert!(read_exact::<ProfileDefinition>(&input).is_err());
    }
}
