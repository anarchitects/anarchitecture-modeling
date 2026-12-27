//! The persisted schema is narrower than the in-memory API. Apply scope and pin
//! checks to historical data too, without resolving historical targets today.
use super::*;
use json::{Node, object};
type Read<T> = Result<T, CodecFailure>;
#[derive(Clone)]
pub(super) struct Cursor<'a> {
    pub value: &'a DocumentJson,
    pub path: Vec<PathSegment>,
    pub model_id: Option<&'a str>,
}
impl<'a> Cursor<'a> {
    fn error(&self, msg: &str) -> CodecFailure {
        corrupt("codec.shape", &self.path, msg)
    }
    fn child(&self, key: impl Into<PathSegment>, value: &'a DocumentJson) -> Self {
        let mut path = self.path.clone();
        path.push(key.into());
        Self {
            value,
            path,
            model_id: self.model_id,
        }
    }
    fn entries(&self) -> Read<&'a [(String, DocumentJson)]> {
        match self.value {
            DocumentJson::Object(o) => Ok(o),
            _ => Err(self.error("Expected an object.")),
        }
    }
    fn keys(&self, allowed: &[&str]) -> Read<()> {
        for (k, v) in self.entries()? {
            if !allowed.contains(&k.as_str()) {
                return Err(corrupt(
                    "codec.unknown-field",
                    &self.child(k.as_str(), v).path,
                    "Unexpected field in the supported envelope schema; no data is silently discarded.",
                ));
            }
        }
        Ok(())
    }
    pub(super) fn field(&self, k: &str) -> Read<Self> {
        self.entries()?;
        self.value.get(k).map(|v| self.child(k, v)).ok_or_else(|| {
            self.child(k, &DocumentJson::Null)
                .error("Required field is missing.")
        })
    }
    pub(super) fn record_field(&self, k: &str) -> Read<Self> {
        let child = self.child(k, self.value.get(k).unwrap_or(&DocumentJson::Null));
        child.entries()?;
        Ok(child)
    }
    fn get<T: Wire>(&self, k: &str) -> Read<T> {
        T::read(self.field(k)?)
    }
    fn opt<T: Wire>(&self, k: &str) -> Read<Option<T>> {
        self.value
            .get(k)
            .map(|v| T::read(self.child(k, v)))
            .transpose()
    }
    pub(super) fn string(&self) -> Read<&'a str> {
        match self.value {
            DocumentJson::String(s) => Ok(s),
            _ => Err(self.error("Expected a string.")),
        }
    }
    pub(super) fn text(&self) -> Read<String> {
        let s = self.string()?;
        if crate::checks::blank(s) {
            return Err(self.error("Expected a nonblank identity."));
        }
        Ok(s.into())
    }
    fn version(&self) -> Read<String> {
        let s = self.string()?;
        if !crate::checks::exact_version(s) {
            return Err(corrupt(
                "codec.version-pin",
                &self.path,
                "Persist exact versions, never ranges, tags or wildcards.",
            ));
        }
        Ok(s.into())
    }
    fn literal(&self, value: &str) -> Read<()> {
        if matches!(self.value,DocumentJson::String(s) if s==value) {
            Ok(())
        } else {
            Err(self.error("Unexpected discriminator or literal value."))
        }
    }
    fn scope(&self) -> Read<ModelId> {
        // Pack default proposals have no document scope until application.
        if let Some(model_id) = self.model_id {
            self.literal(model_id)?;
        }
        ModelId::read(self.clone())
    }
    fn tag(&self) -> Read<&'a str> {
        self.entries()?;
        match self.value.get("kind") {
            Some(DocumentJson::String(s)) => Ok(s),
            _ => Err(self.unknown()),
        }
    }
    fn unknown(&self) -> CodecFailure {
        self.child("kind", &DocumentJson::Null)
            .error("Unknown or missing discriminator.")
    }
}
pub(super) trait Wire {
    fn read(c: Cursor) -> Read<Self>
    where
        Self: Sized;
    fn node(&self) -> Node<'_>;
}
impl Wire for String {
    fn read(c: Cursor) -> Read<Self> {
        Ok(c.string()?.into())
    }
    fn node(&self) -> Node<'_> {
        Node::Text(self)
    }
}
impl Wire for bool {
    fn read(c: Cursor) -> Read<Self> {
        match c.value {
            DocumentJson::Bool(b) => Ok(*b),
            _ => Err(c.error("Expected a boolean.")),
        }
    }
    fn node(&self) -> Node<'_> {
        Node::Bool(*self)
    }
}
impl Wire for f64 {
    fn read(c: Cursor) -> Read<Self> {
        match c.value {
            DocumentJson::Number(n) => Ok(*n),
            _ => Err(c.error("Expected a number.")),
        }
    }
    fn node(&self) -> Node<'_> {
        Node::Number(*self)
    }
}
impl Wire for usize {
    fn read(c: Cursor) -> Read<Self> {
        let n = f64::read(c.clone())?;
        if n.fract() != 0. || n < 0. || n > usize::MAX as f64 {
            return Err(c.error("Expected a nonnegative safe integer."));
        }
        Ok(n as usize)
    }
    fn node(&self) -> Node<'_> {
        Node::Number(*self as f64)
    }
}
impl<T: Wire> Wire for Vec<T> {
    fn read(c: Cursor) -> Read<Self> {
        match c.value {
            DocumentJson::Array(items) => items
                .iter()
                .enumerate()
                .map(|(i, v)| T::read(c.child(i, v)))
                .collect(),
            _ => Err(c.error("Expected an array.")),
        }
    }
    fn node(&self) -> Node<'_> {
        Node::Array(self.len(), Box::new(self.iter().map(|v| Node::Child(v))))
    }
}
macro_rules! identity {
    ($($ty:ty),+) => {$(
        impl Wire for $ty {
            fn read(c: Cursor) -> Read<Self> {
                Self::new(c.text()?).map_err(|_| c.error("Expected a nonblank identity."))
            }
            fn node(&self) -> Node<'_> { Node::Text(self.as_str()) }
        }
    )+};
}
identity!(
    ModelId,
    ModelRevision,
    ElementId,
    RelationshipId,
    MemberId,
    ViewId,
    ElementOccurrenceId,
    ConnectorOccurrenceId
);
macro_rules! field {
    ($c:ident,$k:literal) => {
        $c.get($k)?
    };
    ($c:ident,$k:literal,$check:ident) => {
        $c.field($k)?.$check()?
    };
}
macro_rules! record {
    ($ty:ty, {$($f:ident:$key:literal $(=> $check:ident)?),* $(,)?} $(,tag $tag:literal)? $(,optional {$($opt:ident:$ok:literal),*})?) => {
        impl Wire for $ty {
            fn read(c: Cursor) -> Read<Self> {
                c.keys(&[$($key,)* $(record!(@kind $tag),)? $($($ok,)*)?])?;
                $(c.field("kind")?.literal($tag)?;)?
                Ok(Self {
                    $($f: field!(c, $key $(, $check)?),)*
                    $($($opt: c.opt($ok)?,)*)?
                })
            }
            fn node(&self) -> Node<'_> {
                optional_fields(vec![
                    $(Some(("kind", Node::Text($tag))),)?
                    $(Some(($key, Node::Child(&self.$f))),)*
                    $($(self.$opt.as_ref().map(|v| ($ok, Node::Child(v))),)*)?
                ])
            }
        }
    };
    (@kind $tag:literal) => { "kind" };
}
fn optional_fields<'a>(fields: Vec<Option<(&'a str, Node<'a>)>>) -> Node<'a> {
    let len = fields.iter().flatten().count();
    Node::Object(len, Box::new(fields.into_iter().flatten()))
}
macro_rules! enumeration {
    ($ty:ty, $($text:literal => $variant:ident),+) => {
        impl Wire for $ty {
            fn read(c: Cursor) -> Read<Self> {
                match c.value {
                    $(DocumentJson::String(s) if s == $text => Ok(Self::$variant),)*
                    _ => Err(c.error("Unexpected discriminator or literal value.")),
                }
            }
            fn node(&self) -> Node<'_> {
                Node::Text(match self { $(Self::$variant => $text,)* })
            }
        }
    };
}
pub(super) mod method_pack;
mod model;
mod plans;
mod session;

record!(MissingPropertySelector, {target_type:"type", property:"property"});
record!(AuthoringPolicy, {id:"id", version:"version", contract_version:"contractVersion", profile:"profile", allow_missing:"allowMissing"});
record!(AuthoringBinding, {policy:"policy", definition_key:"definitionKey"});
record!(AuthoringDeficiency, {entity:"entity", property:"property", target_type:"type", policy:"policy"});
record!(AuthoringCheckpoint<DocumentJson>, {document:"document",binding:"binding",import_command_id:"importCommandId"});
