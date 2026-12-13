// The JS facade projects host objects before serialization. Rust owns every
// decoded argument and returns a fresh string or byte array for each result.
#[derive(Debug)]
enum Problem {
    Invalid(String),
}
impl From<Problem> for JsError {
    fn from(Problem::Invalid(message): Problem) -> Self {
        JsError::new(&message)
    }
}

macro_rules! projection {
    ($name:ident, ($($arg:ident : $ty:ty),*), $body:expr) => {
        #[wasm_bindgen]
        #[allow(non_snake_case)]
        pub fn $name(input: &str) -> Result<String, JsError> {
            let ($($arg,)*): ($($ty,)*) = serde_json::from_str(input)?;
            let result = $body;
            Ok(serde_json::to_string(&result)?)
        }
    };
}
