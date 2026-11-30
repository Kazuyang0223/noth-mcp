//! NOTH MCP server: newline-delimited JSON-RPC 2.0 over stdio. Only protocol messages go to stdout.
mod tools;

use noth_core::store::Store;
use serde_json::{json, Value};
use std::io::{self, BufRead, Write};

fn reply(out: &mut impl Write, id: &Value, body: (&str, Value)) {
    let msg = json!({ "jsonrpc": "2.0", "id": id, body.0: body.1 });
    let _ = writeln!(out, "{msg}");
    let _ = out.flush();
}

fn main() {
    let store = match Store::open_default() {
        Ok(s) => s,
        Err(e) => {
            eprintln!("noth-mcp: {e}");
            std::process::exit(1);
        }
    };
    let project = store.last_used().filter(|id| store.meta(id).is_ok());
    let mut ctx = tools::Ctx { store, project };
    let stdin = io::stdin();
    let mut out = io::stdout().lock();
    for line in stdin.lock().lines() {
        let Ok(line) = line else { break };
        if line.trim().is_empty() {
            continue;
        }
        let msg: Value = match serde_json::from_str(&line) {
            Ok(v) => v,
            Err(e) => {
                reply(&mut out, &Value::Null, ("error", json!({ "code": -32700, "message": e.to_string() })));
                continue;
            }
        };
        let Some(id) = msg.get("id").cloned() else { continue }; // notification
        let method = msg["method"].as_str().unwrap_or_default();
        let params = &msg["params"];
        let body = match method {
            "initialize" => (
                "result",
                json!({
                    "protocolVersion": params["protocolVersion"].as_str().unwrap_or("2025-06-18"),
                    "capabilities": { "tools": {} },
                    "serverInfo": { "name": "noth", "version": env!("CARGO_PKG_VERSION") },
                }),
            ),
            "ping" => ("result", json!({})),
            "tools/list" => ("result", json!({ "tools": tools::list() })),
            "tools/call" => {
                let name = params["name"].as_str().unwrap_or_default();
                let args = params.get("arguments").cloned().unwrap_or(json!({}));
                let (text, is_err) = match ctx.call(name, &args) {
                    Ok(v) => (v.to_string(), false),
                    Err(e) => (json!({ "err": e.to_string() }).to_string(), true),
                };
                ("result", json!({ "content": [{ "type": "text", "text": text }], "isError": is_err }))
            }
            _ => ("error", json!({ "code": -32601, "message": format!("method not found: {method}") })),
        };
        reply(&mut out, &id, body);
    }
}
