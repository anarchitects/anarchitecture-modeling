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

#[test]
fn assessment_preserves_opaque_extensions_and_reports_incomplete_evidence() {
    let dir = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../../fixtures/conformance/v1");
    let scope = Scope::from_inputs(fixture::read(&dir, "inputs.json").unwrap()).unwrap();
    let data = |name: &str| {
        scope
            .resolve(&json!({"$ref":format!("/data/{name}")}))
            .unwrap()
    };
    let context = data("context");
    let assess =
        |checkpoint: Value| match metamodel::assess(&[checkpoint, context.clone()]).unwrap() {
            operations::Outcome::Returned(value) => value,
            _ => panic!("assessment must return a domain result"),
        };
    let mut cp = data("checkpoint");
    assert_eq!(assess(cp.clone())["status"], "valid");
    cp["snapshot"]["extensions"] = json!([data("extension")]);
    let partial = assess(cp);
    assert_eq!(partial["status"], "unsupported");
    assert_eq!(
        partial["semantics"]["extensions"][0],
        json!({
            "envelope":data("extension"),"status":"supported","semanticValidation":"not-performed"
        })
    );
    let mut external = data("externalCheckpoint");
    let unavailable = assess(external.clone());
    assert_eq!(
        unavailable["semantics"]["externalReferences"][0]["reason"],
        "missing-context"
    );
    external["snapshot"]["model"]["elements"][0]["properties"]["sample:asset"]["fields"]["ref:id"]
        ["value"] = json!("");
    let invalid = assess(external);
    assert_eq!(invalid["status"], "invalid");
    assert_eq!(
        invalid["semantics"]["externalReferences"][0]["field"],
        "ref:id"
    );
    assert_eq!(
        invalid["semantics"]["diagnostics"][0]["location"]["path"],
        json!([
            "model",
            "elements",
            0,
            "properties",
            "sample:asset",
            "fields",
            "ref:id"
        ])
    );
}

#[test]
fn assessment_preserves_property_diagnostic_order_and_rejects_lost_pins() {
    let dir = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../../fixtures/conformance/v1");
    let scope = Scope::from_inputs(fixture::read(&dir, "inputs.json").unwrap()).unwrap();
    let mut cp = scope.resolve(&json!({"$ref":"/data/checkpoint"})).unwrap();
    let mut ctx = scope.resolve(&json!({"$ref":"/data/context"})).unwrap();
    let properties = &mut cp["snapshot"]["model"]["elements"][0]["properties"];
    properties["extra:z"] = json!({"kind":"scalar","value":true});
    properties["extra:a"] = json!({"kind":"scalar","value":true});
    let pin = scope.resolve(&json!({"$ref":"/data/pin"})).unwrap();
    ctx["packs"][0]["types"][0]["pack"] = pin;
    let operations::Outcome::Returned(report) =
        metamodel::assess(&[cp.clone(), ctx.clone()]).unwrap()
    else {
        panic!("expected assessment")
    };
    let diagnostics = report["semantics"]["diagnostics"].as_array().unwrap();
    assert_eq!(diagnostics.len(), 2);
    assert_eq!(diagnostics[0]["location"]["path"][4], "extra:z");
    assert_eq!(diagnostics[1]["location"]["path"][4], "extra:a");
    ctx["packs"][0]["types"][0]["pack"]["version"] = json!("different");
    assert!(matches!(
        metamodel::assess(&[cp, ctx]),
        Err(Problem::Invalid(_))
    ));
}

mod evidence;
