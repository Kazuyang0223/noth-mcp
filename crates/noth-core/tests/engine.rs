use noth_core::engine::{ready, settle};
use noth_core::model::*;
use noth_core::ops::{self, PutReq, SetReq};
use serde_json::json;

/// Apply a mutation the way the store does: snapshot, mutate, settle.
fn step(g: &mut Graph, f: impl FnOnce(&mut Graph)) {
    let prev = g.clone();
    f(g);
    settle(&prev, g, &mut vec![]);
}
fn put(g: &mut Graph, v: serde_json::Value) {
    step(g, |g| { ops::put(g, serde_json::from_value::<PutReq>(v).unwrap(), Actor::Ai, &mut vec![]).unwrap(); });
}
fn set(g: &mut Graph, id: &str, s: &str) {
    let req: SetReq = serde_json::from_value(json!({"id": id, "s": s})).unwrap();
    step(g, |g| ops::set(g, req, Actor::Ai, &mut vec![]).unwrap());
}
fn pick(g: &mut Graph, id: &str, to: &[&str]) {
    step(g, |g| ops::pick(g, id, to.iter().map(|s| s.to_string()).collect(), Actor::User, &mut vec![]).unwrap());
}
fn s(g: &Graph, id: &str) -> Status { g.node(id).unwrap().s }

/// n1 Plan -> n2 Impl, n3 Verify -> n4 AND -> n5 Release
fn plan() -> Graph {
    let mut g = Graph::default();
    put(&mut g, json!({"nodes":[{"ref":"p","title":"Plan"},{"ref":"i","title":"Implement","after":["p"]},
        {"ref":"v","title":"Verify","after":["p"]},{"ref":"g","k":"and","after":["i","v"]},
        {"ref":"r","title":"Release","after":["g"]}]}));
    g
}

/// n1 branch -> n2 A, n3 B; n2,n3 -> n4 OR -> n5 C; n3 -> n6 Bonly
fn branchy(mode: &str) -> Graph {
    let mut g = Graph::default();
    put(&mut g, json!({"nodes":[{"ref":"b","k":"branch","mode":mode,"title":"Which?"},
        {"ref":"a","title":"A","after":["b"]},{"ref":"bb","title":"B","after":["b"]},
        {"ref":"o","k":"or","after":["a","bb"]},{"ref":"c","title":"C","after":["o"]},
        {"ref":"x","title":"Bonly","after":["bb"]}]}));
    g
}

#[test]
fn ready_set() {
    let mut g = plan();
    assert_eq!(ready(&g).into_iter().collect::<Vec<_>>(), vec!["n1"]);
    set(&mut g, "n1", "done");
    assert_eq!(ready(&g).into_iter().collect::<Vec<_>>(), vec!["n2", "n3"]);
}

#[test]
fn and_waits_for_all() {
    let mut g = plan();
    set(&mut g, "n1", "done");
    set(&mut g, "n2", "done");
    assert_eq!(s(&g, "n4"), Status::Todo);
    assert!(!ready(&g).contains("n5"));
    set(&mut g, "n3", "done");
    assert_eq!(s(&g, "n4"), Status::Done);
    assert!(ready(&g).contains("n5"));
}

#[test]
fn and_ignores_off_input() {
    let mut g = plan();
    set(&mut g, "n1", "done");
    set(&mut g, "n3", "off");
    set(&mut g, "n2", "done");
    assert_eq!(s(&g, "n4"), Status::Done);
}

#[test]
fn and_all_off_becomes_off() {
    let mut g = plan();
    set(&mut g, "n2", "off");
    set(&mut g, "n3", "off");
    assert_eq!(s(&g, "n4"), Status::Off);
    assert_eq!(g.node("n4").unwrap().off_by, Some(OffBy::Pick));
    set(&mut g, "n3", "todo");
    assert_eq!(s(&g, "n4"), Status::Todo);
}

