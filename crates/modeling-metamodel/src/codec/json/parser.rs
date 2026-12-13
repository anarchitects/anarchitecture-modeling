use super::*;

pub(in crate::codec) struct Parser<'a> {
    text: &'a str,
    at: usize,
    nodes: usize,
    limits: DocumentCodecLimits,
    path: Vec<PathSegment>,
}
impl<'a> Parser<'a> {
    pub(in crate::codec) fn parse(
        bytes: &'a [u8],
        limits: DocumentCodecLimits,
    ) -> Result<DocumentJson, CodecFailure> {
        if bytes.len() > limits.max_bytes {
            return Err(limit(
                &[],
                "Document byte length exceeds the configured limit.",
            ));
        }
        let text = std::str::from_utf8(bytes).map_err(|e| utf8_error(bytes, e.valid_up_to()))?;
        let mut p = Self {
            text,
            at: 0,
            nodes: 0,
            limits,
            path: vec![],
        };
        let root = p.value()?;
        p.ws();
        if p.at != bytes.len() {
            return Err(p.error("Unexpected trailing content."));
        }
        Ok(root)
    }
    fn peek(&self) -> Option<u8> {
        self.text.as_bytes().get(self.at).copied()
    }
    fn eat(&mut self, c: u8) -> bool {
        if self.peek() == Some(c) {
            self.at += 1;
            true
        } else {
            false
        }
    }
    fn ws(&mut self) {
        while matches!(self.peek(), Some(b' ' | b'\t' | b'\r' | b'\n')) {
            self.at += 1;
        }
    }
    fn error(&self, msg: &str) -> CodecFailure {
        corrupt("codec.json", &self.path, msg)
    }
    fn count(&mut self) -> Result<(), CodecFailure> {
        self.nodes += 1;
        if self.nodes > self.limits.max_nodes {
            Err(limit(
                &self.path,
                "JSON node/key count exceeds the configured limit.",
            ))
        } else {
            Ok(())
        }
    }
    fn value(&mut self) -> Result<DocumentJson, CodecFailure> {
        if self.path.len() > self.limits.max_depth {
            return Err(limit(
                &self.path,
                "JSON nesting exceeds the configured limit.",
            ));
        }
        self.count()?;
        self.ws();
        match self.peek() {
            Some(b'{') => self.object(),
            Some(b'[') => self.array(),
            Some(b'"') => self.string().map(DocumentJson::String),
            Some(b'-' | b'0'..=b'9') => self.number(),
            _ => {
                for (token, v) in [
                    ("true", DocumentJson::Bool(true)),
                    ("false", DocumentJson::Bool(false)),
                    ("null", DocumentJson::Null),
                ] {
                    if self.text[self.at..].starts_with(token) {
                        self.at += token.len();
                        return Ok(v);
                    }
                }
                Err(self.error("Expected a JSON value."))
            }
        }
    }
    fn array(&mut self) -> Result<DocumentJson, CodecFailure> {
        self.at += 1;
        self.ws();
        let mut items = vec![];
        if !self.eat(b']') {
            loop {
                if items.len() >= self.limits.max_collection {
                    return Err(limit(
                        &self.path,
                        "Array length exceeds the configured limit.",
                    ));
                }
                self.path.push(items.len().into());
                items.push(self.value()?);
                self.path.pop();
                self.ws();
                if self.eat(b']') {
                    break;
                }
                if !self.eat(b',') {
                    return Err(self.error("Expected comma or closing array bracket."));
                }
            }
        }
        Ok(DocumentJson::Array(items))
    }
    fn object(&mut self) -> Result<DocumentJson, CodecFailure> {
        self.at += 1;
        self.ws();
        let mut fields = vec![];
        let mut seen = HashSet::new();
        if !self.eat(b'}') {
            loop {
                self.ws();
                if self.peek() != Some(b'"') {
                    return Err(self.error("Expected an object key."));
                }
                self.count()?;
                let key = self.string()?;
                self.path.push(key.as_str().into());
                check_key(&key, &self.path)?;
                if !seen.insert(key.clone()) {
                    return Err(corrupt(
                        "codec.duplicate-key",
                        &self.path,
                        "Duplicate decoded JSON keys are not allowed.",
                    ));
                }
                if fields.len() >= self.limits.max_collection {
                    self.path.pop();
                    return Err(limit(
                        &self.path,
                        "Object property count exceeds the configured limit.",
                    ));
                }
                self.ws();
                if !self.eat(b':') {
                    return Err(self.error("Expected a colon after the object key."));
                }
                fields.push((key, self.value()?));
                self.path.pop();
                self.ws();
                if self.eat(b'}') {
                    break;
                }
                if !self.eat(b',') {
                    return Err(self.error("Expected comma or closing object brace."));
                }
            }
        }
        fields.sort_by_key(|(k, _)| array_index(k));
        Ok(DocumentJson::Object(fields))
    }
    fn number(&mut self) -> Result<DocumentJson, CodecFailure> {
        let start = self.at;
        self.eat(b'-');
        if !self.eat(b'0') && !self.digits() {
            return Err(self.error("Expected a JSON value."));
        }
        // A malformed suffix remains for the enclosing JSON production to reject.
        let fraction = self.at;
        if self.eat(b'.') && !self.digits() {
            self.at = fraction;
        }
        let exponent = self.at;
        if self.eat(b'e') || self.eat(b'E') {
            if !self.eat(b'+') {
                self.eat(b'-');
            }
            if !self.digits() {
                self.at = exponent;
            }
        }
        let raw = &self.text[start..self.at];
        let value = raw
            .parse::<f64>()
            .map_err(|_| self.error("Expected a JSON value."))?;
        check_number(value, &self.path)?;
        if decimal(raw) != decimal(&spelling(value)) {
            return Err(corrupt(
                "codec.number",
                &self.path,
                "This decimal literal would lose numeric information when encoded again.",
            ));
        }
        Ok(DocumentJson::Number(value))
    }
    fn digits(&mut self) -> bool {
        let start = self.at;
        while matches!(self.peek(), Some(b'0'..=b'9')) {
            self.at += 1;
        }
        self.at != start
    }
    fn string(&mut self) -> Result<String, CodecFailure> {
        // Locate the closing quote under the encoded UTF-16 budget before
        // interpreting escapes. Both budgets apply even to malformed strings.
        let mut raw_units = 1;
        let mut escaped = false;
        let mut closed = false;
        for c in self.text[self.at + 1..].chars() {
            raw_units += c.len_utf16();
            if raw_units > self.limits.max_string_length * 6 + 2 {
                return Err(limit(
                    &self.path,
                    "Encoded string exceeds the configured string budget.",
                ));
            }
            if c == '"' && !escaped {
                closed = true;
                break;
            }
            escaped = c == '\\' && !escaped;
        }
        if !closed {
            return Err(self.error("Unterminated JSON string."));
        }
        self.at += 1;
        let mut result = String::new();
        let mut units = 0;
        while let Some(c) = self.peek() {
            if self.eat(b'"') {
                return Ok(result);
            }
            let ch = if self.eat(b'\\') {
                let escaped = self
                    .peek()
                    .ok_or_else(|| self.error("Unterminated JSON string."))?;
                self.at += 1;
                match escaped {
                    b'"' => '"',
                    b'\\' => '\\',
                    b'/' => '/',
                    b'b' => '\u{8}',
                    b'f' => '\u{c}',
                    b'n' => '\n',
                    b'r' => '\r',
                    b't' => '\t',
                    b'u' => self.unicode()?,
                    _ => return Err(self.error("Invalid JSON string escape or control character.")),
                }
            } else {
                if c < 32 {
                    return Err(self.error("Invalid JSON string escape or control character."));
                }
                let ch = self.text[self.at..]
                    .chars()
                    .next()
                    .expect("peeked valid UTF-8");
                self.at += ch.len_utf8();
                ch
            };
            units += ch.len_utf16();
            if units > self.limits.max_string_length {
                return Err(limit(&self.path, "String exceeds the UTF-16 length limit."));
            }
            result.push(ch);
        }
        Err(self.error("Unterminated JSON string."))
    }
    fn hex(&mut self) -> Result<u32, CodecFailure> {
        let mut n = 0;
        for _ in 0..4 {
            let digit = self
                .peek()
                .and_then(|b| (b as char).to_digit(16))
                .ok_or_else(|| self.error("Invalid JSON string escape or control character."))?;
            self.at += 1;
            n = n * 16 + digit;
        }
        Ok(n)
    }
    fn unicode(&mut self) -> Result<char, CodecFailure> {
        let mut code = self.hex()?;
        let bad = || {
            corrupt(
                "codec.unicode",
                &self.path,
                "Unpaired UTF-16 surrogates are not representable UTF-8 text.",
            )
        };
        if (0xd800..=0xdbff).contains(&code) {
            if !self.text[self.at..].starts_with("\\u") {
                return Err(bad());
            }
            self.at += 2;
            let low = self.hex()?;
            if !(0xdc00..=0xdfff).contains(&low) {
                return Err(corrupt(
                    "codec.unicode",
                    &self.path,
                    "Unpaired UTF-16 surrogates are not representable UTF-8 text.",
                ));
            }
            code = 0x10000 + (code - 0xd800) * 1024 + low - 0xdc00;
        }
        char::from_u32(code).ok_or_else(|| {
            corrupt(
                "codec.unicode",
                &self.path,
                "Unpaired UTF-16 surrogates are not representable UTF-8 text.",
            )
        })
    }
}
fn utf8_error(bytes: &[u8], start: usize) -> CodecFailure {
    let count = match bytes[start] {
        0xc2..=0xdf => 1,
        0xe0..=0xef => 2,
        0xf0..=0xf4 => 3,
        _ => return corrupt("codec.utf8", &[start.into()], "Invalid UTF-8 leading byte."),
    };
    for i in start + 1..=start + count {
        if !matches!(bytes.get(i), Some(0x80..=0xbf)) {
            return corrupt(
                "codec.utf8",
                &[i.into()],
                "Invalid or truncated UTF-8 continuation.",
            );
        }
    }
    corrupt(
        "codec.utf8",
        &[(start + count).into()],
        "Overlong, surrogate or out-of-range UTF-8 encoding.",
    )
}
