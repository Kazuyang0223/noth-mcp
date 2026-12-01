use serde_json::{json, Value};
use std::io::{BufRead, BufReader, Write};
use std::process::{Child, ChildStdin, ChildStdout, Command, Stdio};

struct Mcp {
    child: Child,
    stdin: ChildStdin,
    out: BufReader<ChildStdout>,
    id: u64,
}

impl Mcp {
    fn start(home: &std::path::Path) -> Mcp {
        let mut child = Command::new(env!("CARGO_BIN_EXE_noth-mcp"))
            .env("NOTH_HOME", home)
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .spawn()
            .unwrap();
        let stdin = child.stdin.take().unwrap();
        let out = BufReader::new(child.stdout.take().unwrap());
        Mcp { child, stdin, out, id: 0 }
    }
    fn send(&mut self, v: Value) {
        writeln!(self.stdin, "{}", v).unwrap();
        self.stdin.flush().unwrap();
    }
    fn req(&mut self, method: &str, params: Value) -> Value {
        self.id += 1;
        self.send(json!({"jsonrpc":"2.0","id":self.id,"method":method,"params":params}));
        let mut line = String::new();
        self.out.read_line(&mut line).unwrap();
        let v: Value = serde_json::from_str(&line).unwrap();
        assert_eq!(v["id"], self.id);
        v
    }
    /// Call a tool; returns (isError, parsed text payload).
    fn call(&mut self, name: &str, args: Value) -> (bool, Value) {
        let r = self.req("tools/call", json!({"name": name, "arguments": args}));
        let res = &r["result"];
        let text = res["content"][0]["text"].as_str().unwrap();
        (res["isError"].as_bool().unwrap_or(false), serde_json::from_str(text).unwrap())
    }
}
impl Drop for Mcp {
    fn drop(&mut self) { let _ = self.child.kill(); }
}

fn init(m: &mut Mcp) {
    let r = m.req("initialize", json!({"protocolVersion":"2025-06-18","capabilities":{},"clientInfo":{"name":"t","version":"1"}}));
    assert_eq!(r["result"]["serverInfo"]["name"], "noth");
    m.send(json!({"jsonrpc":"2.0","method":"notifications/initialized"}));
}

#[test]
fn tools_list_has_four() {
    let d = tempfile::tempdir().unwrap();
    let mut m = Mcp::start(d.path());
    init(&mut m);
    let list = m.req("tools/list", json!({}));
    let names: Vec<_> = list["result"]["tools"].as_array().unwrap().iter().map(|t| t["name"].as_str().unwrap().to_string()).collect();
    assert_eq!(names, ["file", "get", "put", "del"]);
}

#[test]
fn file_new_then_cur() {
    let d = tempfile::tempdir().unwrap();
    let mut m = Mcp::start(d.path());
    init(&mut m);
    let p = d.path().join("a.json");
    let (e, v) = m.call("file", json!({"op":"new","path":p,"name":"A"}));
    assert!(!e, "{v}");
    let (_, cur) = m.call("file", json!({"op":"cur"}));
    assert_eq!(cur["name"], "A");
    assert_eq!(std::path::PathBuf::from(cur["path"].as_str().unwrap()), p);
    let (_, rec) = m.call("file", json!({"op":"recent"}));
    assert_eq!(rec.as_array().unwrap().len(), 1);
}

#[test]
fn put_then_get_steps() {
    let d = tempfile::tempdir().unwrap();
    let mut m = Mcp::start(d.path());
    init(&mut m);
    let (e, v) = m.call("put", json!({"nodes":[{"ref":"s","kind":"run","title":"Go"},{"ref":"a","title":"Build","do":"cargo build","after":["s"]}]}));
    assert!(!e, "{v}");
    assert_eq!(v["ids"]["a"], "n2");
    let (_, g) = m.call("get", json!({}));
    assert_eq!(g["nodes"].as_array().unwrap().len(), 2);
    assert!(g.get("howToFollow").is_none(), "get omits howToFollow");
    assert!(g["nodes"][1].get("pos").is_none(), "get omits display-only fields");
    let (_, s) = m.call("get", json!({"as":"steps"}));
    assert!(s["steps"].as_str().unwrap().contains("cargo build"));
    assert!(s["how"].as_str().unwrap().contains("run"));
    let (_, one) = m.call("get", json!({"id":"n2"}));
    assert_eq!(one["node"]["title"], "Build");
    assert_eq!(one["edges"].as_array().unwrap().len(), 1);
}

#[test]
fn del_cascades() {
    let d = tempfile::tempdir().unwrap();
    let mut m = Mcp::start(d.path());
    init(&mut m);
    m.call("put", json!({"nodes":[{"ref":"s","kind":"run"},{"ref":"a","title":"A","after":["s"]}]}));
    let (e, v) = m.call("del", json!({"ids":["n2"]}));
    assert!(!e, "{v}");
    assert_eq!(v["removed"].as_array().unwrap().len(), 2);
    let (_, g) = m.call("get", json!({}));
    assert!(g["edges"].as_array().unwrap().is_empty());
}

#[test]
fn bad_args_return_err_text() {
    let d = tempfile::tempdir().unwrap();
    let mut m = Mcp::start(d.path());
    init(&mut m);
    let (e, v) = m.call("put", json!({"nodes":[{"titel":"typo"}]}));
    assert!(e);
    assert!(v["err"].as_str().unwrap().contains("titel"), "{v}");
    let (e, v) = m.call("del", json!({"ids":["nope"]}));
    assert!(e, "{v}");
}

#[test]
fn frames_via_put_and_get() {
    let d = tempfile::tempdir().unwrap();
    let mut m = Mcp::start(d.path());
    init(&mut m);
    let (e, v) = m.call("put", json!({"nodes":[{"ref":"s","kind":"run"},{"ref":"a","title":"UI","after":["s"]}],
        "frames":[{"ref":"fe","name":"Frontend","note":"React","nodes":["a"]}]}));
    assert!(!e, "{v}");
    assert_eq!(v["ids"]["fe"], "f1");
    let (_, g) = m.call("get", json!({}));
    assert_eq!(g["frames"][0]["nodes"][0], "n2");
    assert!(g["frames"][0].get("pos").is_none(), "display fields hidden");
    let (_, s) = m.call("get", json!({"as":"steps"}));
    assert!(s["steps"].as_str().unwrap().contains("Frontend"));
}
