//! Review fixes: replay determinism for batches, crash between log append and graph write,
//! partial log lines, commits derived from the log.
use noth_core::history::replay;
use noth_core::model::*;
use noth_core::ops::{self, PutReq, SetReq};
use noth_core::store::Store;
use serde_json::json;
use std::io::Write;

fn store() -> (tempfile::TempDir, Store) {
    let d = tempfile::tempdir().unwrap();
    let s = Store::open(d.path().to_path_buf()).unwrap();
    (d, s)
}
fn put(s: &Store, p: &str, v: serde_json::Value) {
    s.mutate(p, Actor::Ai, |g, ev| ops::put(g, serde_json::from_value::<PutReq>(v).unwrap(), Actor::Ai, ev)).unwrap();
}
fn strip(mut g: Graph) -> Graph {
    for n in &mut g.nodes { n.t0 = None; n.t1 = None; }
    g
}
fn chain(s: &Store) -> String {
    let p = s.create("p").unwrap().id;
    put(s, &p, json!({"nodes":[{"ref":"a","title":"A"},{"ref":"b","title":"B","after":["a"]}]}));
    p
}

#[test]
fn batch_set_replays_identically_and_roundtrips() {
    let (_d, s) = store();
    let p = chain(&s);
    let items: Vec<SetReq> = serde_json::from_value(json!([{"id":"n1","s":"done"},{"id":"n2","s":"run"}])).unwrap();
    s.mutate(&p, Actor::Ai, |g, ev| ops::set_batch(g, items, Actor::Ai, ev)).unwrap();
    let live = s.load(&p).unwrap();
    assert_eq!(live.node("n2").unwrap().drift, vec![Drift::Skip]);
    let r = replay(&s.events_since(&p, 0).unwrap(), live.seq).unwrap();
    assert_eq!(strip(r), strip(live));
    s.import(&s.export(&p).unwrap()).unwrap();
}

#[test]
fn crash_after_log_append_is_recovered() {
    let (_d, s) = store();
    let p = chain(&s);
    let before = std::fs::read_to_string(s.dir(&p).join("graph.json")).unwrap();
    put(&s, &p, json!({"nodes":[{"title":"C"}]}));
    // Simulate a crash after the log append but before graph.json was rewritten.
    std::fs::write(s.dir(&p).join("graph.json"), before).unwrap();
    let g = s.load(&p).unwrap();
    assert_eq!(g.nodes.len(), 3);
    put(&s, &p, json!({"nodes":[{"title":"D"}]}));
    let seqs: Vec<u64> = s.events_since(&p, 0).unwrap().iter().map(|e| e.seq).collect();
    let mut sorted = seqs.clone();
    sorted.dedup();
    assert_eq!(seqs, sorted, "seq reused: {seqs:?}");
    assert_eq!(s.load(&p).unwrap().nodes.len(), 4);
    s.import(&s.export(&p).unwrap()).unwrap();
}

#[test]
fn partial_trailing_log_line_is_tolerated_and_repaired() {
    let (_d, s) = store();
    let p = chain(&s);
    let mut f = std::fs::OpenOptions::new().append(true).open(s.dir(&p).join("log.jsonl")).unwrap();
    f.write_all(br#"{"seq":2,"ts":"2026-"#).unwrap();
    drop(f);
    assert_eq!(s.events_since(&p, 0).unwrap().len(), 1);
    put(&s, &p, json!({"nodes":[{"title":"C"}]}));
    let ev = s.events_since(&p, 0).unwrap();
    assert_eq!(ev.iter().map(|e| e.seq).collect::<Vec<_>>(), vec![1, 2]);
    std::fs::write(s.dir(&p).join("graph.json"), "{\"nodes\":[").unwrap();
    assert_eq!(s.load(&p).unwrap().nodes.len(), 3);
}

#[test]
fn commits_derive_from_log_and_survive_corrupt_commits_file() {
    let (_d, s) = store();
    let p = chain(&s);
    s.commit(&p, "one", Actor::Ai).unwrap();
    std::fs::write(s.dir(&p).join("commits.json"), "[{").unwrap();
    let c2 = s.commit(&p, "two", Actor::User).unwrap();
    let all = s.commits(&p).unwrap();
    assert_eq!(all.iter().map(|c| (c.c, c.m.as_str())).collect::<Vec<_>>(), vec![(1, "one"), (2, "two")]);
    assert_eq!(c2.seq, all[1].seq);
    // add-drift still works after a commit
    put(&s, &p, json!({"nodes":[{"title":"late"}]}));
    assert_eq!(s.load(&p).unwrap().node("n3").unwrap().drift, vec![Drift::Add]);
}
