use modeling_core::{ElementId, ModelDocument, ModelProfile, validate_model_structure};
fn main() {
    let model = ModelDocument::new(
        "one",
        "One",
        ModelProfile {
            id: "p".into(),
            version: "1".into(),
        },
    )
    .unwrap();
    assert!(validate_model_structure(&model).valid);
    assert_eq!(ElementId::new(" 001 ").unwrap().as_str(), " 001 ");
}
