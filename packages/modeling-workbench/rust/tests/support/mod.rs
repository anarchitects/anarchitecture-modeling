//! Two original profiles and a single synthetic host.
use anarchitects_modeling_workbench::*;
use modeling_core::*;
use modeling_metamodel::*;

pub struct Fixture {
    pub initial: DocumentSession<()>,
    pub selected: ComposedProfile,
    pub rules: Vec<RuleRegistration>,
    pub notation: NotationDefinition,
    pub theme: HostTheme,
    pub create: Vec<DocumentEdit>,
    pub left: ElementReference,
    pub member: MemberReference,
    pub link: ModelRelationship,
}

fn profile(id: &str) -> ModelProfile {
    ModelProfile {
        id: id.into(),
        version: "1".into(),
    }
}

pub fn conceptual() -> Fixture {
    fixture(
        "conceptual",
        "idea:concept",
        "idea:detail",
        "idea:describes",
        false,
    )
}

pub fn logical() -> Fixture {
    fixture(
        "logical",
        "data:entity",
        "data:field",
        "data:references",
        true,
    )
}

fn fixture(name: &str, node: &str, field: &str, edge: &str, keyed: bool) -> Fixture {
    let model = ModelDocument::new("workspace", "Notebook", profile(name)).unwrap();
    let pin = PackReference {
        id: name.into(),
        version: "1".into(),
        contract_version: "1".into(),
    };
    let selection = ProfileDefinition {
        identity: model.profile.clone(),
        selections: vec![Selection {
            dimension: Dimension::Method,
            pack: pin.clone(),
        }],
    };
    let ty = |kind, id: &str| TypeReference {
        kind,
        id: id.into(),
        pack: pin.clone(),
    };
    let element = ty(TypeKind::Element, node);
    let destination = ty(TypeKind::Element, "shared:topic");
    let endpoint = |role: &str, target| EndpointRole {
        role: role.into(),
        types: vec![target],
    };
    let define = |id: &str, shape| TypeDefinition {
        id: id.into(),
        shape,
        properties: vec![],
        constraints: vec![],
    };
    let mut types = vec![
        define(node, TypeShape::Element),
        define(&destination.id, TypeShape::Element),
        define(
            field,
            TypeShape::Member {
                owners: vec![element.clone(), destination.clone()],
            },
        ),
        define(
            edge,
            TypeShape::Relationship {
                endpoint_pairs: vec![EndpointPair {
                    source: endpoint("shared:from", element.clone()),
                    target: endpoint("shared:to", destination.clone()),
                }],
            },
        ),
    ];
    types[3].properties.push(PropertyDefinition {
        id: "shared:label".into(),
        required: false,
        default_value: None,
        external_reference: None,
        value: ValueDefinition::Scalar {
            value_type: ScalarType::String,
            permitted_values: None,
        },
    });
    let endpoint_ref = |id: &str| ElementReference {
        model_id: model.id.clone(),
        id: ElementId::new(id).unwrap(),
    };
    let left = endpoint_ref("left");
    let right = endpoint_ref("right");
    let member_ref = |id: &str| MemberReference {
        model_id: model.id.clone(),
        id: MemberId::new(id).unwrap(),
    };
    let member = member_ref("identifier");
    let other = member_ref("reference");
    let link = ModelRelationship {
        id: RelationshipId::new("link").unwrap(),
        type_id: edge.into(),
        source: left.clone(),
        target: right.clone(),
        properties: Default::default(),
    };
    let create_entity = |e| DocumentEdit::Entity(RecordEdit::Create(e));
    let create_node = |r: &ElementReference, id: &str| {
        create_entity(DocumentEntity::Element(ModelElement {
            id: r.id.clone(),
            type_id: id.into(),
            name: r.id.as_str().into(),
            container: Container::Model(model.id.clone()),
            properties: Default::default(),
        }))
    };
    let create_field = |r: &MemberReference, owner: &ElementReference| {
        create_entity(DocumentEntity::Member(ModelMember {
            id: r.id.clone(),
            type_id: field.into(),
            name: r.id.as_str().into(),
            owner: owner.clone(),
            properties: Default::default(),
        }))
    };
    let mut create = vec![
        create_node(&left, node),
        create_node(&right, &destination.id),
        create_field(&member, &left),
        create_entity(DocumentEntity::Relationship(link.clone())),
    ];
    let mut constraints = vec![];
    let mut rules = vec![];
    if keyed {
        create.push(create_field(&other, &right));
        let mut bind = |index: usize,
                        id: &str,
                        op: (&str, &str),
                        subject,
                        groups: Vec<(&str, MemberReference)>| {
            let rule = RuleReference {
                id: id.into(),
                version: "1".into(),
                operator: profile(op.0),
            };
            let definition = ConstraintReference {
                pack: pin.clone(),
                id: id.into(),
            };
            types[index].constraints.push(definition.clone());
            constraints.push(ConstraintDefinition {
                id: id.into(),
                mandatory: true,
                member_reference: None,
                rule: rule.clone(),
                roles: groups
                    .iter()
                    .map(|(role, _)| MemberRole {
                        id: (*role).into(),
                        member_types: vec![ty(TypeKind::Member, field)],
                        cardinality: Cardinality {
                            min: 1,
                            max: Some(1),
                        },
                        ordered: true,
                        distinct: true,
                    })
                    .collect(),
            });
            rules.push(RuleRegistration {
                pack: pin.clone(),
                rule,
            });
            create.push(DocumentEdit::Constraint(RecordEdit::Create(
                ConstraintBinding {
                    subject,
                    instance: ConstraintInstance {
                        definition,
                        roles: groups
                            .into_iter()
                            .map(|(role, m)| BoundRole {
                                role: role.into(),
                                group: MemberReferenceGroup { members: vec![m] },
                            })
                            .collect(),
                        parameters: Default::default(),
                    },
                },
            )));
        };
        bind(
            0,
            "data:key",
            MEMBER_GROUP_OPERATOR,
            ModelEntityReference::Element(left.clone()),
            vec![("data:parts", member.clone())],
        );
        bind(
            3,
            "data:pair",
            ENDPOINT_MEMBER_GROUPS_OPERATOR,
            ModelEntityReference::Relationship(RelationshipReference {
                model_id: model.id.clone(),
                id: link.id.clone(),
            }),
            vec![
                ("foundation:source", member.clone()),
                ("foundation:target", other),
            ],
        );
    }
    let pack = PackDefinition {
        pin: pin.clone(),
        display_name: name.into(),
        implementation: Implementation::Complete,
        dimensions: vec![Dimension::Method],
        requires: vec![],
        conflicts: vec![],
        types,
        constraints,
        extensions: vec![],
        additive_profile: None,
    };
    let selected = compose_modeling_profile(&selection, &[pack]).unwrap();
    let notation = NotationDefinition {
        reference: NotationReference {
            pack: pin,
            id: "shared:box".into(),
            version: "1".into(),
        },
        target_type: element,
        defaults: PresentationOverrides {
            shape: Some("box".into()),
            fill_token: Some("paper".into()),
            stroke_token: Some("ink".into()),
            text_token: Some("ink".into()),
            ..Default::default()
        },
        allowed_overrides: Default::default(),
        accessibility: NotationAccessibility {
            label_required: true,
            non_color_cue_required: true,
            minimum_text_contrast: 4.5,
            minimum_graphic_contrast: 3.0,
        },
    };
    let theme = HostTheme {
        id: "fixture".into(),
        tokens: [
            ("ink".into(), "black".into()),
            ("paper".into(), "white".into()),
        ]
        .into(),
    };
    let initial = open_document_session(DocumentCheckpoint {
        snapshot: DocumentSnapshot {
            model,
            profile: selection,
            constraints: vec![],
            extensions: vec![],
            views: vec![],
            notation_bindings: vec![],
        },
        commands: vec![],
        applied: vec![],
        baselines: vec![],
    });
    Fixture {
        initial,
        selected,
        rules,
        notation,
        theme,
        create,
        left,
        member,
        link,
    }
}

