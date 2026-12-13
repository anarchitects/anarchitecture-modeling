use serde::Deserialize;
use serde_json::{Map, Value, json};
use std::collections::{BTreeMap, HashSet};
use std::fmt;
use std::path::Path;

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Manifest {
    pub fixture_version: u32,
    pub inputs: String,
    pub suites: Vec<String>,
    pub negative_control: String,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Case {
    pub id: String,
    pub op: String,
    pub args: Vec<Value>,
    pub expect: Option<BTreeMap<String, Value>>,
    #[serde(default)]
    pub absent: Vec<String>,
    pub throws: Option<ExpectedError>,
}

#[derive(Deserialize, Debug, PartialEq)]
#[serde(deny_unknown_fields)]
pub struct ExpectedError {
    pub name: String,
    pub message: String,
}

pub fn read<T: serde::de::DeserializeOwned>(dir: &Path, file: &str) -> Result<T, String> {
    let path = dir.join(file);
    let bytes = std::fs::read(&path).map_err(|e| format!("{}: {e}", path.display()))?;
    serde_json::from_slice(&bytes).map_err(|e| format!("{}: {e}", path.display()))
}

#[derive(Debug)]
pub enum Problem {
    Invalid(String),
    Unavailable(String),
}

impl fmt::Display for Problem {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::Invalid(s) | Self::Unavailable(s) => f.write_str(s),
        }
    }
}

pub fn check_pointer(pointer: &str) -> Result<(), Problem> {
    if !pointer.is_empty() && !pointer.starts_with('/') {
        return Err(Problem::Invalid(format!(
            "invalid JSON Pointer {pointer:?}"
        )));
    }
    let mut bytes = pointer.bytes();
    while let Some(b) = bytes.next() {
        if b == b'~' && !matches!(bytes.next(), Some(b'0' | b'1')) {
            return Err(Problem::Invalid(format!(
                "invalid escape in JSON Pointer {pointer:?}"
            )));
        }
    }
    Ok(())
}

// The caller starts each suite with fresh results. A known unavailable return is
// different from a typo, forward reference, or attempt to read a nonexistent field.
pub struct Scope {
    root: Value,
    pub unavailable: HashSet<String>,
}

impl Scope {
    pub fn from_inputs(pairs: Vec<(String, Value)>) -> Result<Self, Problem> {
        let mut scope = Self {
            root: json!({"data": {}}),
            unavailable: HashSet::new(),
        };
        for (name, expression) in pairs {
            if scope.root["data"].get(&name).is_some() {
                return Err(Problem::Invalid(format!("duplicate input {name:?}")));
            }
            let value = scope.resolve(&expression)?;
            scope.root["data"][name] = value;
        }
        Ok(scope)
    }

    pub fn begin_suite(&mut self) {
        self.root["results"] = json!({});
        self.unavailable.clear();
    }

    pub fn save(&mut self, id: &str, value: Value) {
        self.root["results"][id] = value;
    }

    pub fn resolve(&self, expression: &Value) -> Result<Value, Problem> {
        match expression {
            Value::Array(items) => items.iter().map(|item| self.resolve(item)).collect(),
            Value::Object(object) => {
                let mut fields = Map::new();
                for (key, value) in object.iter().filter(|(k, _)| *k != "$ref") {
                    fields.insert(key.clone(), self.resolve(value)?);
                }
                let Some(reference) = object.get("$ref") else {
                    return Ok(Value::Object(fields));
                };
                let pointer = reference
                    .as_str()
                    .ok_or_else(|| Problem::Invalid("$ref must be a JSON Pointer string".into()))?;
                check_pointer(pointer)?;
                if let Some(key) = pointer
                    .strip_prefix("/results/")
                    .and_then(|s| s.split('/').next())
                {
                    let id = key.replace("~1", "/").replace("~0", "~");
                    if self.unavailable.contains(&id) {
                        return Err(Problem::Unavailable(format!(
                            "prerequisite {id:?} has no available return"
                        )));
                    }
                }
                let mut base = self.root.pointer(pointer).cloned().ok_or_else(|| {
                    Problem::Invalid(format!("unknown fixture reference {pointer:?}"))
                })?;
                if !fields.is_empty() {
                    base.as_object_mut()
                        .ok_or_else(|| {
                            Problem::Invalid(format!(
                                "object required for overrides at {pointer:?}"
                            ))
                        })?
                        .extend(fields);
                }
                Ok(base)
            }
            other => Ok(other.clone()),
        }
    }
}

/// Convert the lossless fixture representation into real bytes without interpreting UTF-8.
pub fn raw_bytes(value: &Value) -> Result<Vec<u8>, Problem> {
    let text = value
        .as_str()
        .ok_or_else(|| Problem::Invalid("expected a hexadecimal byte string".into()))?;
    let digit = |b| match b {
        b'0'..=b'9' => Ok(b - b'0'),
        b'a'..=b'f' => Ok(b - b'a' + 10),
        _ => Err(Problem::Invalid(
            "expected lowercase hexadecimal bytes".into(),
        )),
    };
    let (pairs, remainder) = text.as_bytes().as_chunks::<2>();
    if !remainder.is_empty() {
        return Err(Problem::Invalid("incomplete hexadecimal byte".into()));
    }
    pairs
        .iter()
        .map(|p| Ok((digit(p[0])? << 4) | digit(p[1])?))
        .collect()
}

// JSON numeric equality also admits 1 and 1.0, without rounding distinct integers together.
pub fn same(actual: &Value, expected: &Value) -> bool {
    match (actual, expected) {
        (Value::Number(a), Value::Number(b)) => match (a.as_i128(), b.as_i128()) {
            (Some(x), Some(y)) => x == y,
            (None, None) => a.as_f64() == b.as_f64(),
            (Some(i), None) => b
                .as_f64()
                .is_some_and(|f| f.fract() == 0.0 && f as i128 == i),
            (None, Some(i)) => a
                .as_f64()
                .is_some_and(|f| f.fract() == 0.0 && f as i128 == i),
        },
        (Value::Array(a), Value::Array(b)) => {
            a.len() == b.len() && a.iter().zip(b).all(|(x, y)| same(x, y))
        }
        (Value::Object(a), Value::Object(b)) => {
            a.len() == b.len() && a.iter().all(|(k, v)| b.get(k).is_some_and(|w| same(v, w)))
        }
        _ => actual == expected,
    }
}
