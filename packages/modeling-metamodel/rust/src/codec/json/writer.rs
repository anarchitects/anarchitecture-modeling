use super::*;

pub(in crate::codec) fn write_json(
    root: Node,
    limits: DocumentCodecLimits,
) -> Result<Vec<u8>, CodecFailure> {
    let mut w = Writer {
        limits,
        remaining: limits.max_bytes,
        bytes: vec![],
        nodes: 0,
        path: vec![],
    };
    w.value(root)?;
    Ok(w.bytes)
}
struct Writer {
    limits: DocumentCodecLimits,
    remaining: usize,
    bytes: Vec<u8>,
    nodes: usize,
    path: Vec<PathSegment>,
}
impl Writer {
    fn charge(&mut self, count: usize) -> Result<(), CodecFailure> {
        if count > self.remaining {
            return Err(limit(
                &self.path,
                "Encoded JSON exceeds the configured byte limit.",
            ));
        }
        self.remaining -= count;
        Ok(())
    }
    fn push(&mut self, bytes: &[u8]) -> Result<(), CodecFailure> {
        self.charge(bytes.len())?;
        self.bytes.extend_from_slice(bytes);
        Ok(())
    }
    fn string(&mut self, s: &str) -> Result<(), CodecFailure> {
        if s.encode_utf16()
            .take(self.limits.max_string_length + 1)
            .count()
            > self.limits.max_string_length
        {
            return Err(limit(
                &self.path,
                "String exceeds the configured UTF-16 length limit.",
            ));
        }
        self.push(b"\"")?;
        for c in s.chars() {
            match c {
                '"' => self.push(br#"\""#)?,
                '\\' => self.push(br"\\")?,
                '\n' => self.push(br"\n")?,
                '\r' => self.push(br"\r")?,
                '\t' => self.push(br"\t")?,
                '\u{8}' => self.push(br"\b")?,
                '\u{c}' => self.push(br"\f")?,
                c if c < ' ' => self.push(format!("\\u{:04x}", c as u32).as_bytes())?,
                c => self.push(c.encode_utf8(&mut [0; 4]).as_bytes())?,
            }
        }
        self.push(b"\"")
    }
    fn value(&mut self, node: Node) -> Result<(), CodecFailure> {
        self.nodes += 1;
        if self.nodes > self.limits.max_nodes || self.path.len() > self.limits.max_depth {
            return Err(limit(&self.path, "JSON node/depth budget exceeded."));
        }
        let node = match node {
            Node::Child(v) => v.node(),
            other => other,
        };
        match node {
            Node::Null => self.push(b"null"),
            Node::Bool(b) => self.push(if b { b"true" } else { b"false" }),
            Node::Text(s) => self.string(s),
            Node::Number(n) => {
                check_number(n, &self.path)?;
                self.push(spelling(n).as_bytes())
            }
            Node::Array(len, items) => {
                if len > self.limits.max_collection {
                    return Err(limit(
                        &self.path,
                        "Array length exceeds the configured limit.",
                    ));
                }
                self.charge(2 + len.saturating_sub(1))?;
                self.bytes.push(b'[');
                for (i, v) in items.enumerate() {
                    if i > 0 {
                        self.bytes.push(b',');
                    }
                    self.path.push(i.into());
                    self.value(v)?;
                    self.path.pop();
                }
                self.bytes.push(b']');
                Ok(())
            }
            Node::Object(len, fields) => {
                if len > self.limits.max_collection {
                    return Err(limit(
                        &self.path,
                        "Object property count exceeds the configured limit.",
                    ));
                }
                let mut fields: Vec<_> = fields.collect();
                fields.sort_by_key(|(k, _)| array_index(k));
                let mut seen = HashSet::new();
                self.charge(2 + len.saturating_sub(1))?;
                self.bytes.push(b'{');
                for (i, (k, v)) in fields.into_iter().enumerate() {
                    if i > 0 {
                        self.bytes.push(b',');
                    }
                    self.path.push(k.into());
                    check_key(k, &self.path)?;
                    if !seen.insert(k) {
                        return Err(corrupt(
                            "codec.duplicate-key",
                            &self.path,
                            "Duplicate decoded JSON keys are not allowed.",
                        ));
                    }
                    self.nodes += 1;
                    if self.nodes > self.limits.max_nodes {
                        return Err(limit(&self.path, "JSON node/key budget exceeded."));
                    }
                    self.string(k)?;
                    self.push(b":")?;
                    self.value(v)?;
                    self.path.pop();
                }
                self.bytes.push(b'}');
                Ok(())
            }
            Node::Child(_) => unreachable!("wire types describe their own node"),
        }
    }
}