impl Fixture {
    pub fn assessment(&self) -> AssessmentContext<'_> {
        AssessmentContext {
            packs: &self.selected.packs,
            validation_rules: &self.rules,
            notations: std::slice::from_ref(&self.notation),
            theme: &self.theme,
        }
    }
    pub fn workbench<'a>(&'a self, context: &'a AssessmentContext<'a>) -> Workbench<'a> {
        Workbench {
            model: &self.left.model_id,
            profile: &self.selected,
            context: SessionContext {
                assessment: context,
                default_rules: &[],
                external_evidence: None,
            },
            capabilities: Capabilities {
                semantic: true,
                views: true,
            },
            history: Default::default(),
        }
    }
}

pub fn edit(edits: Vec<DocumentEdit>) -> SessionIntent {
    SessionIntent::Edit {
        edits,
        deletion_reviews: vec![],
    }
}

pub fn request(a: &Authoring<()>, id: &str, intent: SessionIntent) -> DocumentCommand {
    a.command(
        id.into(),
        "author".into(),
        ChangeSource {
            id: "host".into(),
            revision: "1".into(),
        },
        ModelRevision::new(id).unwrap(),
        intent,
    )
}

pub fn candidate(a: &Authoring<()>, command: &DocumentCommand) -> DocumentSession<()> {
    match a.prepare(command).unwrap() {
        PrepareSessionResult::Prepared {
            candidate,
            assessment,
            ..
        } => {
            assert_eq!(assessment.status, AssessmentStatus::Valid);
            *candidate
        }
        other => panic!("expected preview: {other:?}"),
    }
}
