use std::fmt;

/// The blank check follows ECMAScript trim. Retain the entire original string on success.
pub(crate) fn blank(value: &str) -> bool {
    value
        .chars()
        .all(|c| (c.is_whitespace() && c != '\u{85}') || c == '\u{feff}')
}

#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub struct IdentityError(&'static str);

impl fmt::Display for IdentityError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(f, "{} identity must be non-empty.", self.0)
    }
}
impl std::error::Error for IdentityError {}

// Distinct newtypes make cross-kind references a compile-time error while sharing the blank check.
macro_rules! identity {
    ($name:ident, $kind:literal) => {
        #[derive(Clone, Debug, Eq, Hash, PartialEq)]
        pub struct $name(String);

        impl $name {
            pub fn new(value: impl Into<String>) -> Result<Self, IdentityError> {
                let value = value.into();
                if blank(&value) {
                    Err(IdentityError($kind))
                } else {
                    Ok(Self(value))
                }
            }

            pub fn as_str(&self) -> &str {
                &self.0
            }
        }
    };
}

identity!(ModelId, "model");
identity!(ElementId, "element");
identity!(RelationshipId, "relationship");
identity!(MemberId, "member");
identity!(ViewId, "view");
identity!(ElementOccurrenceId, "element-occurrence");
identity!(ConnectorOccurrenceId, "connector-occurrence");
identity!(ModelRevision, "revision");