#[test]
fn or_fires_on_any() {
    let mut g = Graph::default();
    put(&mut g, json!({"nodes":[{"ref":"a","title":"A"},{"ref":"b","title":"B"},{"ref":"o","k":"or","after":["a","b"]}]}));
    assert_eq!(s(&g, "n3"), Status::Todo);
    set(&mut g, "n2", "done");
    assert_eq!(s(&g, "n3"), Status::Done);
}

#[test]
fn gate_reverts_when_input_regresses() {
    let mut g = plan();
    for n in ["n1", "n2", "n3"] { set(&mut g, n, "done"); }
    assert_eq!(s(&g, "n4"), Status::Done);
    set(&mut g, "n2", "run");
    assert_eq!(s(&g, "n4"), Status::Todo);
}

#[test]
fn branch_user_goes_ask() {
    let g = branchy("user");
    assert_eq!(s(&g, "n1"), Status::Ask);
}

#[test]
fn branch_ai_goes_run() {
    let g = branchy("ai");
    assert_eq!(s(&g, "n1"), Status::Run);
}

#[test]
fn pick_prunes_exclusive_paths_keeps_merge() {
    let mut g = branchy("user");
    pick(&mut g, "n1", &["n2"]);
    assert_eq!(s(&g, "n1"), Status::Done);
    assert_eq!(s(&g, "n3"), Status::Off);
    assert_eq!(g.node("n3").unwrap().off_by, Some(OffBy::Pick));
    assert_eq!(s(&g, "n6"), Status::Off);
    assert_ne!(s(&g, "n4"), Status::Off);
    assert_ne!(s(&g, "n5"), Status::Off);
    assert!(ready(&g).contains("n2"));
}

#[test]
fn repick_revives() {
    let mut g = branchy("user");
    pick(&mut g, "n1", &["n2"]);
    pick(&mut g, "n1", &["n3"]);
    assert_eq!(s(&g, "n2"), Status::Off);
    assert_eq!(s(&g, "n3"), Status::Todo);
    assert_eq!(s(&g, "n6"), Status::Todo);
}

#[test]
fn manual_off_untouched_by_repick() {
    let mut g = branchy("user");
    set(&mut g, "n6", "off");
    pick(&mut g, "n1", &["n2"]);
    pick(&mut g, "n1", &["n3"]);
    assert_eq!(s(&g, "n6"), Status::Off);
    assert_eq!(g.node("n6").unwrap().off_by, Some(OffBy::Manual));
}

#[test]
fn start_edge_sets_run() {
    let mut g = plan();
    put(&mut g, json!({"nodes":[{"ref":"m","title":"Monitor"}],"edges":[{"from":"n1","to":"m","k":"start"}]}));
    assert_eq!(s(&g, "n6"), Status::Todo);
    set(&mut g, "n1", "done");
    assert_eq!(s(&g, "n6"), Status::Run);
    assert!(g.node("n6").unwrap().t0.is_some());
}

#[test]
fn stop_edge_pauses_and_not_ready() {
    let mut g = plan();
    put(&mut g, json!({"edges":[{"from":"n1","to":"n3","k":"stop"}]}));
    set(&mut g, "n3", "run");
    set(&mut g, "n1", "done");
    let n3 = g.node("n3").unwrap();
    assert_eq!(n3.s, Status::Todo);
    assert!(n3.paused);
    assert!(!ready(&g).contains("n3"));
}

#[test]
fn stop_no_effect_on_done() {
    let mut g = plan();
    put(&mut g, json!({"edges":[{"from":"n2","to":"n3","k":"stop"}]}));
    set(&mut g, "n3", "done");
    set(&mut g, "n2", "done");
    assert_eq!(s(&g, "n3"), Status::Done);
    assert!(!g.node("n3").unwrap().paused);
}

#[test]
fn start_fires_only_on_transition() {
    let mut g = plan();
    put(&mut g, json!({"nodes":[{"ref":"m","title":"M"}],"edges":[{"from":"n1","to":"m","k":"start"}]}));
    set(&mut g, "n1", "done");
    set(&mut g, "n6", "done");
    set(&mut g, "n2", "run"); // unrelated write: n1 still done, must not re-fire
    assert_eq!(s(&g, "n6"), Status::Done);
}

