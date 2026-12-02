//! Local LLM chat: OpenAI-style /v1/chat/completions on llama-server (with --jinja for tools and reasoning).
use serde::Serialize;
use serde_json::{json, Value};

/// Request body. `think`: reasoning ON/OFF (only sent when the model supports switching).
pub fn body(messages: &[Value], think: Option<bool>, tools: &[Value], stream: bool) -> Value {
    let mut b = json!({ "messages": messages, "stream": stream, "temperature": 0.6, "cache_prompt": true });
    if let Some(t) = think {
        b["chat_template_kwargs"] = json!({ "enable_thinking": t });
        b["reasoning_format"] = json!("deepseek"); // reasoning comes back separately, in reasoning_content
    }
    if !tools.is_empty() {
        b["tools"] = Value::Array(tools.to_vec());
    }
    b
}

#[derive(Debug, Clone, Serialize, PartialEq)]
pub struct Reply {
    pub content: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub reasoning: Option<String>,
    /// [{id, name, arguments (JSON text)}]
    pub tool_calls: Vec<Value>,
}

pub fn parse_reply(v: &Value) -> Result<Reply, String> {
    let m = &v["choices"][0]["message"];
    if m.is_null() {
        return Err(v["error"]["message"].as_str().unwrap_or("the model gave no answer").to_string());
    }
    let mut content = m["content"].as_str().unwrap_or("").to_string();
    let mut reasoning = m["reasoning_content"].as_str().filter(|s| !s.trim().is_empty()).map(str::to_string);
    // Some templates leave <think>…</think> inside the text.
    if reasoning.is_none() {
        if let (Some(a), Some(b)) = (content.find("<think>"), content.find("</think>")) {
            if a < b {
                reasoning = Some(content[a + 7..b].trim().to_string());
                content = format!("{}{}", &content[..a], &content[b + 8..]);
            }
        }
    }
    let mut tool_calls: Vec<Value> = m["tool_calls"]
        .as_array()
        .into_iter()
        .flatten()
        .map(|c| json!({ "id": c["id"], "name": c["function"]["name"], "arguments": c["function"]["arguments"] }))
        .collect();
    // Some chat templates leave tool calls in the text instead; pick them out.
    if tool_calls.is_empty() && content.contains("<tool_call>") {
        let (rest, calls) = text_tool_calls(&content);
        if !calls.is_empty() {
            content = rest;
            tool_calls = calls;
        }
    }
    Ok(Reply { content: content.trim().to_string(), reasoning, tool_calls })
}

/// A streamed reply (`stream: true`), read one server-sent-event line at a time.
#[derive(Default)]
pub struct Stream {
    content: String,
    reasoning: String,
    /// (id, name, arguments) by tool-call index
    calls: Vec<(String, String, String)>,
    error: Option<Value>,
}

impl Stream {
    /// One SSE line. Returns the new (reasoning, answer) text it carried.
    pub fn line(&mut self, line: &str) -> (String, String) {
        let Some(data) = line.trim().strip_prefix("data:").map(str::trim) else { return Default::default() };
        if data == "[DONE]" {
            return Default::default();
        }
        let Ok(v) = serde_json::from_str::<Value>(data) else { return Default::default() };
        if !v["error"].is_null() {
            self.error = Some(v["error"].clone());
            return Default::default();
        }
        let d = &v["choices"][0]["delta"];
        let r = d["reasoning_content"].as_str().unwrap_or("").to_string();
        let c = d["content"].as_str().unwrap_or("").to_string();
        self.reasoning.push_str(&r);
        self.content.push_str(&c);
        for tc in d["tool_calls"].as_array().into_iter().flatten() {
            let i = tc["index"].as_u64().unwrap_or(self.calls.len().saturating_sub(1) as u64) as usize;
            while self.calls.len() <= i {
                self.calls.push(Default::default());
            }
            let slot = &mut self.calls[i];
            if let Some(id) = tc["id"].as_str() {
                slot.0 = id.to_string();
            }
            if let Some(n) = tc["function"]["name"].as_str() {
                slot.1.push_str(n);
            }
            if let Some(a) = tc["function"]["arguments"].as_str() {
                slot.2.push_str(a);
            }
        }
        (r, c)
    }

