use super::*;
use std::collections::{BTreeMap, BTreeSet};

impl SemanticComparisonResult {
    fn difference(
        &mut self,
        section: ComparisonSection,
        path: Vec<PathSegment>,
        previous: Option<&DocumentJson>,
        next: Option<&DocumentJson>,
    ) {
        let kind = match (previous, next) {
            (Some(a), Some(b)) if key(a) == key(b) => return,
            (Some(_), Some(_)) => DifferenceKind::Changed,
            (Some(_), None) => DifferenceKind::Removed,
            (None, Some(_)) => DifferenceKind::Added,
            (None, None) => return,
        };
        let detach = |v: &DocumentJson| {
            let mut value = v.clone();
            data::canonical(&mut value);
            value
        };
        self.differences.push(SemanticDifference {
            kind,
            location: ComparisonLocation {
                model_id: self.before.model_id.clone(),
                section,
                path,
            },
            before: previous.map(detach),
            after: next.map(detach),
        });
    }
}
fn fields(data: &DocumentJson) -> impl Iterator<Item = &str> {
    let DocumentJson::Object(entries) = data else {
        unreachable!("typed record projection")
    };
    entries.iter().map(|(k, _)| k.as_str())
}
fn entities<T: DocumentData>(
    name: &str,
    left: &[T],
    right: &[T],
    id: impl Fn(&T) -> &str,
    result: &mut SemanticComparisonResult,
) {
    let left: BTreeMap<_, _> = left.iter().map(|e| (id(e), e)).collect();
    let right: BTreeMap<_, _> = right.iter().map(|e| (id(e), e)).collect();
    let ids: BTreeSet<_> = left.keys().chain(right.keys()).copied().collect();
    for id in ids {
        let a = left.get(id).map(|e| e.document_data());
        let b = right.get(id).map(|e| e.document_data());
        let (Some(a), Some(b)) = (&a, &b) else {
            result.difference(
                ComparisonSection::Model,
                vec![name.into(), id.into()],
                a.as_ref(),
                b.as_ref(),
            );
            continue;
        };
        for field in fields(a).filter(|k| *k != "id" && *k != "properties") {
            result.difference(
                ComparisonSection::Model,
                vec![name.into(), id.into(), field.into()],
                a.get(field),
                b.get(field),
            );
        }
        let a = a.get("properties").expect("entity property map");
        let b = b.get("properties").expect("entity property map");
        for prop in fields(a).chain(fields(b)).collect::<BTreeSet<_>>() {
            result.difference(
                ComparisonSection::Model,
                vec![name.into(), id.into(), "properties".into(), prop.into()],
                a.get(prop),
                b.get(prop),
            );
        }
    }
}
fn groups(bindings: &[ConstraintBinding]) -> BTreeMap<[&str; 6], DocumentJson> {
    let mut groups: BTreeMap<_, Vec<DocumentJson>> = BTreeMap::new();
    for b in bindings {
        let path = constraint_path(b);
        groups.entry(path).or_default().push(b.document_data());
    }
    groups
        .into_iter()
        .map(|(k, v)| (k, DocumentJson::Array(v)))
        .collect()
}
pub(super) fn compare(left: &Prepared, right: &Prepared, result: &mut SemanticComparisonResult) {
    let a = &left.model;
    let b = &right.model;
    result.difference(
        ComparisonSection::Model,
        vec!["name".into()],
        Some(&text(&a.name)),
        Some(&text(&b.name)),
    );
    entities(
        "elements",
        &a.elements,
        &b.elements,
        |e| e.id.as_str(),
        result,
    );
    entities("members", &a.members, &b.members, |e| e.id.as_str(), result);
    entities(
        "relationships",
        &a.relationships,
        &b.relationships,
        |e| e.id.as_str(),
        result,
    );
    let a = groups(&left.constraints);
    let b = groups(&right.constraints);
    for path in a.keys().chain(b.keys()).collect::<BTreeSet<_>>() {
        result.difference(
            ComparisonSection::Constraints,
            path.iter().map(|&k| k.into()).collect(),
            a.get(path),
            b.get(path),
        );
    }
}