#[test]
fn sys_events_logged() {
    let mut g = plan();
    let prev = g.clone();
    ops::set(&mut g, serde_json::from_value(json!({"id":"n2","s":"off"})).unwrap(), Actor::Ai, &mut vec![]).unwrap();
    ops::set(&mut g, serde_json::from_value(json!({"id":"n3","s":"off"})).unwrap(), Actor::Ai, &mut vec![]).unwrap();
    let mut ev = vec![];
    settle(&prev, &mut g, &mut ev);
    assert!(ev.iter().any(|e| e.by == Actor::Sys && e.id.as_deref() == Some("n4")));
}

fn start(g: &mut Graph, ids: &[&str]) -> noth_core::Result<()> {
    let prev = g.clone();
    ops::start(g, ids.iter().map(|s| s.to_string()).collect(), Actor::Ai, &mut vec![])?;
    settle(&prev, g, &mut vec![]);
    Ok(())
}
fn stop(g: &mut Graph, ids: &[&str]) {
    let prev = g.clone();
    ops::stop(g, ids.iter().map(|s| s.to_string()).collect(), Actor::Ai, &mut vec![]).unwrap();
    settle(&prev, g, &mut vec![]);
}

#[test]
fn start_and_stop_commands() {
    let mut g = plan();
    set(&mut g, "n1", "done");
    start(&mut g, &["n2", "n3"]).unwrap();
    assert_eq!(s(&g, "n2"), Status::Run);
    assert!(g.node("n2").unwrap().t0.is_some());
    stop(&mut g, &["n2"]);
    assert_eq!(s(&g, "n2"), Status::Todo);
    assert!(g.node("n2").unwrap().paused);
    assert!(!ready(&g).contains("n2"));
    start(&mut g, &["n2"]).unwrap();
    assert_eq!(s(&g, "n2"), Status::Run);
    assert!(!g.node("n2").unwrap().paused);
}

#[test]
fn start_rejects_off_and_gates() {
    let mut g = plan();
    set(&mut g, "n3", "off");
    assert!(start(&mut g, &["n3"]).is_err());
    assert!(start(&mut g, &["n4"]).is_err());
    assert!(start(&mut g, &["n99"]).is_err());
}

#[test]
fn stop_leaves_done_alone() {
    let mut g = plan();
    set(&mut g, "n1", "done");
    stop(&mut g, &["n1"]);
    assert_eq!(s(&g, "n1"), Status::Done);
    assert!(!g.node("n1").unwrap().paused);
}

#[test]
fn repick_makes_revived_branch_ask_again() {
    // b1 -> A, B ; B -> b2 (branch) -> X, Y
    let mut g = Graph::default();
    put(&mut g, json!({"nodes":[{"ref":"b1","k":"branch","title":"1?"},{"ref":"a","title":"A","after":["b1"]},
        {"ref":"b","title":"B","after":["b1"]},{"ref":"b2","k":"branch","title":"2?","after":["b"]},
        {"ref":"x","title":"X","after":["b2"]},{"ref":"y","title":"Y","after":["b2"]}]}));
    pick(&mut g, "n1", &["n3"]);
    set(&mut g, "n3", "done");
    pick(&mut g, "n4", &["n5"]);
    assert_eq!(s(&g, "n4"), Status::Done);
    pick(&mut g, "n1", &["n2"]); // B path pruned
    assert_eq!(s(&g, "n4"), Status::Off);
    pick(&mut g, "n1", &["n3"]); // B path revived
    assert!(g.node("n4").unwrap().picked.is_empty(), "old choice forgotten");
    assert_eq!(s(&g, "n4"), Status::Todo); // its input B was revived as todo
    set(&mut g, "n3", "done");
    assert_eq!(s(&g, "n4"), Status::Ask, "revived branch must need a decision again");
    assert_eq!(s(&g, "n5"), Status::Todo);
    assert_eq!(s(&g, "n6"), Status::Todo);
}
