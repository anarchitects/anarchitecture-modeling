include!("../../../../../bindings/portable/workbench/mod.rs");

#[wasm_bindgen::prelude::wasm_bindgen]
pub fn run(input: String) -> String {
    dispatch(&input)
}
