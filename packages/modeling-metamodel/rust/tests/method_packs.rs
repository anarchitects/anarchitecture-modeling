use anarchitects_modeling_core::ModelProfile;
use anarchitects_modeling_metamodel::{
    DOCUMENT_CODEC_LIMITS, Dimension, MethodPackSource, PackReference, ProfileDefinition,
    Selection, load_method_packs,
};

const MANIFEST: &str = r#"{
    "format":"modeling-method-pack","formatVersion":1,
    "artifact":{"id":"method-pack-demo","version":"0.2.0"},
    "pack":{"id":"demo","version":"2","contractVersion":"1"},
    "definition":"pack.json","requires":[],"conflicts":[],
    "examples":["examples/one.json"],"license":"Apache-2.0"
}"#;

const DEFINITION: &str = r#"{
    "id":"demo","version":"2","contractVersion":"1",
    "displayName":"Demo","implementation":"complete","dimensions":["method"],
    "requires":[],"conflicts":[],"extensions":[],
    "types":[{"kind":"element","id":"demo:item","properties":[
        {"id":"demo:owner","required":false,"value":{"kind":"reference","target":{"kind":"model"}},
         "defaultValue":{"kind":"reference","value":{"kind":"model","id":"instance"}}}
    ],"constraints":[]}],
    "constraints":[{"id":"demo:check","roles":[],"mandatory":true,
        "rule":{"id":"demo:rule","version":"1","operator":{"id":"foundation:member-group","version":"1"}}}]
}"#;

#[path = "assessment/member_reference.rs"]
mod member_reference;

fn profile() -> ProfileDefinition {
    ProfileDefinition {
        identity: ModelProfile {
            id: "example".into(),
            version: "1".into(),
        },
        selections: vec![Selection {
            dimension: Dimension::Method,
            pack: PackReference {
                id: "demo".into(),
                version: "2".into(),
                contract_version: "1".into(),
            },
        }],
    }
}
fn source(profile: &ProfileDefinition) -> MethodPackSource<'_> {
    MethodPackSource {
        artifact_id: "method-pack-demo",
        artifact_version: "0.2.0",
        pin: &profile.selections[0].pack,
        manifest: MANIFEST.as_bytes(),
        definition: DEFINITION.as_bytes(),
    }
}

#[test]
fn admits_only_exact_supplied_selections() {
    let profile = profile();
    let input = source(&profile);
    let loaded = load_method_packs(&profile, &[input]).unwrap();
    assert_eq!(&loaded.packs[0].pin, input.pin);
    assert!(
        loaded.packs[0].types[0].properties[0]
            .default_value
            .is_some()
    );
    assert_eq!(
        load_method_packs(&profile, &[]).unwrap_err()[0].code,
        "missing-pack"
    );
    assert_eq!(
        load_method_packs(&profile, &[input, input]).unwrap_err()[0].code,
        "duplicate-pack"
    );
    let mut other = profile.clone();
    other.selections[0].pack.version = "3".into();
    assert_eq!(
        load_method_packs(&other, &[input]).unwrap_err()[0].code,
        "incompatible-profile"
    );
    for invalid in [
        MethodPackSource {
            artifact_id: "other",
            ..input
        },
        MethodPackSource {
            artifact_version: "0.3.0",
            ..input
        },
        MethodPackSource {
            manifest: MANIFEST.replace("\"demo\"", "\"other\"").as_bytes(),
            ..input
        },
        MethodPackSource {
            definition: DEFINITION.replace("\"demo\"", "\"other\"").as_bytes(),
            ..input
        },
    ] {
        assert_eq!(
            load_method_packs(&profile, &[invalid]).unwrap_err()[0].code,
            "pack.mismatch"
        );
    }
}

