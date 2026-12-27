//! Strict UTF-8 envelope 1 for a format-2 document. Decode borrows the caller's
//! original bytes for recovery. Neither classification nor encoding commits state.
use crate::*;
use anarchitects_modeling_core::*;
mod authoring_document;
pub use authoring_document::*;
mod inspect;
mod json;
mod schema;
pub use json::DocumentJson;
use json::{Parser, write_json};
pub use schema::method_pack::{MethodPackSource, load_method_packs};
use schema::{Cursor, Wire};
pub const DOCUMENT_ENVELOPE_FORMAT: &str = "archimatrix-document";
pub const DOCUMENT_ENVELOPE_VERSION: u32 = 1;
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct DocumentCodecLimits {
    pub max_bytes: usize,
    pub max_depth: usize,
    pub max_nodes: usize,
    pub max_collection: usize,
    pub max_string_length: usize,
    pub max_entities: usize,
    pub max_occurrences: usize,
    pub max_receipts: usize,
}
pub const DOCUMENT_CODEC_LIMITS: DocumentCodecLimits = DocumentCodecLimits {
    max_bytes: 4 * 1024 * 1024,
    max_depth: 64,
    max_nodes: 50000,
    max_collection: 1000,
    max_string_length: 65536,
    max_entities: 1000,
    max_occurrences: 2000,
    max_receipts: 256,
};
impl Default for DocumentCodecLimits {
    fn default() -> Self {
        DOCUMENT_CODEC_LIMITS
    }
}
impl DocumentCodecLimits {
    fn validate(self) -> Result<Self, CodecFailure> {
        let caps = DOCUMENT_CODEC_LIMITS;
        for (k, v, max) in [
            ("maxBytes", self.max_bytes, caps.max_bytes),
            ("maxDepth", self.max_depth, caps.max_depth),
            ("maxNodes", self.max_nodes, caps.max_nodes),
            ("maxCollection", self.max_collection, caps.max_collection),
            (
                "maxStringLength",
                self.max_string_length,
                caps.max_string_length,
            ),
            ("maxEntities", self.max_entities, caps.max_entities),
            ("maxOccurrences", self.max_occurrences, caps.max_occurrences),
            ("maxReceipts", self.max_receipts, caps.max_receipts),
        ] {
            if v == 0 || v > max {
                return Err(limit(
                    &[k.into()],
                    "Codec limits must be positive safe integers no larger than the documented hard caps.",
                ));
            }
        }
        Ok(self)
    }
}
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum CodecFailureReason {
    Corrupt,
    UnsupportedFormat,
    ResourceLimit,
}
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct CodecFailure {
    pub reason: CodecFailureReason,
    pub code: &'static str,
    pub path: Vec<PathSegment>,
    pub message: String,
}
fn corrupt(code: &'static str, path: &[PathSegment], message: impl Into<String>) -> CodecFailure {
    CodecFailure {
        reason: CodecFailureReason::Corrupt,
        code,
        path: path.to_vec(),
        message: message.into(),
    }
}
fn limit(path: &[PathSegment], message: &str) -> CodecFailure {
    CodecFailure {
        reason: CodecFailureReason::ResourceLimit,
        ..corrupt("codec.limit", path, message)
    }
}
fn unsupported(path: &[PathSegment], message: &str) -> CodecFailure {
    CodecFailure {
        reason: CodecFailureReason::UnsupportedFormat,
        ..corrupt("codec.unsupported-format", path, message)
    }
}
#[derive(Debug, PartialEq)]
pub struct DecodedDocument {
    pub envelope_version: u32,
    pub checkpoint: DocumentCheckpoint<DocumentJson>,
    pub classification: AssessmentStatus,
    pub assessment: EditAssessment,
}
#[derive(Debug, PartialEq)]
pub struct DocumentDecodeResult<'a> {
    pub source: &'a [u8],
    pub result: Result<DecodedDocument, CodecFailure>,
}
#[derive(Debug, PartialEq)]
pub struct EncodedDocument {
    pub bytes: Vec<u8>,
    pub classification: AssessmentStatus,
    pub assessment: EditAssessment,
}
/// Decode and assess the entire checkpoint before returning it. The source slice
/// is available even when a caller's byte budget is smaller than the input.
pub fn decode_document<'a>(
    source: &'a [u8],
    ctx: &AssessmentContext,
    evidence: Option<&ExternalEvidence>,
    limits: DocumentCodecLimits,
) -> DocumentDecodeResult<'a> {
    let result = decode_document_data(source, ctx, evidence, limits).map(|(document, _)| document);
    DocumentDecodeResult { source, result }
}
/// Decode once and retain the validated checkpoint's JSON property order alongside
/// its typed assessment. Pass the ordered data to `encode_document_data` to re-encode.
pub fn decode_document_data(
    source: &[u8],
    ctx: &AssessmentContext,
    evidence: Option<&ExternalEvidence>,
    limits: DocumentCodecLimits,
) -> Result<(DecodedDocument, DocumentJson), CodecFailure> {
    let limits = limits.validate()?;
    let root = Parser::parse(source, limits)?;
    inspect::envelope(root, ctx, evidence, limits)
}
/// Serialize a native session checkpoint, including retained effects and baselines.
pub fn encode_document(
    checkpoint: &DocumentCheckpoint<DocumentJson>,
    ctx: &AssessmentContext,
    evidence: Option<&ExternalEvidence>,
    limits: DocumentCodecLimits,
) -> Result<EncodedDocument, CodecFailure> {
    encode(checkpoint, ctx, evidence, limits)
}
/// Check untyped, ordered JSON checkpoint data before accepting it for storage.
pub fn encode_document_data(
    checkpoint: &DocumentJson,
    ctx: &AssessmentContext,
    evidence: Option<&ExternalEvidence>,
    limits: DocumentCodecLimits,
) -> Result<EncodedDocument, CodecFailure> {
    encode(checkpoint, ctx, evidence, limits)
}
fn encode(
    checkpoint: &dyn Wire,
    ctx: &AssessmentContext,
    evidence: Option<&ExternalEvidence>,
    limits: DocumentCodecLimits,
) -> Result<EncodedDocument, CodecFailure> {
    let limits = limits.validate()?;
    let root = json::object([
        ("format", json::Node::Text(DOCUMENT_ENVELOPE_FORMAT)),
        ("envelopeVersion", json::Node::Number(1.)),
        ("checkpoint", json::Node::Child(checkpoint)),
    ]);
    let bytes = write_json(root, limits)?;
    let checked = decode_document(&bytes, ctx, evidence, limits).result?;
    Ok(EncodedDocument {
        bytes,
        classification: checked.classification,
        assessment: checked.assessment,
    })
}

// Share the contract's field names with consumers of detached document data.
// Comparison projects individual fields and entities independently of byte encoding.
pub(crate) trait DocumentData {
    fn document_data(&self) -> DocumentJson;
}
impl<T: Wire> DocumentData for T {
    fn document_data(&self) -> DocumentJson {
        fn owned(node: json::Node<'_>) -> DocumentJson {
            use json::Node;
            match node {
                Node::Null => DocumentJson::Null,
                Node::Bool(v) => DocumentJson::Bool(v),
                Node::Number(v) => DocumentJson::Number(v),
                Node::Text(s) => DocumentJson::String(s.into()),
                Node::Array(_, items) => DocumentJson::Array(items.map(owned).collect()),
                Node::Object(_, items) => {
                    DocumentJson::Object(items.map(|(k, v)| (k.into(), owned(v))).collect())
                }
                Node::Child(v) => owned(v.node()),
            }
        }
        owned(self.node())
    }
}
pub(crate) use json::spelling;

pub(crate) fn fits_document_limits(value: &DocumentJson) -> bool {
    write_json(value.node(), DOCUMENT_CODEC_LIMITS).is_ok()
}
