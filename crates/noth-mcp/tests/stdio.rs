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

#[test]
fn full_session() {
    let d = tempfile::tempdir().unwrap();
    let mut m = Mcp::start(d.path());
    let init = m.req("initialize", json!({"protocolVersion":"2025-06-18","capabilities":{},"clientInfo":{"name":"t","version":"1"}}));
    assert_eq!(init["result"]["protocolVersion"], "2025-06-18");
    assert_eq!(init["result"]["serverInfo"]["name"], "noth");
    m.send(json!({"jsonrpc":"2.0","method":"notifications/initialized"}));

    let list = m.req("tools/list", json!({}));
    let tools = list["result"]["tools"].as_array().unwrap();
    let names: Vec<_> = tools.iter().map(|t| t["name"].as_str().unwrap()).collect();
    assert_eq!(names, vec!["proj", "get", "put", "set", "start", "stop", "pick", "ask", "commit"]);
    let size = serde_json::to_string(&list["result"]).unwrap().len();
    assert!(size < 2500, "tools/list is {size} bytes");

    // no proj call first: auto-creates "default"
    let (err, r) = m.call("put", json!({"nodes":[{"ref":"p","title":"Plan"},{"ref":"i","title":"Implement","after":["p"]},
        {"ref":"v","title":"Verify","after":["p"]},{"ref":"g","k":"and","after":["i","v"]},
        {"ref":"r","title":"Release","after":["g"]}]}));
    assert!(!err, "{r}");
    assert_eq!(r["map"]["g"], "n4");

    let (err, _) = m.call("set", json!({"id":"n1","s":"done"}));
    assert!(!err);
    let (_, g) = m.call("get", json!({}));
    assert_eq!(g["ready"], json!(["n2", "n3"]));
    assert_eq!(g["nodes"].as_array().unwrap().len(), 5);
    let raw = serde_json::to_string(&g).unwrap();
    assert!(!raw.contains("\n") && !raw.contains("null"));

    let (err, _) = m.call("set", json!({"items":[{"id":"n2","s":"done"},{"id":"n3","s":"done"}]}));
    assert!(!err);
    let (_, n) = m.call("get", json!({"id":"n4"}));
    assert_eq!(n["s"], "done");
    // batch whose items depend on each other must still replay identically (export → import)
    m.call("put", json!({"nodes":[{"ref":"x","title":"X"},{"ref":"y","title":"Y","after":["x"]}]}));
    let (err, _) = m.call("set", json!({"items":[{"id":"n6","s":"done"},{"id":"n7","s":"run"}]}));
    assert!(!err);
    let st = noth_core::store::Store::open(d.path().to_path_buf()).unwrap();
    st.import(&st.export("default").unwrap()).expect("export of batch-set project must import");

    let (err, r) = m.call("set", json!({"id":"n5","s":"ok"}));
    assert!(err);
    assert!(r["err"].is_string());

    // start / stop by node id (single id or list)
    m.call("put", json!({"nodes":[{"ref":"w","title":"W"}]}));
    let (err, r) = m.call("start", json!({"id":"n8"}));
    assert!(!err, "{r}");
    let (_, n) = m.call("get", json!({"id":"n8"}));
    assert_eq!(n["s"], "run");
    let (err, _) = m.call("stop", json!({"id":["n8"]}));
    assert!(!err);
    let (_, n) = m.call("get", json!({"id":"n8"}));
    assert_eq!(n["s"], "todo");
    assert_eq!(n["paused"], true);
    let (err, _) = m.call("start", json!({"id":"n4"}));
    assert!(err, "gates cannot be started");

    let (err, _) = m.call("commit", json!({"m":"plan"}));
    assert!(!err);
    let (_, since) = m.call("get", json!({"since": 1}));
    assert!(since["ev"].as_array().unwrap().len() > 1);

    let (_, ls) = m.call("proj", json!({"op":"ls"}));
    assert_eq!(ls[0]["id"], "default");

    let r = m.req("tools/call", json!({"name":"nope","arguments":{}}));
    assert_eq!(r["result"]["isError"], true);
    let r = m.req("bogus/method", json!({}));
    assert_eq!(r["error"]["code"], -32601);
}

#[test]
fn ask_wait_returns_answer() {
    let d = tempfile::tempdir().unwrap();
    let mut m = Mcp::start(d.path());
    m.req("initialize", json!({"protocolVersion":"2025-06-18","capabilities":{}}));
    m.call("proj", json!({"op":"new","name":"q"}));
    m.call("put", json!({"nodes":[{"title":"Decide"}]}));
    let home = d.path().to_path_buf();
    let t = std::thread::spawn(move || {
        std::thread::sleep(std::time::Duration::from_millis(800));
        let s = noth_core::store::Store::open(home).unwrap();
        s.mutate("q", noth_core::model::Actor::User, |g, ev| {
            noth_core::ops::answer(g, "n1", "Yes", noth_core::model::Actor::User, ev)
        }).unwrap();
    });
    let (err, r) = m.call("ask", json!({"id":"n1","q":"Ship?","wait":10}));
    t.join().unwrap();
    assert!(!err, "{r}");
    assert_eq!(r["a"], "Yes");
}
