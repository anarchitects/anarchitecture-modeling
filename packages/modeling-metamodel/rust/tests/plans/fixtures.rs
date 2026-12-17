use anarchitects_modeling_core::*;
use anarchitects_modeling_metamodel::*;
use std::slice::from_ref;

pub struct Fixture {
    pub state: ChangeState,
    pub pack: PackDefinition,
    pub profile: ProfileDefinition,
    pub rule: DefaultRule,
    pub subject: ElementReference,
    pub source: ChangeSource,
}
pub fn text(s: &str) -> ModelValue {
    ModelValue::Scalar(Scalar::String(s.into()))
}
fn properties(entries: Vec<(&str, ModelValue)>) -> ModelProperties {
    let mut props = ModelProperties::default();
    for (key, value) in entries {
        props.insert(key, value);
    }
    props
}
fn field(id: &str, value: ValueDefinition) -> PropertyDefinition {
    PropertyDefinition {
        id: id.into(),
        required: true,
        value,
        default_value: None,
        external_reference: None,
    }
}
fn string(id: &str, permitted: Option<&str>) -> PropertyDefinition {
    field(
        id,
        ValueDefinition::Scalar {
            value_type: ScalarType::String,
            permitted_values: permitted.map(|s| vec![Scalar::String(s.into())]),
        },
    )
}
fn ty(id: &str, shape: TypeShape, properties: Vec<PropertyDefinition>) -> TypeDefinition {
    TypeDefinition {
        id: id.into(),
        shape,
        properties,
        constraints: vec![],
    }
}
impl Fixture {
    pub fn context<'a>(&'a self, rules: &'a [DefaultRule]) -> ChangeContext<'a> {
        ChangeContext {
            profile: &self.profile,
            registry: from_ref(&self.pack),
            constraints: &[],
            extensions: &[],
            validation_rules: &[],
            external_evidence: None,
            default_rules: rules,
        }
    }
    pub fn propose(
        &self,
        state: &ChangeState,
        revision: &str,
        rules: &[DefaultRule],
    ) -> ProposalResult {
        propose_default_plan(
            &DefaultProposalInput {
                state,
                subject: &self.subject,
                plan_id: revision,
                next_revision: &ModelRevision::new(revision).unwrap(),
                source: &self.source,
                rules,
            },
            &self.context(rules),
        )
    }
    pub fn seed(&self) -> AppliedPlan {
        let rules = from_ref(&self.rule);
        let plan = self
            .propose(&self.state, "generated-1", rules)
            .plan
            .unwrap();
        apply_change_plan(&self.state, &plan, &self.context(rules)).unwrap()
    }
    pub fn authored(&self, state: &ChangeState, next: &str, change: ModelChange) -> ChangePlan {
        ChangePlan {
            id: next.into(),
            model_id: state.model.id.clone(),
            expected_revision: state.model.revision.clone(),
            next_revision: ModelRevision::new(next).unwrap(),
            source: ChangeSource {
                id: "fixture:human-review".into(),
                revision: "1".into(),
            },
            rules: vec![],
            baseline_updates: vec![],
            operations: vec![PlannedChange {
                change,
                origin: ChangeOrigin::Authored {
                    actor: "synthetic-reviewer".into(),
                },
            }],
        }
    }
}
fn fixture(
    model_id: &str,
    profile_id: &str,
    pin: PackReference,
    version: &str,
    element: (&str, &str),
    rule_id: &str,
    rule_version: &str,
) -> Fixture {
    let identity = ModelProfile {
        id: profile_id.into(),
        version: version.into(),
    };
    let mut model = ModelDocument::new(model_id, "Fixture", identity.clone()).unwrap();
    let subject = ElementReference {
        model_id: model.id.clone(),
        id: ElementId::new(element.0).unwrap(),
    };
    model.elements.push(ModelElement {
        id: subject.id.clone(),
        type_id: element.1.into(),
        name: "Entry".into(),
        container: Container::Model(model.id.clone()),
        properties: ModelProperties::default(),
    });
    let pack = PackDefinition {
        pin: pin.clone(),
        display_name: "Fixture".into(),
        implementation: Implementation::Scaffold,
        dimensions: vec![Dimension::Method],
        requires: vec![],
        conflicts: vec![],
        types: vec![ty(element.1, TypeShape::Element, vec![])],
        constraints: vec![],
        extensions: vec![],
        additive_profile: None,
    };
    let profile = ProfileDefinition {
        identity,
        selections: vec![Selection {
            dimension: Dimension::Method,
            pack: pin.clone(),
        }],
    };
    let rule = DefaultRule {
        origin: GenerationOrigin {
            pack: pin.clone(),
            rule: RuleReference {
                id: rule_id.into(),
                version: rule_version.into(),
                operator: defaults_operator(),
            },
        },
        subject_type: TypeReference {
            pack: pin,
            kind: TypeKind::Element,
            id: element.1.into(),
        },
        depends_on: vec![],
        conflicts: vec![],
        property_defaults: false,
        members: vec![],
    };
    Fixture {
        state: ChangeState {
            model,
            baselines: vec![],
            applied: vec![],
        },
        pack,
        rule,
        profile,
        subject,
        source: ChangeSource {
            id: "fixture:assign-hub-profile".into(),
            revision: "decision-1".into(),
        },
    }
}
pub fn catalog() -> Fixture {
    let pin = PackReference {
        id: "catalog".into(),
        version: "2".into(),
        contract_version: "1".into(),
    };
    let mut f = fixture(
        "catalog-model",
        "catalog-profile",
        pin,
        "1",
        ("entry-1", "catalog:entry"),
        "catalog:initialize",
        "3",
    );
    let mut state = string("catalog:state", None);
    state.required = false;
    state.default_value = Some(text("draft"));
    f.pack.types[0].properties.push(state);
    f.rule.property_defaults = true;
    f.source = ChangeSource {
        id: "catalog-import".into(),
        revision: "batch-7".into(),
    };
    f
}
// The pinned vault proof configures the derivation as data referencing a generated member.
pub fn vault(version: &str) -> Fixture {
    let pin = PackReference {
        id: "vault-fixture".into(),
        version: version.into(),
        contract_version: "1".into(),
    };
    let mut f = fixture(
        "vault-proof",
        "hub-proof",
        pin.clone(),
        version,
        ("hub:customer", "dv:hub"),
        "dv:hub-defaults",
        version,
    );
    let member_type = |id: &str| TypeReference {
        pack: pin.clone(),
        kind: TypeKind::Member,
        id: id.into(),
    };
    let business = "dv:business-key";
    let hash = "dv:hash-key";
    let load = "dv:load-date";
    let norm = if version == "1" {
        "trim"
    } else {
        "trim-uppercase"
    };
    let inputs = ValueDefinition::List {
        cardinality: Cardinality {
            min: 1,
            max: Some(1),
        },
        items: Box::new(ValueDefinition::Reference(ReferenceTarget::Typed {
            kind: TypeKind::Member,
            types: vec![member_type(business)],
        })),
    };
    let derivation = field(
        "dv:derivation",
        ValueDefinition::Record {
            fields: vec![
                string("dv:algorithm", Some("sha256-intent")),
                string("dv:normalization", Some(norm)),
                string("dv:execution", Some("definition-only")),
                field("dv:inputs", inputs),
            ],
        },
    );
    let shape = TypeShape::Member {
        owners: vec![f.rule.subject_type.clone()],
    };
    f.pack.types.extend([
        ty("dv:satellite", TypeShape::Element, vec![]),
        ty(
            business,
            shape.clone(),
            vec![
                string("dv:description", None),
                string("dv:physical-type", Some("text")),
            ],
        ),
        ty(
            hash,
            shape.clone(),
            vec![string("dv:description", None), derivation],
        ),
        ty(
            load,
            shape,
            vec![
                string("dv:description", None),
                string("dv:clock", Some("external-load-time")),
            ],
        ),
    ]);
    let input = MemberReference {
        model_id: f.state.model.id.clone(),
        id: generated_member_identity(
            "vault-proof",
            "hub:customer",
            "vault-fixture",
            "dv:hub-defaults",
            business,
        ),
    };
    let derivation = ModelValue::Record(properties(vec![
        ("dv:algorithm", text("sha256-intent")),
        ("dv:normalization", text(norm)),
        ("dv:execution", text("definition-only")),
        (
            "dv:inputs",
            ModelValue::List(vec![ModelValue::Reference(ModelEntityReference::Member(
                input,
            ))]),
        ),
    ]));
    let member = |key: &str, name: &str, props| MemberTemplate {
        key: key.into(),
        member_type: member_type(key),
        name: name.into(),
        properties: properties(props),
    };
    f.rule.members = vec![
        member(
            business,
            "Customer business key",
            vec![
                (
                    "dv:description",
                    text("Reviewed customer business identifier"),
                ),
                ("dv:physical-type", text("text")),
            ],
        ),
        member(
            hash,
            "Customer hash key",
            vec![
                ("dv:description", text("Generated hub hash key")),
                ("dv:derivation", derivation),
            ],
        ),
    ];
    if version == "1" {
        f.rule.members.push(member(
            load,
            "Loaded at",
            vec![
                ("dv:description", text("Source load timestamp definition")),
                ("dv:clock", text("external-load-time")),
            ],
        ));
    }
    f
}