#[test]
fn rejects_malformed_files_and_reports_the_source() {
    let profile = profile();
    let input = source(&profile);
    for (from, to, code) in [
        (
            "\"formatVersion\":1",
            "\"formatVersion\":2",
            "codec.unsupported-format",
        ),
        ("pack.json", "../pack.json", "codec.shape"),
        (
            "examples/one.json",
            "examples/../private.json",
            "codec.shape",
        ),
        ("0.2.0", "latest", "codec.version-pin"),
        (
            "\"requires\":[]",
            r#""requires":[{"id":"x","version":"1","contractVersion":"1"}]"#,
            "pack.mismatch",
        ),
        (
            "\"conflicts\":[]",
            r#""conflicts":[{"id":"x","version":"1","contractVersion":"1"}]"#,
            "pack.mismatch",
        ),
    ] {
        let manifest = MANIFEST.replace(from, to);
        let invalid = MethodPackSource {
            manifest: manifest.as_bytes(),
            ..input
        };
        let errors = load_method_packs(&profile, &[invalid]).unwrap_err();
        assert_eq!(errors[0].code, code);
        assert!(errors[0].path.starts_with("sources[0]"));
    }
    let too_large = vec![b' '; DOCUMENT_CODEC_LIMITS.max_bytes + 1];
    for (bytes, code) in [
        (&[0xff][..], "codec.utf8"),
        (too_large.as_slice(), "codec.limit"),
        (br#"{"id":1,"id":2}"#, "codec.duplicate-key"),
        (br#"{"script":"execute"}"#, "codec.unknown-field"),
        (
            DEFINITION
                .replace("\"required\":false", "\"required\":0")
                .as_bytes(),
            "codec.shape",
        ),
    ] {
        let invalid = MethodPackSource {
            definition: bytes,
            ..input
        };
        let errors = load_method_packs(&profile, &[invalid]).unwrap_err();
        assert_eq!(errors[0].code, code);
        assert!(errors[0].path.starts_with("sources[0].definition"));
        assert_eq!(errors, load_method_packs(&profile, &[invalid]).unwrap_err());
    }
}

#[test]
fn rejects_future_contracts_and_even_unused_unknown_operators() {
    let mut profile = profile();
    let unknown = DEFINITION.replace("foundation:member-group", "demo:untrusted");
    let invalid = MethodPackSource {
        definition: unknown.as_bytes(),
        ..source(&profile)
    };
    assert_eq!(
        load_method_packs(&profile, &[invalid]).unwrap_err()[0].code,
        "unsupported-operator"
    );
    profile.selections[0].pack.contract_version = "9".into();
    let future =
        |json: &str| json.replace("\"contractVersion\":\"1\"", "\"contractVersion\":\"9\"");
    let manifest = future(MANIFEST);
    let definition = future(DEFINITION);
    let invalid = MethodPackSource {
        manifest: manifest.as_bytes(),
        definition: definition.as_bytes(),
        ..source(&profile)
    };
    assert_eq!(
        load_method_packs(&profile, &[invalid]).unwrap_err()[0].code,
        "incompatible-contract"
    );
}

#[test]
fn composes_additive_definitions_and_honors_conflicts() {
    let mut profile = profile();
    profile.selections.push(Selection {
        dimension: Dimension::Target,
        pack: PackReference {
            id: "demo:add".into(),
            version: "1".into(),
            contract_version: "1.1".into(),
        },
    });
    let addon = MethodPackSource{
        artifact_id:"method-pack-addon",artifact_version:"0.1.0",pin:&profile.selections[1].pack,
        manifest:br#"{
          "format":"modeling-method-pack","formatVersion":1,
          "artifact":{"id":"method-pack-addon","version":"0.1.0"},
          "pack":{"id":"demo:add","version":"1","contractVersion":"1.1"},
          "definition":"pack.json","conflicts":[],"examples":["examples/one.json"],"license":"Apache-2.0",
          "requires":[{"id":"demo","version":"2","contractVersion":"1"}]
        }"#,
        definition:br#"{
          "id":"demo:add","version":"1","contractVersion":"1.1","displayName":"Add",
          "implementation":"complete","dimensions":["target"],"conflicts":[],
          "requires":[{"id":"demo","version":"2","contractVersion":"1"}],
          "types":[],"extensions":[],"constraints":[],
          "additiveProfile":{
            "targets":[{"kind":"element","id":"demo:item","pack":{"id":"demo","version":"2","contractVersion":"1"}}],
            "properties":[{"id":"demo:labels","required":false,"value":{"kind":"list",
                "items":{"kind":"scalar","valueType":"string"},"cardinality":{"min":0,"max":null}}}]
          }
        }"#,
    };
    let base = source(&profile);
    let result = load_method_packs(&profile, &[addon, base]).unwrap();
    assert_eq!(result.packs.len(), 2);
    let conflict = |json: &str| {
        json.replace(
            "\"conflicts\":[]",
            r#""conflicts":[{"id":"demo:add","version":"1","contractVersion":"1.1"}]"#,
        )
    };
    let manifest = conflict(MANIFEST);
    let definition = conflict(DEFINITION);
    let invalid = MethodPackSource {
        manifest: manifest.as_bytes(),
        definition: definition.as_bytes(),
        ..base
    };
    assert_eq!(
        load_method_packs(&profile, &[invalid, addon]).unwrap_err()[0].code,
        "incompatible-profile"
    );
}

