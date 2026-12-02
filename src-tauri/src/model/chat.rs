//! Local LLM chat: OpenAI-style /v1/chat/completions on llama-server (with --jinja for tools and reasoning).
use serde::Serialize;
use serde_json::{json, Value};

/// Request body. `think`: reasoning ON/OFF (only sent when the model supports switching).
pub fn body(messages: &[Value], think: Option<bool>, tools: &[Value]) -> Value {
    let mut b = json!({ "messages": messages, "stream": false, "temperature": 0.6, "cache_prompt": true });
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
    let tool_calls = m["tool_calls"]
        .as_array()
        .into_iter()
        .flatten()
        .map(|c| json!({ "id": c["id"], "name": c["function"]["name"], "arguments": c["function"]["arguments"] }))
        .collect();
    Ok(Reply { content: content.trim().to_string(), reasoning, tool_calls })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn chat_body() {
        let tools = vec![json!({"type":"function","function":{"name":"read_flow"}}), json!({"type":"function","function":{"name":"edit_flow"}})];
        let b = body(&[json!({"role":"user","content":"hi"})], Some(false), &tools);
        assert_eq!(b["chat_template_kwargs"]["enable_thinking"], json!(false));
        assert_eq!(b["tools"].as_array().unwrap().len(), 2);
        let plain = body(&[], None, &[]);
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
    fn parse_error() {
        assert!(parse_reply(&json!({"error":{"message":"context too long"}})).unwrap_err().contains("context"));
    }
}
