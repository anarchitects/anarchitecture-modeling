use serde_json::Value;
use std::process::Command;

fn run(args: &[&str]) -> (i32, Value) {
    let result = Command::new(env!("CARGO_BIN_EXE_modeling-conformance"))
        .args(args)
        .output()
        .unwrap();
    let report = serde_json::from_slice(&result.stdout).expect("a fixture report on stdout");
    (result.status.code().unwrap(), report)
}

#[test]
fn passes_every_baseline_case_once() {
    use std::{collections::BTreeSet, fs, path::Path};
    let root = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../../fixtures/conformance/v1");
    let read =
        |file: &str| serde_json::from_slice::<Value>(&fs::read(root.join(file)).unwrap()).unwrap();
    let mut expected = BTreeSet::new();
    for suite in read("manifest.json")["suites"].as_array().unwrap() {
        let file = suite.as_str().unwrap();
        for case in read(file).as_array().unwrap() {
            expected.insert((file.to_owned(), case["id"].as_str().unwrap().to_owned()));
        }
    }
    let (exit, report) = run(&[]);
    let cases = report["cases"].as_array().unwrap();
    let mut seen = BTreeSet::new();
    for case in cases {
        assert!(seen.insert((
            case["suite"].as_str().unwrap().to_owned(),
            case["id"].as_str().unwrap().to_owned()
        )));
        assert_eq!(case["status"], "passed", "{case}");
    }
    assert_eq!(expected, seen);
    assert_eq!(report["summary"]["unsupported"], 0);
    assert_eq!(report["summary"]["passed"], cases.len());
    assert_eq!(report["summary"]["mismatched"], 0);
    assert_eq!(exit, 0);
}

#[test]
fn negative_control_fails_on_the_actual_identity() {
    let (exit, report) = run(&["--negative-control"]);
    assert_eq!(exit, 1);
    let case = &report["cases"][0];
    assert_eq!(case["id"], "deliberately-wrong-identity");
    assert_eq!(case["status"], "mismatched");
    assert!(
        case["reason"]
            .as_str()
            .unwrap()
            .contains(r#"actual "001", expected "1""#)
    );
}
