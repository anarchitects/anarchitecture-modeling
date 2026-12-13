use super::*;
use std::collections::{HashMap, HashSet};

pub(super) fn inspect<'r, T>(
    rules: &'r [DefaultRule],
    ctx: &ChangeContext<T>,
    d: &mut Diagnostics,
) -> (Option<ComposedProfile>, Vec<&'r DefaultRule>) {
    let composition = match compose_modeling_profile(ctx.profile, ctx.registry) {
        Ok(c) => c,
        Err(errors) => {
            for e in errors {
                d.error(
                    &format!("plan.{}", e.code),
                    vec!["rules".into(), e.path.as_str().into()],
                    &e.message,
                    None,
                );
            }
            return (None, vec![]);
        }
    };
    let mut by_id = HashMap::new();
    for (i, r) in rules.iter().enumerate() {
        let path = vec!["rules".into(), i.into()];
        let origin = &r.origin;
        if by_id.insert(origin.rule.id.as_str(), r).is_some() {
            d.error(
                "plan.duplicate-rule",
                path.clone(),
                "Select each rule ID once in this bounded batch.",
                None,
            );
        }
        let mut registered = ctx
            .default_rules
            .iter()
            .filter(|other| other.origin == *origin);
        if registered.next() != Some(r) || registered.next().is_some() {
            d.error(
                "plan.unregistered-rule",
                path.clone(),
                "Use one exact, unchanged declarative rule from the host registry.",
                None,
            );
        }
        if !origin.rule.id.contains(':')
            || !crate::checks::exact_version(&origin.rule.version)
            || origin.rule.operator != defaults_operator()
        {
            d.error(
                "plan.unsupported-operator",
                path.clone(),
                "Use a namespaced, versioned rule with the supported defaults operator.",
                None,
            );
        }
        let valid_type = |t: &TypeReference, kind| {
            t.kind == kind
                && t.pack == origin.pack
                && resolve_type_definition(&composition, t).is_ok()
        };
        if !valid_type(&r.subject_type, TypeKind::Element) {
            d.error(
                "plan.incompatible-rule",
                path,
                "The rule must target a defined element type owned by its selected pack.",
                None,
            );
        }
        let mut keys = HashSet::new();
        for (j, m) in r.members.iter().enumerate() {
            let path = vec!["rules".into(), i.into(), "members".into(), j.into()];
            if !keys.insert(&m.key) || crate::checks::blank(&m.key) {
                d.error(
                    "plan.duplicate-output",
                    path.clone(),
                    "Use a nonblank, unique stable output key within the rule.",
                    None,
                );
            }
            if !valid_type(&m.member_type, TypeKind::Member) {
                d.error(
                    "plan.incompatible-rule",
                    path,
                    "Generate a defined member type owned by the rule pack.",
                    None,
                );
            }
        }
    }
    // Explicit stack keeps dependency depth independent of the native call stack.
    enum Visit<'a> {
        Enter(&'a str),
        Leave(&'a DefaultRule),
    }
    fn reverse_sorted<'a>(ids: impl Iterator<Item = &'a str>) -> Vec<&'a str> {
        let mut ids: Vec<_> = ids.collect();
        ids.sort_by(|a, b| b.encode_utf16().cmp(a.encode_utf16()));
        ids
    }
    let mut stack: Vec<_> = reverse_sorted(by_id.keys().copied())
        .into_iter()
        .map(Visit::Enter)
        .collect();
    let mut active = HashSet::new();
    let mut done = HashSet::new();
    let mut ordered = vec![];
    while let Some(step) = stack.pop() {
        match step {
            Visit::Enter(id) => {
                if done.contains(id) {
                    continue;
                }
                let Some(&rule) = by_id.get(id) else {
                    d.error(
                        "plan.missing-rule",
                        vec!["rules".into(), id.into()],
                        "Select the exact required rule explicitly.",
                        None,
                    );
                    continue;
                };
                if !active.insert(id) {
                    d.error(
                        "plan.rule-cycle",
                        vec!["rules".into(), id.into(), "dependsOn".into()],
                        "Break the rule dependency cycle; no recursive triggering is allowed.",
                        None,
                    );
                    continue;
                }
                stack.push(Visit::Leave(rule));
                stack.extend(
                    reverse_sorted(rule.depends_on.iter().map(String::as_str))
                        .into_iter()
                        .map(Visit::Enter),
                );
            }
            Visit::Leave(rule) => {
                let id = rule.origin.rule.id.as_str();
                for conflict in &rule.conflicts {
                    if by_id.contains_key(conflict.as_str()) {
                        d.error(
                            "plan.rule-conflict",
                            vec!["rules".into(), id.into(), "conflicts".into()],
                            "Resolve the declared incompatible rule selection.",
                            None,
                        );
                    }
                }
                active.remove(id);
                done.insert(id);
                ordered.push(rule);
            }
        }
    }
    (Some(composition), ordered)
}
