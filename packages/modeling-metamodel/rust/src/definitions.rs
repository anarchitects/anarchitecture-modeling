use anarchitects_modeling_core::{ModelProfile, ModelValue, Scalar};

pub const METAMODEL_CONTRACT_VERSION: &str = "1";
pub const MEMBER_GROUP_OPERATOR: (&str, &str) = ("foundation:member-group", "1");
/// On a relationship, pair the ordered `foundation:source` and `foundation:target`
/// groups by position. Each member must belong to its own endpoint instance.
/// The two roles declare their own member types, bounds and distinctness.
pub const ENDPOINT_MEMBER_GROUPS_OPERATOR: (&str, &str) =
    ("foundation:endpoint-member-groups", "1");
/// Ordered endpoint pairs with identical member types. The instance selects
/// an exact member-group on the target using the same pack pin and the
/// string parameters `foundation:targetConstraint` and `foundation:targetRole`.
pub const TARGET_MEMBER_GROUP_OPERATOR: (&str, &str) = ("foundation:target-member-group", "1");
/// As [`TARGET_MEMBER_GROUP_OPERATOR`], but the pack declares one fixed type
/// per role. This admits an explicit source/target type pair at every position.
pub const FIXED_TARGET_MEMBER_GROUP_OPERATOR: (&str, &str) =
    ("foundation:fixed-target-member-group", "1");
/// Check a member's relationship reference against the named role of one exact binding.
pub const MEMBER_REFERENCE_ROLE_OPERATOR: (&str, &str) = ("foundation:member-reference-role", "1");
pub const PROFILE_DIMENSIONS: [Dimension; 5] = [
    Dimension::Abstraction,
    Dimension::Method,
    Dimension::ProcessingArchitecture,
    Dimension::Provenance,
    Dimension::Target,
];

/// Select the descriptor by exact ID and version. On failure report the match count.
/// The caller retains the original descriptor, including any host-owned metadata.
pub fn resolve_modeling_pack<T: PartialEq>(
    packs: &[(T, T)],
    profile: &(T, T),
) -> Result<usize, usize> {
    let mut matches = packs.iter().enumerate().filter(|(_, key)| *key == profile);
    let Some((index, _)) = matches.next() else {
        return Err(0);
    };
    match matches.count() {
        0 => Ok(index),
        extra => Err(1 + extra),
    }
}

/// Exact package identity, including the version of the manifest contract.
#[derive(Clone, Debug, Eq, PartialEq, Hash)]
pub struct PackReference {
    pub id: String,
    pub version: String,
    pub contract_version: String,
}

#[derive(Clone, Copy, Debug, Eq, PartialEq, Hash, PartialOrd, Ord)]
pub enum Dimension {
    Abstraction,
    Method,
    ProcessingArchitecture,
    Provenance,
    Target,
}

#[derive(Clone, Copy, Debug, Eq, PartialEq, Hash, PartialOrd, Ord)]
pub enum TypeKind {
    Element,
    Member,
    Relationship,
}
impl TypeKind {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Element => "element",
            Self::Member => "member",
            Self::Relationship => "relationship",
        }
    }
}

#[derive(Clone, Debug, Eq, PartialEq, Hash)]
pub struct TypeReference {
    pub pack: PackReference,
    pub kind: TypeKind,
    pub id: String,
}

#[derive(Clone, Debug, PartialEq)]
pub struct ConstraintReference {
    pub pack: PackReference,
    pub id: String,
}

