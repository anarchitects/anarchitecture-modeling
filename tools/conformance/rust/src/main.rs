#[path = "../../../../bindings/portable/equality.rs"]
mod equality;
mod fixture;
#[path = "../../../../bindings/portable/metamodel/mod.rs"]
mod metamodel;
mod method_pack;
mod operations;

use fixture::{Case, Manifest, Problem, Scope, same};
use operations::Outcome;
use serde::Serialize;
use serde_json::{Value, json};
use std::collections::HashSet;
use std::path::Path;
use std::process::ExitCode;

const VERSION: u32 = 1;

#[derive(Debug, Serialize)]
#[serde(tag = "status", content = "reason", rename_all = "lowercase")]
enum Status {
    Passed,
    Unsupported(String),
    Mismatched(String),
}

fn check(case: &Case, scope: &Scope) -> Result<Option<Value>, Problem> {
    let invalid = |message: &str| Problem::Invalid(message.to_owned());
    let valid_oracle = match (&case.expect, &case.throws) {
        (Some(fields), None) => !fields.is_empty(),
        (None, Some(_)) => case.absent.is_empty(),
        _ => false,
    };
    if case.op.is_empty() || !valid_oracle {
        return Err(invalid(
            "expected an operation and either field assertions or a declared error",
        ));
    }
    for p in case
        .expect
        .iter()
        .flat_map(|m| m.keys())
        .chain(&case.absent)
    {
        fixture::check_pointer(p)?;
    }
    let args: Vec<_> = case
        .args
        .iter()
        .map(|v| scope.resolve(v))
        .collect::<Result<_, _>>()?;
    // Check decoder literals even when a native codec has not yet been implemented.
    if case.op == "decodeDocument" {
        fixture::raw_bytes(
            args.first()
                .ok_or_else(|| invalid("missing decoder bytes"))?,
        )?;
    }
    let mut expectations = Vec::new();
    if let Some(fields) = &case.expect {
        for (pointer, expr) in fields {
            let value = scope.resolve(expr)?;
            if matches!(
                (case.op.as_str(), pointer.as_str()),
                ("decodeDocument", "/source") | ("encodeDocument", "/bytes")
            ) {
                fixture::raw_bytes(&value)?;
            }
            expectations.push((pointer.as_str(), value));
        }
    }
    match (operations::invoke(&case.op, &args)?, &case.throws) {
        (Outcome::Threw(actual), Some(expected)) if &actual == expected => Ok(None),
        (Outcome::Threw(actual), expected) => Err(Problem::Invalid(format!(
            "operation returned {actual:?}, expected {expected:?}"
        ))),
        (Outcome::Returned(value), Some(expected)) => Err(Problem::Invalid(format!(
            "returned {value}, expected {expected:?}"
        ))),
        (Outcome::Returned(value), None) => {
            assert_fields(&value, expectations, &case.absent)?;
            Ok(Some(value))
        }
    }
}

fn assert_fields(
    value: &Value,
    expectations: Vec<(&str, Value)>,
    absent: &[String],
) -> Result<(), Problem> {
    for (p, wanted) in expectations {
        let actual = value
            .pointer(p)
            .ok_or_else(|| Problem::Invalid(format!("missing result at {p:?}")))?;
        if !fixture::same(actual, &wanted) {
            return Err(Problem::Invalid(format!(
                "at {p:?}: actual {actual}, expected {wanted}"
            )));
        }
    }
    for p in absent {
        if value.pointer(p).is_some() {
            return Err(Problem::Invalid(format!("unexpected result at {p:?}")));
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests;

#[derive(Serialize)]
struct CaseReport {
    suite: String,
    id: String,
    #[serde(flatten)]
    status: Status,
}

#[derive(Default, Serialize)]
struct Summary {
    passed: usize,
    mismatched: usize,
    unsupported: usize,
}

fn run(dir: &Path, negative: bool) -> Result<ExitCode, String> {
    let manifest: Manifest = fixture::read(dir, "manifest.json")?;
    if manifest.fixture_version != VERSION {
        return Err(format!(
            "unsupported fixtureVersion {}",
            manifest.fixture_version
        ));
    }
    let mut scope =
        Scope::from_inputs(fixture::read(dir, &manifest.inputs)?).map_err(|e| e.to_string())?;
    let suites = if negative {
        vec![manifest.negative_control]
    } else {
        manifest.suites
    };
    if suites.is_empty() {
        return Err("empty suite list".into());
    }
    let mut files = HashSet::new();
    let mut reports = Vec::new();
    let mut summary = Summary::default();
    for suite in suites {
        if !files.insert(suite.clone()) {
            return Err(format!("duplicate suite {suite}"));
        }
        let cases: Vec<Case> = fixture::read(dir, &suite)?;
        if cases.is_empty() {
            return Err(format!("{suite}: empty suite"));
        }
        scope.begin_suite();
        let mut ids = HashSet::new();
        for case in cases {
            if case.id.is_empty() || !ids.insert(case.id.clone()) {
                return Err(format!("{suite}: empty or duplicate case ID {:?}", case.id));
            }
            let status = match check(&case, &scope) {
                Ok(value) => {
                    if let Some(value) = value {
                        scope.save(&case.id, value);
                    }
                    summary.passed += 1;
                    Status::Passed
                }
                Err(problem) => {
                    scope.unavailable.insert(case.id.clone());
                    match problem {
                        Problem::Invalid(message) => {
                            summary.mismatched += 1;
                            Status::Mismatched(message)
                        }
                        Problem::Unavailable(message) => {
                            summary.unsupported += 1;
                            Status::Unsupported(message)
                        }
                    }
                }
            };
            reports.push(CaseReport {
                suite: suite.clone(),
                id: case.id,
                status,
            });
        }
    }
    println!(
        "{}",
        json!({"fixtureVersion":VERSION,"cases":reports,"summary":summary})
    );
    Ok(if summary.mismatched > 0 {
        ExitCode::FAILURE
    } else if summary.unsupported > 0 {
        ExitCode::from(2)
    } else {
        ExitCode::SUCCESS
    })
}

fn main() -> ExitCode {
    let args: Vec<_> = std::env::args().skip(1).collect();
    let mut dir = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../../fixtures/conformance/v1");
    let negative = match args.as_slice() {
        [] => false,
        [flag, path, coordinate, policy] if flag == "--method-pack" => {
            return match method_pack::check(Path::new(path), coordinate, policy) {
                Ok(()) => ExitCode::SUCCESS,
                Err(message) => {
                    eprintln!("{message}");
                    ExitCode::FAILURE
                }
            };
        }
        [flag, path] if flag == "--fixtures" => {
            dir = path.into();
            false
        }
        [flag] if flag == "--negative-control" => true,
        [flag] if flag == "--capabilities" => {
            println!(
                "{}",
                json!({"fixtureVersion":VERSION,"operations":operations::OPERATIONS.iter().map(|(name,_)| name).collect::<Vec<_>>()})
            );
            return ExitCode::SUCCESS;
        }
        _ => {
            eprintln!(
                "usage: modeling-conformance [--capabilities | --negative-control | --fixtures DIR | --method-pack DIR ID@VERSION POLICY]"
            );
            return ExitCode::FAILURE;
        }
    };
    run(&dir, negative).unwrap_or_else(|e| {
        eprintln!("{e}");
        ExitCode::FAILURE
    })
}

const REQUIRE_LOSSLESS_PROJECTION: bool = true;
