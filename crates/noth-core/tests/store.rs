use noth_core::history::Event;
use noth_core::model::*;
use noth_core::store::Store;
use std::sync::Arc;

fn store() -> (tempfile::TempDir, Store) {
    let d = tempfile::tempdir().unwrap();
    let s = Store::open(d.path().to_path_buf()).unwrap();
    (d, s)
}

fn add_node(s: &Store, pid: &str, title: &str) -> u64 {
    let t = title.to_string();
    s.mutate(pid, Actor::Ai, move |g, ev| {
        let id = g.alloc_node_id();
        g.nodes.push(Node::new(&id, NodeKind::Task, &t, Actor::Ai));
        ev.push(Event::new(Actor::Ai, "put", Some(&id), serde_json::json!({"title": t})));
        Ok(())
    }).unwrap_or_else(|e| panic!("mutate failed: {e}")).1
}

#[test]
fn create_and_list() {
    let (_d, s) = store();
    let a = s.create("Alpha").unwrap();
    let b = s.create("Alpha").unwrap();
    assert_ne!(a.id, b.id);
    let names: Vec<_> = s.list().unwrap().into_iter().map(|m| m.name).collect();
    assert_eq!(names.iter().filter(|n| *n == "Alpha").count(), 2);
}

#[test]
fn unicode_project_name() {
    let (_d, s) = store();
    let m = s.create("計画 テスト").unwrap();
    assert_eq!(s.list().unwrap()[0].name, "計画 テスト");
    assert!(s.load(&m.id).unwrap().nodes.is_empty());
}

#[test]
fn mutate_appends_log_and_bumps_seq() {
    let (_d, s) = store();
    let p = s.create("p").unwrap().id;
    assert_eq!(add_node(&s, &p, "a"), 1);
    assert_eq!(add_node(&s, &p, "b"), 2);
    let g = s.load(&p).unwrap();
    assert_eq!(g.seq, 2);
    assert_eq!(g.nodes.len(), 2);
    let ev = s.events_since(&p, 0).unwrap();
    assert_eq!(ev.iter().map(|e| e.seq).collect::<Vec<_>>(), vec![1, 2]);
    assert_eq!(s.events_since(&p, 1).unwrap().len(), 1);
}

#[test]
fn stale_lock_taken_over() {
    let (d, s) = store();
    let p = s.create("p").unwrap().id;
    let lock = d.path().join("projects").join(&p).join(".lock");
    std::fs::write(&lock, "x").unwrap();
    let f = std::fs::OpenOptions::new().write(true).open(&lock).unwrap();
    f.set_times(std::fs::FileTimes::new().set_modified(std::time::SystemTime::now() - std::time::Duration::from_secs(30))).unwrap();
    drop(f);
    assert_eq!(add_node(&s, &p, "a"), 1);
}

#[test]
fn concurrent_writers_no_loss() {
    let (_d, s) = store();
    let p = s.create("p").unwrap().id;
    let s = Arc::new(s);
    let hs: Vec<_> = (0..2).map(|t| {
        let s = s.clone();
        let p = p.clone();
        std::thread::spawn(move || for i in 0..200 { add_node(&s, &p, &format!("{t}-{i}")); })
    }).collect();
    for h in hs { h.join().unwrap(); }
    let g = s.load(&p).unwrap();
    assert_eq!(g.nodes.len(), 400);
    assert_eq!(g.seq, 400);
    let seqs: Vec<u64> = s.events_since(&p, 0).unwrap().iter().map(|e| e.seq).collect();
    assert_eq!(seqs, (1..=400).collect::<Vec<_>>());
}

#[test]
fn last_used_roundtrip() {
    let (_d, s) = store();
    assert_eq!(s.last_used(), None);
    s.set_last_used("abc").unwrap();
    assert_eq!(s.last_used().as_deref(), Some("abc"));
}