    /// The whole reply, shaped like a non-streamed answer (for `parse_reply`).
    pub fn finish(self) -> Value {
        if let Some(e) = self.error {
            return json!({ "error": e });
        }
        let calls: Vec<Value> = self
            .calls
            .into_iter()
            .enumerate()
            .map(|(i, (id, name, args))| {
                let id = if id.is_empty() { format!("call_{}", i + 1) } else { id };
                json!({ "id": id, "type": "function", "function": { "name": name, "arguments": args } })
            })
            .collect();
        let mut m = json!({ "role": "assistant", "content": self.content, "reasoning_content": self.reasoning });
        if !calls.is_empty() {
            m["tool_calls"] = Value::Array(calls);
        }
        json!({ "choices": [{ "message": m }] })
    }
}

/// `<tool_call>…</tool_call>` blocks in the text, in either form:
/// `{"name":…, "arguments":{…}}` or `<function=name><parameter=key>value</parameter>…</function>`.
fn text_tool_calls(text: &str) -> (String, Vec<Value>) {
    let mut rest = String::new();
    let mut calls = vec![];
    let mut s = text;
    while let Some(a) = s.find("<tool_call>") {
        rest.push_str(&s[..a]);
        let body_start = a + "<tool_call>".len();
        let Some(b) = s[body_start..].find("</tool_call>") else {
            rest.push_str(&s[a..]);
            s = "";
            break;
        };
        let body = s[body_start..body_start + b].trim();
        s = &s[body_start + b + "</tool_call>".len()..];
        let id = format!("call_{}", calls.len() + 1);
        if let Ok(v) = serde_json::from_str::<Value>(body) {
            if let Some(name) = v["name"].as_str() {
                let args = match &v["arguments"] {
                    Value::String(x) => x.clone(),
                    Value::Null => "{}".into(),
                    o => o.to_string(),
                };
                calls.push(json!({ "id": id, "name": name, "arguments": args }));
            }
            continue;
        }
        let Some(f) = body.find("<function=") else { continue };
        let after = &body[f + "<function=".len()..];
        let Some(gt) = after.find('>') else { continue };
        let name = after[..gt].trim().to_string();
        let mut args = serde_json::Map::new();
        let mut p = &after[gt + 1..];
        while let Some(i) = p.find("<parameter=") {
            let q = &p[i + "<parameter=".len()..];
            let Some(gt) = q.find('>') else { break };
            let key = q[..gt].trim().to_string();
            let Some(end) = q[gt + 1..].find("</parameter>") else { break };
            let raw = q[gt + 1..gt + 1 + end].trim();
            args.insert(key, serde_json::from_str(raw).unwrap_or_else(|_| Value::String(raw.to_string())));
            p = &q[gt + 1 + end + "</parameter>".len()..];
        }
        calls.push(json!({ "id": id, "name": name, "arguments": Value::Object(args).to_string() }));
    }
    rest.push_str(s);
    (rest, calls)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn chat_body() {
        let tools = vec![json!({"type":"function","function":{"name":"read_flow"}}), json!({"type":"function","function":{"name":"edit_flow"}})];
        let b = body(&[json!({"role":"user","content":"hi"})], Some(false), &tools, true);
        assert_eq!(b["stream"], json!(true));
        assert_eq!(b["chat_template_kwargs"]["enable_thinking"], json!(false));
        assert_eq!(b["tools"].as_array().unwrap().len(), 2);
        let plain = body(&[], None, &[], false);
        assert!(plain.get("tools").is_none() && plain.get("chat_template_kwargs").is_none());
    }

    #[test]
    fn parse_reply_with_reasoning_and_tools() {
        let v = json!({"choices":[{"message":{"role":"assistant","content":"","reasoning_content":"Let me look.",
            "tool_calls":[{"id":"c1","type":"function","function":{"name":"read_flow","arguments":"{}"}}]}}]});
        let r = parse_reply(&v).unwrap();
        assert_eq!(r.reasoning.as_deref(), Some("Let me look."));
        assert_eq!(r.tool_calls, vec![json!({"id":"c1","name":"read_flow","arguments":"{}"})]);
    }

    #[test]
    fn parse_reply_think_tags_in_text() {
        let v = json!({"choices":[{"message":{"content":"<think>hmm</think>\nAnswer"}}]});
        let r = parse_reply(&v).unwrap();
        assert_eq!((r.content.as_str(), r.reasoning.as_deref()), ("Answer", Some("hmm")));
    }

    #[test]
    fn parse_xml_tool_calls_left_in_text() {
        let text = "I'll add it.\n<tool_call>\n<function=edit_flow>\n<parameter=nodes>\n[{\"ref\":\"t\",\"kind\":\"task\",\"title\":\"翻訳\"}]\n</parameter>\n<parameter=note>\nhello\n</parameter>\n</function>\n</tool_call>";
        let r = parse_reply(&json!({"choices":[{"message":{"content": text}}]})).unwrap();
        assert_eq!(r.content, "I'll add it.");
        assert_eq!(r.tool_calls.len(), 1);
        assert_eq!(r.tool_calls[0]["name"], json!("edit_flow"));
        let args: Value = serde_json::from_str(r.tool_calls[0]["arguments"].as_str().unwrap()).unwrap();
        assert_eq!(args["nodes"][0]["title"], json!("翻訳"));
        assert_eq!(args["note"], json!("hello"));
    }

    #[test]
    fn parse_json_tool_calls_left_in_text() {
        let text = "<tool_call>\n{\"name\": \"read_flow\", \"arguments\": {}}\n</tool_call>";
        let r = parse_reply(&json!({"choices":[{"message":{"content": text}}]})).unwrap();
        assert_eq!(r.content, "");
        assert_eq!(r.tool_calls[0]["name"], json!("read_flow"));
        assert_eq!(r.tool_calls[0]["arguments"], json!("{}"));
    }

    #[test]
    fn parse_error() {
        assert!(parse_reply(&json!({"error":{"message":"context too long"}})).unwrap_err().contains("context"));
    }
    #[test]
    fn stream_collects_pieces_and_tool_calls() {
        let mut s = Stream::default();
        let mut seen = vec![];
        for l in [
            r#"data: {"choices":[{"delta":{"reasoning_content":"Let "}}]}"#,
            r#"data: {"choices":[{"delta":{"reasoning_content":"me look."}}]}"#,
            "",
            r#"data: {"choices":[{"delta":{"content":"Hi"}}]}"#,
            r#"data: {"choices":[{"delta":{"tool_calls":[{"index":0,"id":"c1","function":{"name":"read_flow","arguments":"{\"a\""}}]}}]}"#,
            r#"data: {"choices":[{"delta":{"tool_calls":[{"index":0,"function":{"arguments":":1}"}}]}}]}"#,
            "data: [DONE]",
        ] {
            seen.push(s.line(l));
        }
        assert_eq!(seen[0], ("Let ".to_string(), String::new()));
        assert_eq!(seen[3], (String::new(), "Hi".to_string()));
        let r = parse_reply(&s.finish()).unwrap();
        assert_eq!(r.reasoning.as_deref(), Some("Let me look."));
        assert_eq!(r.content, "Hi");
        assert_eq!(r.tool_calls, vec![json!({"id":"c1","name":"read_flow","arguments":"{\"a\":1}"})]);
    }

    #[test]
    fn stream_error_line() {
        let mut s = Stream::default();
        s.line(r#"data: {"error":{"message":"context too long"}}"#);
        assert!(parse_reply(&s.finish()).unwrap_err().contains("context"));
    }
}
