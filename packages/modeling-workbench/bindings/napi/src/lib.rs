include!("../../../../../bindings/portable/workbench/mod.rs");

#[napi_derive::napi]
pub fn run(input: String) -> String {
    dispatch(&input)
}
