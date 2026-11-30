use noth_core::history::{diff, replay, Bundle};
use noth_core::model::*;
use noth_core::ops::{self, PutReq, SetReq};
use noth_core::store::Store;
use serde_json::json;

fn store() -> (tempfile::TempDir, Store) {
    let d = tempfile::tempdir().unwrap();
    let s = Store::open(d.path().to_path_buf()).unwrap();
    (d, s)
}
fn put(s: &Store, p: &str, v: serde_json::Value) {
    s.mutate(p, Actor::Ai, |g, ev| ops::put(g, serde_json::from_value::<PutReq>(v).unwrap(), Actor::Ai, ev)).unwrap();
}
fn set(s: &Store, p: &str, v: serde_json::Value) {
    s.mutate(p, Actor::Ai, |g, ev| ops::set(g, serde_json::from_value::<SetReq>(v).unwrap(), Actor::Ai, ev)).unwrap();
}
fn strip(mut g: Graph) -> Graph {
    for n in &mut g.nodes { n.t0 = None; n.t1 = None; }
    g
}
fn scenario(s: &Store) -> String {
    let p = s.create("計画").unwrap().id;
    put(s, &p, json!({"nodes":[{"ref":"p","title":"計画"},{"ref":"b","k":"branch","title":"验证?","after":["p"]},
        {"ref":"x","title":"X","after":["b"],"files":["C:\\テスト フォルダ\\a b.png"]},{"ref":"y","title":"Y","after":["b"]},
        {"ref":"o","k":"or","after":["x","y"]}]}));
    set(s, &p, json!({"id":"n1","s":"done"}));
    s.commit(&p, "plan", Actor::Ai).unwrap();
    s.mutate(&p, Actor::User, |g, ev| ops::pick(g, "n2", vec!["n3".into()], Actor::User, ev)).unwrap();
    put(s, &p, json!({"nodes":[{"ref":"z","title":"Extra","after":["n5"]}]}));
    set(s, &p, json!({"id":"n3","s":"run","pos":[10.0,20.0]}));
    p
}

#[test]
fn replay_matches_live_graph() {
    let (_d, s) = store();
    let p = scenario(&s);
    let ev = s.events_since(&p, 0).unwrap();
    let live = s.load(&p).unwrap();
    let r = replay(&ev, live.seq).unwrap();
    assert_eq!(strip(r), strip(live));
}

#[test]
fn replay_to_commit_seq() {
    let (_d, s) = store();
    let p = scenario(&s);
    let c = &s.commits(&p).unwrap()[0];
    assert_eq!(c.c, 1);
    assert_eq!(c.m, "plan");
    let g = replay(&s.events_since(&p, 0).unwrap(), c.seq).unwrap();
    assert_eq!(g.nodes.len(), 5);
    assert_eq!(g.node("n2").unwrap().s, Status::Ask);
    assert!(g.node("n2").unwrap().picked.is_empty());
}

#[test]
fn commit_clears_drift_and_extra_is_added() {
    let (_d, s) = store();
    let p = scenario(&s);
    let g = s.load(&p).unwrap();
    assert_eq!(g.node("n6").unwrap().drift, vec![Drift::Add]);
}

#[test]
fn diff_added_changed() {
    let (_d, s) = store();
    let p = scenario(&s);
    let ev = s.events_since(&p, 0).unwrap();
    let old = replay(&ev, s.commits(&p).unwrap()[0].seq).unwrap();
    let new = s.load(&p).unwrap();
    let d = diff(&old, &new);
    assert_eq!(d.added, vec!["n6".to_string()]);
    assert!(d.changed.contains(&"n3".to_string()));
    assert!(d.changed.contains(&"n4".to_string()));
    assert!(!d.changed.contains(&"n1".to_string()));
}

#[test]
fn export_import_roundtrip_unicode() {
    let (_d, s) = store();
    let p = scenario(&s);
    let json = s.export(&p).unwrap();
    let m = s.import(&json).unwrap();
    assert_ne!(m.id, p);
    assert_eq!(m.name, "計画 (imported)");
    let a = s.load(&p).unwrap();
    let b = s.load(&m.id).unwrap();
    assert_eq!(a, b);
    assert_eq!(b.node("n1").unwrap().title, "計画");
    assert_eq!(b.node("n2").unwrap().title, "验证?");
    assert_eq!(b.node("n3").unwrap().files, vec!["C:\\テスト フォルダ\\a b.png".to_string()]);
    assert_eq!(s.commits(&m.id).unwrap().len(), 1);
    assert_eq!(s.events_since(&m.id, 0).unwrap().len(), s.events_since(&p, 0).unwrap().len());
}

#[test]
fn import_rejects_bad_json() {
    let (_d, s) = store();
    assert!(s.import("not json").is_err());
    assert!(s.import(r#"{"v":1}"#).is_err());
    assert!(s.list().unwrap().is_empty());
}

#[test]
fn import_rejects_v2_and_tampered() {
    let (_d, s) = store();
    let p = scenario(&s);
    let mut b: Bundle = serde_json::from_str(&s.export(&p).unwrap()).unwrap();
    b.v = 2;
    assert!(s.import(&serde_json::to_string(&b).unwrap()).is_err());
    b.v = 1;
    b.graph.nodes[0].title = "tampered".into();
    assert!(s.import(&serde_json::to_string(&b).unwrap()).is_err());
}

#[test]
fn corrupt_graph_rebuilt_from_log() {
    let (_d, s) = store();
    let p = scenario(&s);
    let live = s.load(&p).unwrap();
    std::fs::write(s.dir(&p).join("graph.json"), "{\"nodes\":[{\"id\":").unwrap();
    let g = s.load(&p).unwrap();
    assert_eq!(strip(g), strip(live));
}
