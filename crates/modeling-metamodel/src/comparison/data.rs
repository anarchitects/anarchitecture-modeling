//! Comparison contract 1 orders canonical JSON keys by UTF-16 code unit. Its
//! scalar spelling distinguishes negative zero even though ordinary JSON does not.
use super::*;
use std::fmt::Write;

pub(super) fn text(s: &str) -> DocumentJson {
    DocumentJson::String(s.into())
}
pub(super) fn object<const N: usize>(fields: [(&str, DocumentJson); N]) -> DocumentJson {
    DocumentJson::Object(fields.into_iter().map(|(k, v)| (k.into(), v)).collect())
}
pub(super) fn canonical(value: &mut DocumentJson) {
    match value {
        DocumentJson::Array(a) => a.iter_mut().for_each(canonical),
        DocumentJson::Object(o) => {
            o.sort_by(|(a, _), (b, _)| a.encode_utf16().cmp(b.encode_utf16()));
            for (_, v) in o {
                canonical(v);
            }
        }
        _ => {}
    }
}
pub(super) fn key(value: &DocumentJson) -> Vec<u16> {
    fn quote(out: &mut String, s: &str) {
        out.push('"');
        for c in s.chars() {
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
    fn append(value: &DocumentJson, out: &mut String) {
        match value {
            DocumentJson::String(s) => quote(out, s),
            DocumentJson::Number(n) if !n.is_finite() => out.push_str("null"),
            DocumentJson::Number(n) => out.push_str(&crate::codec::spelling(*n)),
            DocumentJson::Bool(b) => out.push_str(if *b { "true" } else { "false" }),
            DocumentJson::Null => out.push_str("null"),
            DocumentJson::Array(a) => {
                out.push('[');
                for (i, v) in a.iter().enumerate() {
                    if i > 0 {
                        out.push(',');
                    }
                    append(v, out);
                }
                out.push(']');
            }
            DocumentJson::Object(o) => {
                let mut fields: Vec<_> = o.iter().collect();
                fields.sort_by(|(a, _), (b, _)| a.encode_utf16().cmp(b.encode_utf16()));
                out.push('{');
                for (i, (k, v)) in fields.into_iter().enumerate() {
                    if i > 0 {
                        out.push(',');
                    }
                    quote(out, k);
                    out.push(':');
                    append(v, out);
                }
                out.push('}');
            }
        }
    }
    let mut out = String::new();
    append(value, &mut out);
    out.encode_utf16().collect()
}

pub(super) fn order<T: DocumentData>(items: &mut [T]) {
    items.sort_by_cached_key(|v| key(&v.document_data()));
}

// The same projection orders the typed inputs to validation and supplies their
// detached evidence. Duplicate entries survive normalization.
pub(super) fn unordered<T>(
    items: &mut Vec<T>,
    mut project: impl FnMut(&mut T) -> DocumentJson,
) -> DocumentJson {
    let mut entries: Vec<_> = items
        .drain(..)
        .map(|mut item| {
            let data = project(&mut item);
            (key(&data), item, data)
        })
        .collect();
    entries.sort_by(|a, b| a.0.cmp(&b.0));
    DocumentJson::Array(
        entries
            .into_iter()
            .map(|(_, item, data)| {
                items.push(item);
                data
            })
            .collect(),
    )
}
pub(super) fn plain<T: DocumentData>(v: &mut T) -> DocumentJson {
    v.document_data()
}

pub(super) fn constraint_path(b: &ConstraintBinding) -> [&str; 6] {
    let (kind, id) = match &b.subject {
        ModelEntityReference::Element(r) => ("element", r.id.as_str()),
        ModelEntityReference::Member(r) => ("member", r.id.as_str()),
        ModelEntityReference::Relationship(r) => ("relationship", r.id.as_str()),
        ModelEntityReference::Model(id) => ("model", id.as_str()),
    };
    let def = &b.instance.definition;
    [
        kind,
        id,
        &def.pack.id,
        &def.pack.version,
        &def.pack.contract_version,
        &def.id,
    ]
}
