use noth_core::edit::{del, put, PutReq};
use noth_core::model::{Kind, PType, Workflow};
use serde_json::json;

fn req(v: serde_json::Value) -> PutReq {
    serde_json::from_value(v).unwrap()
}

fn chain() -> Workflow {
    let mut w = Workflow::empty("t");
    put(&mut w, req(json!({"nodes":[
        {"ref":"s","kind":"run","title":"Start"},
        {"ref":"a","title":"Build","do":"cargo build","after":["s"]},
        {"ref":"b","title":"Test","after":["a"]}]}))).unwrap();
    w
}

#[test]
fn put_refs_and_after_create_sig_edges() {
    let mut w = Workflow::empty("t");
    let ids = put(&mut w, req(json!({"nodes":[
        {"ref":"s","kind":"run"},{"ref":"a","title":"A","after":["s"]},{"ref":"b","title":"B","after":["a"]}]}))).unwrap();
    assert_eq!(ids["s"], "n1");
    assert_eq!(ids["a"], "n2");
    assert_eq!(w.node("n2").unwrap().kind, Kind::Task, "kind defaults to task");
    assert_eq!(w.edges.len(), 2);
    let e = &w.edges[1];
    assert_eq!((e.from.0.as_str(), e.from.1.as_str(), e.to.0.as_str(), e.to.1.as_str()), ("n2", "o1", "n3", "i1"));
    assert_eq!(e.ty, PType::Sig);
    assert!(w.node("n3").unwrap().pos[0] > w.node("n2").unwrap().pos[0], "new node placed right of its source");
}

#[test]
fn put_update_only_given_fields() {
    let mut w = chain();
    put(&mut w, req(json!({"nodes":[{"id":"n2","title":"Build all"}]}))).unwrap();
    let n = w.node("n2").unwrap();
    assert_eq!(n.title, "Build all");
    assert_eq!(n.do_, "cargo build");
}

#[test]
fn put_rejects_bool_into_sig_and_changes_nothing() {
    let mut w = chain();
    let before = w.clone();
    let r = put(&mut w, req(json!({
        "nodes":[{"ref":"x","title":"X"}],
        "edges":[{"from":["n2","done"],"to":["n3","i1"]}]})));
    assert!(r.is_err());
    assert_eq!(w, before);
}

#[test]
fn put_edge_by_ref_and_update_color() {
    let mut w = chain();
    put(&mut w, req(json!({"nodes":[{"ref":"m","kind":"memory"}],
        "edges":[{"from":["n2","done"],"to":["m","i1"]}]}))).unwrap();
    let e = w.edges.iter().find(|e| e.to.0 == "n4").unwrap().clone();
    assert_eq!(e.ty, PType::Bool);
    put(&mut w, req(json!({"edges":[{"id":e.id,"color":"#ff0000"}]}))).unwrap();
    assert_eq!(w.edges.iter().find(|x| x.id == e.id).unwrap().color.as_deref(), Some("#ff0000"));
}

#[test]
fn del_node_cascades_edges() {
    let mut w = chain();
    let removed = del(&mut w, &["n2".into()]).unwrap();
    assert!(w.node("n2").is_none());
    assert!(w.edges.is_empty());
    assert!(removed.contains(&"n2".to_string()) && removed.len() == 3);
}

#[test]
fn del_port_cascades_edges() {
    let mut w = chain();
    del(&mut w, &["n3.i1".into()]).unwrap();
    assert!(w.node("n3").unwrap().in_port("i1").is_none());
    assert_eq!(w.edges.len(), 1);
}

#[test]
fn del_unknown_is_error_and_noop() {
    let mut w = chain();
    let before = w.clone();
    assert!(del(&mut w, &["n2".into(), "zz".into()]).is_err());
    assert_eq!(w, before);
}

#[test]
fn del_node_with_its_edge_listed_succeeds() {
    let mut w = chain();
    let removed = del(&mut w, &["n2".into(), "e1".into(), "n2".into()]).unwrap();
    assert!(w.node("n2").is_none());
    assert!(w.edges.is_empty());
    assert!(removed.contains(&"e1".to_string()));
}

#[test]
fn put_refless_new_node_keeps_after_and_placement() {
    let mut w = chain();
    put(&mut w, req(json!({"nodes":[{"title":"X","after":["n3"]}]}))).unwrap();
    let x = w.nodes.iter().find(|n| n.title == "X").unwrap().clone();
    assert!(w.edges.iter().any(|e| e.from.0 == "n3" && e.to.0 == x.id), "after edge missing");
    assert!(x.pos[0] > w.node("n3").unwrap().pos[0], "not placed");
}
