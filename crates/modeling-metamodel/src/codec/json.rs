use super::*;
use std::collections::HashSet;
mod parser;
mod writer;
pub(super) use parser::Parser;
pub(super) use writer::write_json;

/// Ordered, data-only JSON. Opaque extension payloads retain array and property order.
#[derive(Clone, Debug, PartialEq)]
pub enum DocumentJson {
    Null,
    Bool(bool),
    Number(f64),
    String(String),
    Array(Vec<Self>),
    Object(Vec<(String, Self)>),
}
impl DocumentJson {
    pub(super) fn into_field(self, key: &str) -> Option<Self> {
        match self {
            Self::Object(fields) => fields.into_iter().find(|(k, _)| k == key).map(|(_, v)| v),
            _ => None,
        }
    }
    pub fn get(&self, key: &str) -> Option<&Self> {
        match self {
            Self::Object(fields) => fields.iter().find(|(k, _)| k == key).map(|(_, v)| v),
            _ => None,
        }
    }
}
// Children are borrowed and expanded only after the parent has passed its bounds.
pub(super) enum Node<'a> {
    Null,
    Bool(bool),
    Number(f64),
    Text(&'a str),
    Child(&'a dyn Wire),
    Array(usize, Box<dyn Iterator<Item = Node<'a>> + 'a>),
    Object(usize, Box<dyn Iterator<Item = (&'a str, Node<'a>)> + 'a>),
}
pub(super) fn object<'a, const N: usize>(fields: [(&'a str, Node<'a>); N]) -> Node<'a> {
    Node::Object(N, Box::new(fields.into_iter()))
}
impl Wire for DocumentJson {
    fn read(c: Cursor) -> Result<Self, CodecFailure> {
        Ok(c.value.clone())
    }
    fn node(&self) -> Node<'_> {
        match self {
            Self::Null => Node::Null,
            Self::Bool(b) => Node::Bool(*b),
            Self::Number(n) => Node::Number(*n),
            Self::String(s) => Node::Text(s),
            Self::Array(a) => a.node(),
            Self::Object(fields) => Node::Object(
                fields.len(),
                Box::new(fields.iter().map(|(k, v)| (k.as_str(), Node::Child(v)))),
            ),
        }
    }
}
fn check_key(k: &str, path: &[PathSegment]) -> Result<(), CodecFailure> {
    if matches!(k, "constructor" | "prototype" | "__proto__") {
        Err(corrupt(
            "codec.unsafe-key",
            path,
            "Prototype-sensitive keys are forbidden, including in opaque payloads.",
        ))
    } else {
        Ok(())
    }
}
fn check_number(n: f64, path: &[PathSegment]) -> Result<(), CodecFailure> {
    if !n.is_finite() || n.to_bits() == (-0.0f64).to_bits() || n.abs() > 9007199254740991. {
        Err(corrupt(
            "codec.number",
            path,
            "Use finite JSON numbers, safe integers and positive zero; lossy numbers are not normalized.",
        ))
    } else {
        Ok(())
    }
}
// Shortest round-tripping decimal, with nearest/even rounding and ECMAScript's
// fixed/exponential cutover. Rust Display differs on decimal tie cases.
pub(crate) fn spelling(n: f64) -> String {
    if n.fract() == 0. && n.abs() <= 9_007_199_254_740_991. {
        return format!("{n:.0}");
    }
    let shortest = format!("{n:e}");
    let (mantissa, _) = shortest.split_once('e').expect("scientific format");
    let precision = mantissa
        .split_once('.')
        .map_or(0, |(_, fraction)| fraction.len());
    // At powers of two the rounding interval can be asymmetric. Keep the
    // shortest round-tripping value when rounding to nearest lands outside it.
    let nearest_even = format!("{n:.precision$e}");
    let shortest = if nearest_even.parse::<f64>() == Ok(n) {
        nearest_even
    } else {
        shortest
    };
    let (mantissa, exponent) = shortest.split_once('e').expect("scientific format");
    let exponent: i32 = exponent.parse().expect("finite exponent");
    if exponent >= 21 {
        return format!("{mantissa}e+{exponent}");
    }
    if exponent < -6 {
        return shortest;
    }
    let sign = if n < 0. { "-" } else { "" };
    let digits = mantissa.trim_start_matches('-').replace('.', "");
    let split = exponent + 1;
    if split <= 0 {
        format!("{sign}0.{}{digits}", "0".repeat((-split) as usize))
    } else if (split as usize) < digits.len() {
        format!(
            "{sign}{}.{}",
            &digits[..split as usize],
            &digits[split as usize..]
        )
    } else {
        format!(
            "{sign}{digits}{}",
            "0".repeat(split as usize - digits.len())
        )
    }
}
fn decimal(s: &str) -> (bool, String, i64) {
    let neg = s.starts_with('-');
    let s = s.trim_start_matches('-');
    let (m, e) = s.split_once(['e', 'E']).unwrap_or((s, "0"));
    let digits = m.replace('.', "");
    let digits = digits.trim_start_matches('0');
    if digits.is_empty() {
        return (neg, String::new(), 0);
    }
    let trimmed = digits.trim_end_matches('0');
    let power = e.parse::<i64>().unwrap_or(if e.starts_with('-') {
        i64::MIN
    } else {
        i64::MAX
    });
    let fraction = m.split_once('.').map_or(0, |(_, x)| x.len());
    (
        neg,
        trimmed.into(),
        power
            .saturating_sub(fraction as i64)
            .saturating_add((digits.len() - trimmed.len()) as i64),
    )
}
// ECMAScript enumerates canonical array-index keys first, in numeric order.
fn array_index(k: &str) -> u32 {
    if k.len() > 10 || k.len() > 1 && k.starts_with('0') || !k.bytes().all(|b| b.is_ascii_digit()) {
        return u32::MAX;
    }
    k.parse().unwrap_or(u32::MAX)
}

#[cfg(test)]
mod tests;