impl ConstraintReference {
    pub(crate) fn resolve<'a>(
        &self,
        packs: &'a [PackDefinition],
    ) -> Option<&'a ConstraintDefinition> {
        packs
            .iter()
            .find(|p| p.pin == self.pack)?
            .constraints
            .iter()
            .find(|c| c.id == self.id)
    }
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Cardinality {
    pub min: u64,
    pub max: Option<u64>,
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub enum ScalarType {
    String,
    Number,
    Boolean,
    Null,
}

#[derive(Clone, Debug, PartialEq)]
pub enum ReferenceTarget {
    Model,
    Typed {
        kind: TypeKind,
        types: Vec<TypeReference>,
    },
}

#[derive(Clone, Debug, PartialEq)]
pub enum ValueDefinition {
    Scalar {
        value_type: ScalarType,
        permitted_values: Option<Vec<Scalar>>,
    },
    Reference(ReferenceTarget),
    List {
        items: Box<ValueDefinition>,
        cardinality: Cardinality,
    },
    Record {
        fields: Vec<PropertyDefinition>,
    },
}

#[derive(Clone, Debug, PartialEq)]
pub struct PropertyDefinition {
    pub id: String,
    pub required: bool,
    pub value: ValueDefinition,
    pub default_value: Option<ModelValue>,
    pub external_reference: Option<String>,
}

#[derive(Clone, Debug, PartialEq)]
pub struct EndpointRole {
    pub role: String,
    pub types: Vec<TypeReference>,
}
#[derive(Clone, Debug, PartialEq)]
pub struct EndpointPair {
    pub source: EndpointRole,
    pub target: EndpointRole,
}

#[derive(Clone, Debug, PartialEq)]
pub enum TypeShape {
    Element,
    Member { owners: Vec<TypeReference> },
    Relationship { endpoint_pairs: Vec<EndpointPair> },
}
impl TypeShape {
    pub fn kind(&self) -> TypeKind {
        match self {
            Self::Element => TypeKind::Element,
            Self::Member { .. } => TypeKind::Member,
            Self::Relationship { .. } => TypeKind::Relationship,
        }
    }
}
#[derive(Clone, Debug, PartialEq)]
pub struct TypeDefinition {
    pub id: String,
    pub shape: TypeShape,
    pub properties: Vec<PropertyDefinition>,
    pub constraints: Vec<ConstraintReference>,
}

#[derive(Clone, Debug, PartialEq)]
pub struct MemberRole {
    pub id: String,
    pub member_types: Vec<TypeReference>,
    pub cardinality: Cardinality,
    pub ordered: bool,
    pub distinct: bool,
}

#[derive(Clone, Debug, PartialEq)]
pub struct RuleReference {
    pub id: String,
    pub version: String,
    pub operator: ModelProfile,
}
impl RuleReference {
    pub(crate) fn supported_operator(&self) -> bool {
        matches!(
            (self.operator.id.as_str(), self.operator.version.as_str()),
            MEMBER_GROUP_OPERATOR
                | ENDPOINT_MEMBER_GROUPS_OPERATOR
                | TARGET_MEMBER_GROUP_OPERATOR
                | FIXED_TARGET_MEMBER_GROUP_OPERATOR
                | MEMBER_REFERENCE_ROLE_OPERATOR
        )
    }
}
#[derive(Clone, Debug, PartialEq)]
pub struct MemberReferenceRole {
    /// Direct relationship-valued property on the constrained member.
    pub property: String,
    /// Exact constraint required on the referenced relationship.
    pub binding: ConstraintReference,
    /// Role whose group must include the constrained member.
    pub role: String,
}

#[derive(Clone, Debug, PartialEq)]
pub struct ConstraintDefinition {
    pub id: String,
    pub mandatory: bool,
    pub roles: Vec<MemberRole>,
    pub rule: RuleReference,
    /// Required for [`MEMBER_REFERENCE_ROLE_OPERATOR`]. Use `None` for group operators.
    pub member_reference: Option<MemberReferenceRole>,
}

#[derive(Clone, Debug, PartialEq)]
pub struct AdditiveProfile {
    pub targets: Vec<TypeReference>,
    pub properties: Vec<PropertyDefinition>,
}
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Implementation {
    Scaffold,
    Complete,
}
#[derive(Clone, Debug, PartialEq)]
pub struct PackDefinition {
    pub pin: PackReference,
    pub display_name: String,
    pub implementation: Implementation,
    pub dimensions: Vec<Dimension>,
    pub requires: Vec<PackReference>,
    pub conflicts: Vec<PackReference>,
    pub types: Vec<TypeDefinition>,
    pub constraints: Vec<ConstraintDefinition>,
    pub extensions: Vec<ModelProfile>,
    pub additive_profile: Option<AdditiveProfile>,
}

#[derive(Clone, Debug, PartialEq)]
pub struct Selection {
    pub dimension: Dimension,
    pub pack: PackReference,
}
#[derive(Clone, Debug, PartialEq)]
pub struct ProfileDefinition {
    pub identity: ModelProfile,
    pub selections: Vec<Selection>,
}
#[derive(Clone, Debug, PartialEq)]
pub struct ComposedProfile {
    pub profile: ProfileDefinition,
    pub packs: Vec<PackDefinition>,
}

#[derive(Clone, Debug, PartialEq)]
pub struct Diagnostic {
    pub code: &'static str,
    pub path: String,
    pub message: String,
}
impl Diagnostic {
    pub(crate) fn new(
        code: &'static str,
        path: impl Into<String>,
        message: impl Into<String>,
    ) -> Self {
        Self {
            code,
            path: path.into(),
            message: message.into(),
        }
    }
}
pub type MetamodelResult<T> = Result<T, Vec<Diagnostic>>;

#[derive(Clone, Debug, PartialEq)]
pub struct ExtensionEnvelope<T> {
    pub pack: PackReference,
    pub extension: ModelProfile,
    pub payload: T,
}

#[derive(Debug, PartialEq)]
pub enum Registration {
    Supported,
    Unsupported,
}
#[derive(Debug, PartialEq)]
pub enum SemanticValidation {
    NotPerformed,
}
#[derive(Debug, PartialEq)]
pub struct ExtensionSupport<'a, T> {
    pub status: Registration,
    pub semantic_validation: SemanticValidation,
    pub envelope: &'a ExtensionEnvelope<T>,
}

/// Inspects registration without reading, cloning, or interpreting the caller's payload.
pub fn inspect_extension_support<'a, T>(
    envelope: &'a ExtensionEnvelope<T>,
    composition: &ComposedProfile,
) -> ExtensionSupport<'a, T> {
    let supported = extension_registered(
        &envelope.pack,
        &envelope.extension,
        composition
            .packs
            .iter()
            .map(|p| (&p.pin, p.extensions.as_slice())),
    );
    ExtensionSupport {
        status: if supported {
            Registration::Supported
        } else {
            Registration::Unsupported
        },
        semantic_validation: SemanticValidation::NotPerformed,
        envelope,
    }
}

/// Match registration pins independently of descriptor contents and opaque payloads.
pub fn extension_registered<'a, P: PartialEq + 'a, E: PartialEq + 'a>(
    owner: &P,
    extension: &E,
    packs: impl Iterator<Item = (&'a P, &'a [E])>,
) -> bool {
    let mut matching = packs.filter(|(pin, _)| *pin == owner);
    matching
        .next()
        .is_some_and(|(_, extensions)| extensions.iter().filter(|e| *e == extension).count() == 1)
        && matching.next().is_none()
}
