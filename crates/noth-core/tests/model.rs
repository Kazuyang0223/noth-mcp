use noth_core::model::{normalize, Kind, Node, Workflow};
use serde_json::json;

#[test]
fn roundtrip_keeps_field_names() {
    let mut w = Workflow::empty("x");
    let mut n = Node::new(Kind::Task, "n1".into());
    n.do_ = "build it".into();
    w.nodes.push(n);
    w.how = "how".into();
    let s = serde_json::to_string(&w).unwrap();
    for k in ["\"do\"", "\"in\"", "\"out\"", "\"howToFollow\"", "\"kind\":\"task\""] {
        assert!(s.contains(k), "{k} missing in {s}");
    }
    assert!(!s.contains("\"rules\""), "empty rules should be skipped: {s}");
    let back: Workflow = serde_json::from_str(&s).unwrap();
    assert_eq!(back, w);
}

#[test]
fn node_new_uses_kind_defaults() {
    let n = Node::new(Kind::Task, "n1".into());
    let ins: Vec<_> = n.ins.iter().map(|p| p.id.as_str()).collect();
    let outs: Vec<_> = n.outs.iter().map(|p| p.id.as_str()).collect();
    assert_eq!(ins, ["en", "i1"], "enable on top");
    assert_eq!(outs, ["done", "o1"], "done on top");
    let d = Node::new(Kind::Decision, "n2".into());
    let dins: Vec<_> = d.ins.iter().map(|p| p.id.as_str()).collect();
    let douts: Vec<_> = d.outs.iter().map(|p| p.id.as_str()).collect();
    assert_eq!(dins, ["en", "i1"], "decision enable on top");
    assert_eq!(douts, ["done", "else", "o1"], "decision done on top, then else");
}

#[test]
fn normalize_matches() {
    assert_eq!(normalize(&json!(true)), normalize(&json!("on")));
    assert_eq!(normalize(&json!("TRUE")), normalize(&json!(true)));
    assert_eq!(normalize(&json!(false)), normalize(&json!("Off")));
    assert_eq!(normalize(&json!(" Yes ")), normalize(&json!("yes")));
    assert_eq!(normalize(&json!(1)), normalize(&json!(1.0)));
    assert_ne!(normalize(&json!("a")), normalize(&json!("b")));
}
