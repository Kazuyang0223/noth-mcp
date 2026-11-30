use noth_core::drift;
use noth_core::engine::settle;
use noth_core::model::*;
use noth_core::ops::{self, PutReq, SetReq};
use serde_json::json;

/// Same order as the store pipeline: op → drift::check → settle.
fn step(g: &mut Graph, by: Actor, commit: Option<u64>, f: impl FnOnce(&mut Graph)) -> Vec<noth_core::history::Event> {
    let prev = g.clone();
    f(g);
    let mut ev = vec![];
    drift::check(&prev, g, by, commit, &mut ev);
    settle(&prev, g, &mut ev);
    ev
}
fn put(g: &mut Graph, commit: Option<u64>, v: serde_json::Value) {
    step(g, Actor::Ai, commit, |g| { ops::put(g, serde_json::from_value::<PutReq>(v).unwrap(), Actor::Ai, &mut vec![]).unwrap(); });
}
fn set(g: &mut Graph, id: &str, s: &str) -> Vec<noth_core::history::Event> {
    let req: SetReq = serde_json::from_value(json!({"id": id, "s": s})).unwrap();
    step(g, Actor::Ai, None, |g| ops::set(g, req, Actor::Ai, &mut vec![]).unwrap())
}
fn d(g: &Graph, id: &str) -> Vec<Drift> { g.node(id).unwrap().drift.clone() }
fn plan() -> Graph {
    let mut g = Graph::default();
    put(&mut g, None, json!({"nodes":[{"ref":"p","title":"Plan"},{"ref":"i","title":"Implement","after":["p"]},
        {"ref":"v","title":"Verify","after":["p"]},{"ref":"g","k":"and","after":["i","v"]},
        {"ref":"r","title":"Release","after":["g"]}]}));
    g
}

#[test]
fn skip_flag_when_not_ready() {
    let mut g = plan();
    let ev = set(&mut g, "n5", "run");
    assert_eq!(d(&g, "n5"), vec![Drift::Skip]);
    assert!(ev.iter().any(|e| e.op == "drift" && e.by == Actor::Sys));
    assert!(d(&g, "n1").is_empty());
}

#[test]
fn ready_node_and_run_to_done_not_flagged() {
    let mut g = plan();
    set(&mut g, "n1", "run");
    set(&mut g, "n1", "done");
    set(&mut g, "n2", "run");
    assert!(d(&g, "n1").is_empty());
    assert!(d(&g, "n2").is_empty());
}

#[test]
fn no_add_before_first_commit() {
    let g = plan();
    assert!(g.nodes.iter().all(|n| n.drift.is_empty()));
}

#[test]
fn add_after_commit() {
    let mut g = plan();
    put(&mut g, Some(5), json!({"nodes":[{"ref":"x","title":"Extra","after":["n1"]}]}));
    assert_eq!(d(&g, "n6"), vec![Drift::Add]);
    put(&mut g, Some(5), json!({"edges":[{"from":"n2","to":"n5"}]}));
    assert_eq!(d(&g, "n5"), vec![Drift::Add]);
}

#[test]
fn redo_flag() {
    let mut g = plan();
    set(&mut g, "n1", "done");
    set(&mut g, "n1", "run");
    assert_eq!(d(&g, "n1"), vec![Drift::Redo]);
}

#[test]
fn revive_flag() {
    let mut g = plan();
    set(&mut g, "n3", "off");
    set(&mut g, "n3", "todo");
    assert_eq!(d(&g, "n3"), vec![Drift::Revive]);
}

#[test]
fn sys_changes_never_flag() {
    let mut g = plan();
    for n in ["n1", "n2", "n3"] { set(&mut g, n, "done"); }
    assert_eq!(g.node("n4").unwrap().s, Status::Done);
    assert!(d(&g, "n4").is_empty());
    let mut g2 = plan();
    let prev = g2.clone();
    g2.node_mut("n5").unwrap().s = Status::Run;
    drift::check(&prev, &mut g2, Actor::Sys, None, &mut vec![]);
    assert!(d(&g2, "n5").is_empty());
}

#[test]
fn flags_not_duplicated() {
    let mut g = plan();
    set(&mut g, "n1", "done");
    set(&mut g, "n1", "run");
    set(&mut g, "n1", "done");
    set(&mut g, "n1", "run");
    assert_eq!(d(&g, "n1"), vec![Drift::Redo]);
}

#[test]
fn commit_clears_except_skip() {
    let mut g = plan();
    set(&mut g, "n5", "run");
    set(&mut g, "n3", "off");
    set(&mut g, "n3", "todo");
    assert_eq!(drift::open_count(&g), 2);
    drift::clear_on_commit(&mut g);
    assert_eq!(d(&g, "n5"), vec![Drift::Skip]);
    assert!(d(&g, "n3").is_empty());
    assert_eq!(drift::open_count(&g), 1);
}
