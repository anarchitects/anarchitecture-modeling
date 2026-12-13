use super::*;

#[test]
fn exact_json_limits_include_keys_and_utf16_code_units() {
    // One object, one key, one array and two values. The astral character uses two UTF-16 units.
    let bytes = r#"{"k":["😃",1]}"#.as_bytes();
    let limits = DocumentCodecLimits {
        max_bytes: bytes.len(),
        max_depth: 2,
        max_nodes: 5,
        max_collection: 2,
        max_string_length: 2,
        ..Default::default()
    };
    let data = Parser::parse(bytes, limits).unwrap();
    assert_eq!(write_json(data.node(), limits).unwrap(), bytes);
    for below in [
        DocumentCodecLimits {
            max_bytes: bytes.len() - 1,
            ..limits
        },
        DocumentCodecLimits {
            max_depth: 1,
            ..limits
        },
        DocumentCodecLimits {
            max_nodes: 4,
            ..limits
        },
        DocumentCodecLimits {
            max_collection: 1,
            ..limits
        },
        DocumentCodecLimits {
            max_string_length: 1,
            ..limits
        },
    ] {
        assert_eq!(
            Parser::parse(bytes, below).unwrap_err().reason,
            CodecFailureReason::ResourceLimit
        );
        assert_eq!(
            write_json(data.node(), below).unwrap_err().reason,
            CodecFailureReason::ResourceLimit
        );
    }
}

#[test]
fn numeric_keys_and_binary64_decimals_match_portable_bytes() {
    let source = br#"{"b":0.000001,"12":1.2300e0,"01":5e-324,"2":0.0000001,"a":9007199254740991}"#;
    let expected = br#"{"2":1e-7,"12":1.23,"b":0.000001,"01":5e-324,"a":9007199254740991}"#;
    let limits = DOCUMENT_CODEC_LIMITS;
    let data = Parser::parse(source, limits).unwrap();
    assert_eq!(write_json(data.node(), limits).unwrap(), expected);
    for token in [
        "9007199254740992",
        "-0e100",
        "1.0000000000000001",
        "1e-325",
        "1e9999",
    ] {
        assert_eq!(
            Parser::parse(token.as_bytes(), limits).unwrap_err().code,
            "codec.number"
        );
    }
    for value in [f64::NAN, f64::INFINITY, -0.0] {
        assert_eq!(
            write_json(Node::Number(value), limits).unwrap_err().code,
            "codec.number"
        );
    }
}

#[test]
fn malformed_and_deep_sources_remain_recoverable() {
    let theme = HostTheme {
        id: "host".into(),
        tokens: Default::default(),
    };
    let ctx = AssessmentContext {
        packs: &[],
        validation_rules: &[],
        notations: &[],
        theme: &theme,
    };
    let deep = vec![b'['; 100_000];
    for (bytes, code) in [
        (deep.as_slice(), "codec.limit"),
        (&[0xf0, 0x9f][..], "codec.utf8"),
        (br#"{"x":0,"\u0078":1}"#, "codec.duplicate-key"),
        (br#"{"a":[{"__proto__":0}]}"#, "codec.unsafe-key"),
        (br#""\ud800""#, "codec.unicode"),
        (br#"[0,]"#, "codec.json"),
    ] {
        let read = decode_document(bytes, &ctx, None, DOCUMENT_CODEC_LIMITS);
        assert!(std::ptr::eq(bytes, read.source));
        assert_eq!(read.result.unwrap_err().code, code);
    }
    let deep_input = (0..256).fold(DocumentJson::Null, |v, _| DocumentJson::Array(vec![v]));
    assert_eq!(
        encode_document_data(&deep_input, &ctx, None, DOCUMENT_CODEC_LIMITS)
            .unwrap_err()
            .reason,
        CodecFailureReason::ResourceLimit
    );
}
