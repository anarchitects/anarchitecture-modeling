use serde_json::Value;

// JSON numeric equality also admits 1 and 1.0, without rounding distinct integers together.
pub fn same(actual: &Value, expected: &Value) -> bool {
    match (actual, expected) {
        (Value::Number(a), Value::Number(b)) => match (a.as_i128(), b.as_i128()) {
            (Some(x), Some(y)) => x == y,
            (None, None) => a.as_f64() == b.as_f64(),
            (Some(i), None) => b
                .as_f64()
                .is_some_and(|f| f.fract() == 0.0 && f as i128 == i),
            (None, Some(i)) => a
                .as_f64()
                .is_some_and(|f| f.fract() == 0.0 && f as i128 == i),
        },
        (Value::Array(a), Value::Array(b)) => {
            a.len() == b.len() && a.iter().zip(b).all(|(x, y)| same(x, y))
        }
        (Value::Object(a), Value::Object(b)) => {
            a.len() == b.len() && a.iter().all(|(k, v)| b.get(k).is_some_and(|w| same(v, w)))
        }
        _ => actual == expected,
    }
}
