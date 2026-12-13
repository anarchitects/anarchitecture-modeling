use super::*;

fn make_case(v: Value) -> Case {
    serde_json::from_value(v).unwrap()
}

#[test]
fn references_copy_prior_inputs_overlay_objects_and_reset_results_between_suites() {
    let mut scope = Scope::from_inputs(vec![
        (
            "base".into(),
            json!({"a/b":{"~x":[1,2]},"keep":true,"empty":null}),
        ),
        (
            "copy".into(),
            json!({"$ref":"/data/base","a/b":{"$ref":"/data/base/a~1b/~0x"}}),
        ),
    ])
    .unwrap();
    assert_eq!(
        scope.resolve(&json!({"$ref":"/data/copy"})).unwrap(),
        json!({"a/b":[1,2],"keep":true,"empty":null})
    );
    assert_eq!(
        scope
            .resolve(&json!({"$ref":"/data/base/a~1b/~0x/0"}))
            .unwrap(),
        json!(1)
    );
    scope.begin_suite();
    scope.save("step/1", json!({"value":["a","b"]}));
    let expr = json!([{"$ref":"/results/step~11/value/1"}]);
    assert_eq!(scope.resolve(&expr).unwrap(), json!(["b"]));
    scope.begin_suite();
    assert!(matches!(scope.resolve(&expr), Err(Problem::Invalid(_))));
    assert!(
        Scope::from_inputs(vec![
            ("a".into(), json!({"$ref":"/data/b"})),
            ("b".into(), json!(1))
        ])
        .is_err()
    );
    assert!(
        Scope::from_inputs(vec![("a".into(), Value::Null), ("a".into(), Value::Null)]).is_err()
    );
}

#[test]
fn pointers_and_oracles_distinguish_missing_from_null_and_compare_exact_json() {
    let actual = json!({"":null,"a/b":{"~":[1,2.0]},"field":true});
    for p in ["not-a-pointer", "/bad~", "/bad~9"] {
        assert!(fixture::check_pointer(p).is_err());
    }
    assert!(
        assert_fields(
            &actual,
            vec![("/", Value::Null), ("/a~1b/~0", json!([1.0, 2]))],
            &["/missing".into()]
        )
        .is_ok()
    );
    assert!(assert_fields(&actual, vec![("/missing", Value::Null)], &[]).is_err());
    assert!(assert_fields(&actual, vec![], &["/".into()]).is_err());
    assert!(assert_fields(&actual, vec![("/a~1b/~0/01", json!(2))], &[]).is_err());
    for wrong in [
        json!({"":null}),
        json!(true),
        json!({"":null,"a/b":{"~":[2,1]},"field":true}),
    ] {
        assert!(!fixture::same(&actual, &wrong));
    }
    assert!(fixture::same(&json!(-0.0), &json!(0)));
    assert!(!fixture::same(
        &json!(9007199254740993_u64),
        &json!(9007199254740992.0_f64)
    ));
}

#[test]
fn raw_bytes_accept_invalid_utf8_and_reject_noncanonical_hex() {
    assert_eq!(
        fixture::raw_bytes(&json!("ff000a80")).unwrap(),
        [255, 0, 10, 128]
    );
    assert!(fixture::raw_bytes(&json!("")).unwrap().is_empty());
    for bad in [json!("FF"), json!("a"), json!("0x"), json!(["ff"])] {
        assert!(fixture::raw_bytes(&bad).is_err());
    }
    let scope = Scope::from_inputs(vec![]).unwrap();
    let case = make_case(
        json!({"id":"bad-hex","op":"decodeDocument","args":["xz"],"expect":{"/source":"xz"}}),
    );
    assert!(matches!(check(&case, &scope), Err(Problem::Invalid(_))));
}

#[test]
fn supported_calls_with_unavailable_prerequisites_are_distinct_from_broken_references() {
    let mut scope = Scope::from_inputs(vec![]).unwrap();
    scope.begin_suite();
    let expr = json!({"$ref":"/results/not~1yet/~0value"});
    let case = make_case(
        json!({"id":"dependent","op":"createElementId","args":[expr],"expect":{"":"abc"}}),
    );
    assert!(matches!(check(&case, &scope), Err(Problem::Invalid(_))));
    scope.unavailable.insert("not/yet".into());
    assert!(matches!(check(&case, &scope), Err(Problem::Unavailable(_))));
    scope.save("available", json!("abc"));
    let pass = make_case(
        json!({"id":"use","op":"createElementId","args":[{"$ref":"/results/available"}],"expect":{"":{"$ref":"/results/available"}}}),
    );
    assert_eq!(check(&pass, &scope).unwrap(), Some(json!("abc")));
}

#[test]
fn a_declared_error_must_match_both_name_and_message() {
    let scope = Scope::from_inputs(vec![]).unwrap();
    for (arg, name, msg) in [
        ("valid", "Error", "element identity must be non-empty."),
        (" ", "Other", "element identity must be non-empty."),
        (" ", "Error", "wrong"),
    ] {
        let c = make_case(
            json!({"id":"bad-error","op":"createElementId","args":[arg],"throws":{"name":name,"message":msg}}),
        );
        assert!(matches!(check(&c, &scope), Err(Problem::Invalid(_))));
    }
    let missing = Path::new(env!("CARGO_MANIFEST_DIR")).join("Cargo.toml");
    assert!(run(&missing, false).is_err());
}
