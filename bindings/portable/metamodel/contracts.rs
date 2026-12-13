use modeling_metamodel as model;
use serde_json::{Value, json};

pub fn contracts() -> Value {
    let limits = model::DOCUMENT_CODEC_LIMITS;
    let policy = model::DocumentHistoryPolicy::default();
    let defaults = model::defaults_operator();
    json!({
        "defaultsOperator": {"id": defaults.id, "version": defaults.version},
        "memberGroupOperator": {"id": model::MEMBER_GROUP_OPERATOR.0, "version": model::MEMBER_GROUP_OPERATOR.1},
        "metamodelContractVersion": model::METAMODEL_CONTRACT_VERSION,
        "profileDimensions": model::PROFILE_DIMENSIONS.map(|d| d.as_str()),
        "documentCodecLimits": {
            "maxBytes":limits.max_bytes, "maxDepth":limits.max_depth, "maxNodes":limits.max_nodes,
            "maxCollection":limits.max_collection, "maxStringLength":limits.max_string_length,
            "maxEntities":limits.max_entities, "maxOccurrences":limits.max_occurrences, "maxReceipts":limits.max_receipts
        },
        "defaultDocumentHistoryPolicy":{"maxTransactions":policy.max_transactions,"maxReceipts":policy.max_receipts},
        "documentEnvelopeFormat":model::DOCUMENT_ENVELOPE_FORMAT,
        "documentEnvelopeVersion":model::DOCUMENT_ENVELOPE_VERSION,
        "semanticComparisonContractVersion":model::SEMANTIC_COMPARISON_CONTRACT_VERSION,
        "authoringEnvelopeFormat":model::AUTHORING_ENVELOPE_FORMAT,
        "authoringEnvelopeVersion":model::AUTHORING_ENVELOPE_VERSION,
        "authoringPolicyContractVersion":model::AUTHORING_POLICY_CONTRACT_VERSION
    })
}
