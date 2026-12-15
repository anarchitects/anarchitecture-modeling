use super::*;
use std::collections::HashSet;

impl Validator<'_> {
    pub(super) fn check_binding_structure(
        &mut self,
        bindings: &[ConstraintBinding],
        root: &ModelLocation,
    ) {
        for (i, b) in bindings.iter().enumerate() {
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
            let source = ValidationProvenance::constraint(r, constraint(self.composition, r));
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
        let Some(def) = constraint(self.composition, r).filter(|_| allowed) else {
            self.error(
                "validation.incompatible-constraint",
                location.clone(),
                "Use a constraint explicitly allowed by the subject type and selected pack.",
                &ValidationProvenance::constraint(r, None),
            );
            return;
        };
        let source = ValidationProvenance::constraint(r, Some(def));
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
            if decl.distinct
                && members.iter().map(|r| &r.id).collect::<HashSet<_>>().len() != members.len()
            {
                self.error(
                    "validation.duplicate-member",
                    at.clone(),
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
            return;
        }
        if count == 0
            || (
                def.rule.operator.id.as_str(),
                def.rule.operator.version.as_str(),
            ) != crate::MEMBER_GROUP_OPERATOR
        {
            self.report(
                "validation.unsupported-rule",
                location.clone(),
                "Register this exact rule with a supported bounded operator; role structure alone does not validate its meaning.",
                Some(&source),
                Severity::Warning,
            );
            return;
        }
        if inst.parameters.iter().next().is_some() {
            self.report(
                "validation.unsupported-parameters",
                at!(location, "parameters"),
                "The member-group operator has no parameters; their semantics are not validated.",
                Some(&source),
                Severity::Warning,
            );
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
            for (j, m) in role.group.members.iter().enumerate() {
                if !self
                    .model
                    .members
                    .iter()
                    .any(|entity| entity.id == m.id && entity.owner == *owner)
                {
                    self.error(
                        "validation.member-owner",
                        at!(location,"roles",i,"group","members",j),
                        "Use members owned by the constrained element; cross-element groups require a different rule.",
                        &source,
                    );
                }
            }
        }
    }
}
