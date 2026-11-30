use noth_core::model::*;
use noth_core::ops::{self, PutReq, SetReq};
use noth_core::NothError;
use serde_json::json;

fn put(g: &mut Graph, v: serde_json::Value) -> noth_core::Result<ops::PutRes> {
    let req: PutReq = serde_json::from_value(v).unwrap();
    ops::put(g, req, Actor::Ai, &mut vec![])
}
fn set(g: &mut Graph, v: serde_json::Value) -> noth_core::Result<()> {
    let req: SetReq = serde_json::from_value(v).unwrap();
    ops::set(g, req, Actor::Ai, &mut vec![])
}
fn example(g: &mut Graph) -> ops::PutRes {
    put(g, json!({"nodes":[{"ref":"p","title":"Plan"},{"ref":"i","title":"Implement","after":["p"]},
        {"ref":"v","title":"Verify","after":["p"]},{"ref":"g","k":"and","after":["i","v"]},
        {"ref":"r","title":"Release","after":["g"]}]})).unwrap()
}

#[test]
fn put_with_refs_and_after() {
    let mut g = Graph::default();
    let r = example(&mut g);
    assert_eq!(g.nodes.len(), 5);
    assert_eq!(g.edges.len(), 5);
    let m: Vec<_> = ["p", "i", "v", "g", "r"].iter().map(|k| r.map[*k].clone()).collect();
    assert_eq!(m, vec!["n1", "n2", "n3", "n4", "n5"]);
    assert_eq!(g.node("n4").unwrap().k, NodeKind::And);
    assert_eq!(g.incoming("n4", EdgeKind::Flow).len(), 2);
}

#[test]
fn put_event_recorded() {
    let mut g = Graph::default();
    let mut ev = vec![];
    ops::put(&mut g, serde_json::from_value(json!({"nodes":[{"title":"A"}]})).unwrap(), Actor::User, &mut ev).unwrap();
    assert_eq!(ev.len(), 1);
    assert_eq!(ev[0].op, "put");
    assert_eq!(ev[0].by, Actor::User);
    assert_eq!(g.nodes[0].by, Actor::User);
}

#[test]
fn put_updates_existing() {
    let mut g = Graph::default();
    example(&mut g);
    put(&mut g, json!({"nodes":[{"id":"n2","title":"Impl v2","body":"memo"}]})).unwrap();
    assert_eq!(g.nodes.len(), 5);
    assert_eq!(g.node("n2").unwrap().title, "Impl v2");
    assert_eq!(g.node("n2").unwrap().body, "memo");
}

#[test]
fn put_unknown_id_errors() {
    let mut g = Graph::default();
    assert!(matches!(put(&mut g, json!({"nodes":[{"id":"n9","title":"x"}]})), Err(NothError::NotFound(_))));
}

#[test]
fn put_rejects_unknown_field() {
    assert!(serde_json::from_value::<PutReq>(json!({"nodes":[{"title":"x","delete":true}]})).is_err());
    assert!(serde_json::from_value::<PutReq>(json!({"del":["n1"]})).is_err());
}

#[test]
fn cycle_rejected() {
    let mut g = Graph::default();
    example(&mut g);
    let r = put(&mut g, json!({"edges":[{"from":"n5","to":"n1"}]}));
    assert!(matches!(r, Err(NothError::Cycle(_))));
    assert!(matches!(put(&mut g, json!({"edges":[{"from":"n1","to":"n1"}]})), Err(NothError::Cycle(_))));
}

#[test]
fn start_edge_loop_allowed() {
    let mut g = Graph::default();
    example(&mut g);
    put(&mut g, json!({"edges":[{"from":"n5","to":"n1","k":"start","label":"retry"}]})).unwrap();
    let e = g.edges.last().unwrap();
    assert_eq!(e.k, EdgeKind::Start);
    assert_eq!(e.label.as_deref(), Some("retry"));
}

#[test]
fn edge_disable_and_reenable_cycle_checked() {
    let mut g = Graph::default();
    put(&mut g, json!({"nodes":[{"ref":"a","title":"A"},{"ref":"b","title":"B","after":["a"]}]})).unwrap();
    put(&mut g, json!({"edges":[{"id":"e1","on":false}]})).unwrap();
    assert!(!g.edge("e1").unwrap().on);
    put(&mut g, json!({"edges":[{"from":"n2","to":"n1"}]})).unwrap();
    assert!(matches!(put(&mut g, json!({"edges":[{"id":"e1","on":true}]})), Err(NothError::Cycle(_))));
}

#[test]
fn set_timestamps() {
    let mut g = Graph::default();
    example(&mut g);
    set(&mut g, json!({"id":"n1","s":"run"})).unwrap();
    assert!(g.node("n1").unwrap().t0.is_some());
    set(&mut g, json!({"id":"n1","s":"done","result":"ok"})).unwrap();
    let n = g.node("n1").unwrap();
    assert!(n.t1.is_some());
    assert_eq!(n.result, "ok");
}

#[test]
fn set_pct_over_100_rejected() {
    let mut g = Graph::default();
    example(&mut g);
    assert!(matches!(set(&mut g, json!({"id":"n1","pct":150})), Err(NothError::Invalid(_))));
}

#[test]
fn off_sets_manual_and_clears() {
    let mut g = Graph::default();
    example(&mut g);
    set(&mut g, json!({"id":"n2","s":"off"})).unwrap();
    assert_eq!(g.node("n2").unwrap().off_by, Some(OffBy::Manual));
    set(&mut g, json!({"id":"n2","s":"todo"})).unwrap();
    assert_eq!(g.node("n2").unwrap().off_by, None);
}

#[test]
fn pick_rules() {
    let mut g = Graph::default();
    put(&mut g, json!({"nodes":[{"ref":"b","k":"branch","title":"?"},{"ref":"x","title":"X","after":["b"]},
        {"ref":"y","title":"Y","after":["b"]},{"ref":"z","title":"Z"}]})).unwrap();
    assert!(ops::pick(&mut g, "n1", vec!["n4".into()], Actor::Ai, &mut vec![]).is_err());
    assert!(ops::pick(&mut g, "n2", vec!["n3".into()], Actor::Ai, &mut vec![]).is_err());
    ops::pick(&mut g, "n1", vec!["n2".into()], Actor::User, &mut vec![]).unwrap();
    assert_eq!(g.node("n1").unwrap().picked, vec!["n2".to_string()]);
}

#[test]
fn ask_and_answer() {
    let mut g = Graph::default();
    example(&mut g);
    ops::ask(&mut g, "n2", "Use JWT?", Actor::Ai, &mut vec![]).unwrap();
    assert_eq!(g.node("n2").unwrap().s, Status::Ask);
    assert_eq!(g.node("n2").unwrap().q, "Use JWT?");
    ops::answer(&mut g, "n2", "Yes", Actor::User, &mut vec![]).unwrap();
    assert_eq!(g.node("n2").unwrap().s, Status::Run);
    assert_eq!(g.node("n2").unwrap().a, "Yes");
}

#[test]
fn ids_never_reused() {
    let mut g = Graph::default();
    example(&mut g);
    set(&mut g, json!({"id":"n5","s":"off"})).unwrap();
    let r = put(&mut g, json!({"nodes":[{"ref":"q","title":"Q"}]})).unwrap();
    assert_eq!(r.map["q"], "n6");
}