#[test]
fn validates_references_inside_nested_properties() {
    let profile = profile();
    let dangling = DEFINITION.replace(
        r#""target":{"kind":"model"}"#,
        r#""target":{"kind":"element","types":[{
            "kind":"element","id":"demo:absent",
            "pack":{"id":"demo","version":"2","contractVersion":"1"}
        }]}"#,
    );
    let invalid = MethodPackSource {
        definition: dangling.as_bytes(),
        ..source(&profile)
    };
    assert_eq!(
        load_method_packs(&profile, &[invalid]).unwrap_err()[0].code,
        "missing-definition"
    );
}

#[test]
fn external_records_require_the_exact_contract_and_declaration() {
    let mut profile = profile();
    let external = r#"{"id":"demo:external","externalReference":{"version":"1"},"required":false,
       "value":{"kind":"record","fields":[
         {"id":"ref:encoding","required":true,"value":{"kind":"scalar","valueType":"string","permittedValues":["foundation:external-reference/1"]}},
         {"id":"ref:authority","required":true,"value":{"kind":"scalar","valueType":"string"}},
         {"id":"ref:id","required":true,"value":{"kind":"scalar","valueType":"string"}},
         {"id":"ref:kind","required":false,"value":{"kind":"scalar","valueType":"string"}},
         {"id":"ref:type","required":false,"value":{"kind":"scalar","valueType":"string"}},
         {"id":"ref:revision","required":false,"value":{"kind":"scalar","valueType":"string"}},
         {"id":"ref:source","required":false,"value":{"kind":"scalar","valueType":"string"}}
       ]}}"#;
    let definition =
        DEFINITION.replace("\"properties\":[", &format!("\"properties\":[{external},"));
    let invalid = MethodPackSource {
        definition: definition.as_bytes(),
        ..source(&profile)
    };
    assert_eq!(
        load_method_packs(&profile, &[invalid]).unwrap_err()[0].code,
        "invalid-definition"
    );
    profile.selections[0].pack.contract_version = "1.2".into();
    let upgrade =
        |json: &str| json.replace("\"contractVersion\":\"1\"", "\"contractVersion\":\"1.2\"");
    let manifest = upgrade(MANIFEST);
    let definition = upgrade(&definition);
    let valid = MethodPackSource {
        manifest: manifest.as_bytes(),
        definition: definition.as_bytes(),
        ..source(&profile)
    };
    let loaded = load_method_packs(&profile, &[valid]).unwrap();
    assert_eq!(
        loaded.packs[0].types[0].properties[0]
            .external_reference
            .as_deref(),
        Some("1")
    );
}
