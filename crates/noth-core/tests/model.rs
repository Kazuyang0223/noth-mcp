use noth_core::model::*;
use noth_core::validate::parse_graph;
use noth_core::NothError;

#[test]
fn node_roundtrip_omits_empty() {
    let n = Node::new("n1", NodeKind::Task, "A", Actor::Ai);
    let s = serde_json::to_string(&n).unwrap();
    assert_eq!(s, r#"{"id":"n1","k":"task","title":"A","s":"todo","by":"ai"}"#);
    let back: Node = serde_json::from_str(&s).unwrap();
    assert_eq!(back, n);
}

#[test]
fn status_values() {
    for (txt, st) in [("todo", Status::Todo), ("run", Status::Run), ("done", Status::Done),
                      ("err", Status::Err), ("ask", Status::Ask), ("off", Status::Off)] {
        let v: Status = serde_json::from_str(&format!("\"{txt}\"")).unwrap();
        assert_eq!(v, st);
    }
}

#[test]
fn rejects_ok_status() {
    assert!(serde_json::from_str::<Status>("\"ok\"").is_err());
}

#[test]
fn rejects_unknown_field() {
    let j = r#"{"nodes":[{"id":"n1","k":"task","title":"A","s":"todo","by":"ai","zzz":1}],"edges":[],"next_n":2,"next_e":1,"seq":0}"#;
    assert!(parse_graph(j).is_err());
}

#[test]
fn rejects_non_json() {
    assert!(matches!(parse_graph("hello"), Err(NothError::Json(_))));
}

#[test]
fn parses_valid_graph_with_edge() {
    let j = r#"{"nodes":[{"id":"n1","k":"task","title":"A","s":"todo","by":"ai"},{"id":"n2","k":"and","title":"","s":"todo","by":"sys"}],"edges":[{"id":"e1","from":"n1","to":"n2","k":"flow","on":true}],"next_n":3,"next_e":2,"seq":0}"#;
    let g = parse_graph(j).unwrap();
    assert_eq!(g.incoming("n2", EdgeKind::Flow).len(), 1);
    assert_eq!(g.outgoing("n1", EdgeKind::Flow)[0].to, "n2");
}
