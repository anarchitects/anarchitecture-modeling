use super::*;
use std::collections::HashSet;

impl Validator<'_> {
    pub(super) fn check_binding_structure(&mut self, root: &ModelLocation) {
        for (i, b) in self.bindings.iter().enumerate() {
            let mut loc = at!(root, "constraints", i);
            loc.entity = Some(b.subject.clone());
            let mut errors = validate_model_reference(
                self.model,
                &b.subject,
                at!(&loc, "subject"),
                Some(&[
                    EntityKind::Element,
                    EntityKind::Relationship,
                    EntityKind::Member,
                ]),
            );
            errors.extend(validate_model_value(
                self.model,
                &ModelValue::Record(b.instance.parameters.clone()),
                at!(&loc, "instance", "parameters"),
            ));
            for (j, role) in b.instance.roles.iter().enumerate() {
                for (k, m) in role.group.members.iter().enumerate() {
                    errors.extend(validate_model_reference(
                        self.model,
                        &ModelEntityReference::Member(m.clone()),
                        at!(&loc, "instance", "roles", j, "group", "members", k),
                        Some(&[EntityKind::Member]),
                    ));
                }
            }
            let r = &b.instance.definition;
            let source = ValidationProvenance::constraint(r, r.resolve(&self.composition.packs));
            self.diagnostics.extend(
                errors
                    .into_iter()
                    .map(|d| ValidationDiagnostic::structural(d, Some(&source))),
            );
        }
    }
    pub(super) fn binding(
        &mut self,
        b: &ConstraintBinding,
        types: &[EffectiveDefinition],
        rules: &[RuleRegistration],
        location: &ModelLocation,
    ) {
        let inst = &b.instance;
        let r = &inst.definition;
        let allowed = entity_type(self.model, &b.subject)
            .and_then(|(kind, id)| {
                types
                    .iter()
                    .find(|t| t.ty.shape.kind() == kind && t.ty.id == id)
            })
            .is_some_and(|t| t.ty.constraints.contains(r));
        let Some(def) = r.resolve(&self.composition.packs).filter(|_| allowed) else {
            self.error(
                "validation.incompatible-constraint",
                location.clone(),
                "Use a constraint explicitly allowed by the subject type and selected pack.",
                &ValidationProvenance::constraint(r, None),
            );
            return;
        };
        let source = ValidationProvenance::constraint(r, Some(def));
        let operator = (
            def.rule.operator.id.as_str(),
            def.rule.operator.version.as_str(),
        );
        let selected_target = matches!(
            operator,
            TARGET_MEMBER_GROUP_OPERATOR | FIXED_TARGET_MEMBER_GROUP_OPERATOR
        );
        let endpoint = selected_target || operator == ENDPOINT_MEMBER_GROUPS_OPERATOR;
        let mut names = HashSet::new();
        for (i, role) in inst.roles.iter().enumerate() {
            let at = at!(location, "roles", i);
            if !names.insert(&role.role) {
                self.error(
                    "validation.duplicate-role",
                    at.clone(),
                    "Bind each declared role once, preserving the group as one constraint.",
                    &source,
                );
            }
            let Some(decl) = def.roles.iter().find(|d| d.id == role.role) else {
                self.error(
                    "validation.unknown-role",
                    at,
                    "Use a role declared by the pinned constraint.",
                    &source,
                );
                continue;
            };
            let members = &role.group.members;
            if !properties::within(members.len(), decl.cardinality) {
                self.error(
                    "validation.role-cardinality",
                    at.clone(),
                    "Supply a member group within this role’s inclusive bounds.",
                    &source,
                );
            }
            let mut seen = HashSet::new();
            if decl.distinct
                && let Some(j) = members.iter().position(|m| !seen.insert(&m.id))
            {
                self.error(
                    "validation.duplicate-member",
                    if endpoint {
                        at!(&at, "group", "members", j)
                    } else {
                        at.clone()
                    },
                    "Use distinct member identities in this role.",
                    &source,
                );
            }
            for (j, m) in members.iter().enumerate() {
                if !self.matches(&ModelEntityReference::Member(m.clone()), &decl.member_types) {
                    self.error(
                        "validation.member-type",
                        at!(&at, "group", "members", j),
                        "Use a member of a type allowed by this role.",
                        &source,
                    );
                }
            }
        }
        for role in &def.roles {
            if !names.contains(&role.id) {
                self.error(
                    "validation.missing-role",
                    at!(location,"roles",role.id.as_str()),
                    "Bind this role explicitly, using an empty group only when its cardinality permits.",
                    &source,
                );
            }
        }
        let count = rules
            .iter()
            .filter(|reg| reg.pack == r.pack && reg.rule == def.rule)
            .count();
        if count > 1 {
            self.error(
                "validation.duplicate-rule",
                location.clone(),
                "Register the exact pack/rule/operator identity only once.",
                &source,
            );
        }
        let supported = def.rule.supported_operator();
        if count == 0 || !supported {
            self.report(
                "validation.unsupported-rule",
                location.clone(),
                "Register this exact rule with a supported bounded operator; role structure alone does not validate its meaning.",
                Some(&source),
                Severity::Warning,
            );
        }
        if count != 1 || !supported {
            return;
        }
        if !selected_target && inst.parameters.iter().next().is_some() {
            self.report(
                "validation.unsupported-parameters",
                at!(location, "parameters"),
                if operator == ENDPOINT_MEMBER_GROUPS_OPERATOR {
                    "The endpoint-member-groups operator has no parameters; their semantics are not validated."
                } else if operator == MEMBER_REFERENCE_ROLE_OPERATOR {
                    "The member-reference-role operator has no instance parameters; their semantics are not validated."
                } else {
                    "The member-group operator has no parameters; their semantics are not validated."
                },
                Some(&source),
                Severity::Warning,
            );
        }
        if operator == MEMBER_REFERENCE_ROLE_OPERATOR {
            // Composition requires this configuration for v1.
            if let Some(check) = &def.member_reference {
                self.member_reference_role(&b.subject, check, &source);
            }
            return;
        }
        if endpoint {
            self.endpoint_groups(b, def, location, &source);
            return;
        }
        let ModelEntityReference::Element(owner) = &b.subject else {
            self.error(
                "validation.rule-subject",
                location.clone(),
                "The member-group operator requires an element subject.",
                &source,
            );
            return;
        };
        for (i, role) in inst.roles.iter().enumerate() {
            self.group_owner(
                role, owner, &at!(location, "roles", i), &source,
                "Use members owned by the constrained element; cross-element groups require a different rule.",
            );
        }
    }

    fn member_reference_role(
        &mut self,
        subject: &ModelEntityReference,
        check: &MemberReferenceRole,
        source: &ValidationProvenance,
    ) {
        // Composition verifies the member type. Structural validation resolves its identity.
        let ModelEntityReference::Member(member) = subject else {
            return;
        };
        let Some((index, data)) = self
            .model
            .members
            .iter()
            .enumerate()
            .find(|(_, m)| m.id == member.id)
        else {
            return;
        };
        let location = ModelLocation {
            model_id: self.model.id.clone(),
            entity: Some(subject.clone()),
            path: vec![
                "model".into(),
                "members".into(),
                index.into(),
                "properties".into(),
                check.property.as_str().into(),
            ],
        };
        let Some(ModelValue::Reference(relationship @ ModelEntityReference::Relationship(_))) =
            data.properties.get(&check.property)
        else {
            self.error(
                "validation.member-reference",
                location,
                "Supply a relationship reference for this bound member.",
                source,
            );
            return;
        };
        let mut matches = self.bindings.iter().filter(|binding| {
            binding.subject == *relationship && binding.instance.definition == check.binding
        });
        let Some(binding) = matches.next() else {
            self.error(
                "validation.missing-reference-binding",
                location,
                "Bind the specified constraint on the referenced relationship.",
                source,
            );
            return;
        };
        if matches.next().is_some() {
            self.error(
                "validation.ambiguous-reference-binding",
                location,
                "Bind the specified constraint only once on the referenced relationship.",
                source,
            );
            return;
        }
        // Common role validation diagnoses absent or duplicate groups at the binding.
        if let Some(role) = binding.instance.roles.iter().find(|r| r.role == check.role)
            && !role.group.members.contains(member)
        {
            self.error(
                "validation.member-reference-role",
                location,
                "Reference a relationship whose specified role contains this member.",
                source,
            );
        }
    }

    fn endpoint_groups(
        &mut self,
        binding: &ConstraintBinding,
        def: &ConstraintDefinition,
        location: &ModelLocation,
        provenance: &ValidationProvenance,
    ) {
        const SOURCE: &str = "foundation:source";
        const TARGET: &str = "foundation:target";
        let relationship = match &binding.subject {
            ModelEntityReference::Relationship(subject) => {
                self.model.relationships.iter().find(|r| r.id == subject.id)
            }
            _ => None,
        };
        let Some(rel) = relationship else {
            self.error(
                "validation.rule-subject",
                location.clone(),
                &format!(
                    "The {} operator requires a relationship subject.",
                    def.rule.operator.id.trim_start_matches("foundation:")
                ),
                provenance,
            );
            return;
        };
        if def.roles.len() != 2
            || ![SOURCE, TARGET]
                .iter()
                .all(|id| def.roles.iter().any(|role| role.id == *id && role.ordered))
        {
            self.error(
                "validation.endpoint-roles",
                at!(location, "roles"),
                "Declare exactly two ordered roles, foundation:source and foundation:target.",
                provenance,
            );
            return;
        }
        // The common role checks already diagnose missing, unknown or duplicate bindings.
        let [first, second] = binding.instance.roles.as_slice() else {
            return;
        };
        let owners = match (first.role.as_str(), second.role.as_str()) {
            (SOURCE, TARGET) => [&rel.source, &rel.target],
            (TARGET, SOURCE) => [&rel.target, &rel.source],
            _ => return,
        };
        let left = first.group.members.len();
        let right = second.group.members.len();
        if left != right {
            let longer = usize::from(right > left);
            self.error(
                "validation.endpoint-group-length",
                at!(
                    location,
                    "roles",
                    longer,
                    "group",
                    "members",
                    left.min(right)
                ),
                "Supply one source and one target member at every position.",
                provenance,
            );
        }
        for (i, (role, owner)) in binding.instance.roles.iter().zip(owners).enumerate() {
            self.group_owner(
                role,
                owner,
                &at!(location, "roles", i),
                provenance,
                "Use a member owned by the relationship endpoint for this role.",
            );
        }
        if def.rule.operator.id != ENDPOINT_MEMBER_GROUPS_OPERATOR.0 {
            self.target_group(&binding.instance, &rel.target, location, provenance, def);
        }
    }

    fn target_group(
        &mut self,
        instance: &ConstraintInstance,
        target: &ElementReference,
        location: &ModelLocation,
        provenance: &ValidationProvenance,
        def: &ConstraintDefinition,
    ) {
        let parameters = &instance.parameters;
        let (
            Some(ModelValue::Scalar(Scalar::String(constraint))),
            Some(ModelValue::Scalar(Scalar::String(role))),
            2,
        ) = (
            parameters.get("foundation:targetConstraint"),
            parameters.get("foundation:targetRole"),
            parameters.iter().count(),
        )
        else {
            self.error(
                "validation.target-selection",
                at!(location, "parameters"),
                "Supply only foundation:targetConstraint and foundation:targetRole as strings.",
                provenance,
            );
            return;
        };
        let reference = ConstraintReference {
            pack: instance.definition.pack.clone(),
            id: constraint.clone(),
        };
        let declared = reference.resolve(&self.composition.packs).is_some_and(|d| {
            (
                d.rule.operator.id.as_str(),
                d.rule.operator.version.as_str(),
            ) == MEMBER_GROUP_OPERATOR
                && d.roles
                    .iter()
                    .any(|r| r.id == *role && r.ordered && r.distinct)
        });
        let mut matches = self.bindings.iter().filter(|b| {
            matches!(&b.subject, ModelEntityReference::Element(e) if e == target)
                && b.instance.definition == reference
        });
        let selected = matches
            .next()
            .and_then(|b| b.instance.roles.iter().find(|r| r.role == *role));
        let Some(expected) = selected
            .filter(|r| declared && !r.group.members.is_empty() && matches.next().is_none())
        else {
            self.error(
                "validation.target-selection",
                at!(location, "parameters"),
                "Select a nonempty ordered distinct role on exactly one target member-group binding in this pack.",
                provenance,
            );
            return;
        };
        // endpoint_groups has checked both role names, owners and arity.
        let source_index = usize::from(instance.roles[0].role != "foundation:source");
        let source = &instance.roles[source_index].group.members;
        let destination = &instance.roles[1 - source_index].group.members;
        if *destination != expected.group.members {
            self.error(
                "validation.target-group",
                at!(location, "roles", 1 - source_index, "group", "members"),
                "Supply the entire selected target group in declared order.",
                provenance,
            );
        }
        // Composition fixes one type per role and binding() checked every
        // member against it. Only the original operator also requires equality.
        if def.rule.operator.id == FIXED_TARGET_MEMBER_GROUP_OPERATOR.0 {
            return;
        }
        for (i, (a, b)) in source.iter().zip(destination).enumerate() {
            let member_type = |r: &MemberReference| {
                self.model
                    .members
                    .iter()
                    .find(|m| m.id == r.id)
                    .map(|m| &m.type_id)
            };
            if let (Some(left), Some(right)) = (member_type(a), member_type(b))
                && left != right
            {
                self.error(
                    "validation.paired-member-type",
                    at!(location, "roles", source_index, "group", "members", i),
                    "Pair members of the same declared type at this position.",
                    provenance,
                );
            }
        }
    }

    fn group_owner(
        &mut self,
        role: &BoundRole,
        owner: &ElementReference,
        location: &ModelLocation,
        provenance: &ValidationProvenance,
        message: &str,
    ) {
        for (j, member) in role.group.members.iter().enumerate() {
            if !self
                .model
                .members
                .iter()
                .any(|m| m.id == member.id && &m.owner == owner)
            {
                self.error(
                    "validation.member-owner",
                    at!(location, "group", "members", j),
                    message,
                    provenance,
                );
            }
        }
    }
}
