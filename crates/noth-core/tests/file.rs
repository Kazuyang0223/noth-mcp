use noth_core::edit::{put, PutReq};
use noth_core::file::{load, mutate, new_untitled, save, set_current, state};
use noth_core::model::Workflow;
use serde_json::json;

#[test]
fn save_writes_how_and_load_roundtrips() {
    let d = tempfile::tempdir().unwrap();
    let p = d.path().join("flow.json");
    let mut w = Workflow::empty("flow");
    let text = save(&p, &mut w).unwrap();
    assert!(text.contains("howToFollow"));
    assert!(!w.how.is_empty());
    assert_eq!(load(&p).unwrap(), w);
}

#[test]
fn load_rejects_non_json() {
    let d = tempfile::tempdir().unwrap();
    let p = d.path().join("x.json");
    std::fs::write(&p, "not json").unwrap();
    assert!(load(&p).is_err());
}

#[test]
fn recent_keeps_five_most_recent_unique() {
    let d = tempfile::tempdir().unwrap();
    for i in 0..7 {
        set_current(d.path(), &d.path().join(format!("{i}.json"))).unwrap();
    }
    let s = set_current(d.path(), &d.path().join("3.json")).unwrap();
    let names: Vec<_> = s.recent.iter().map(|p| p.file_name().unwrap().to_string_lossy().into_owned()).collect();
    assert_eq!(names, ["3.json", "6.json", "5.json", "4.json", "2.json"]);
    assert_eq!(state(d.path()).current.unwrap(), d.path().join("3.json"));
}

#[test]
fn untitled_is_created_under_home() {
    let d = tempfile::tempdir().unwrap();
    let p = new_untitled(d.path()).unwrap();
    assert!(p.starts_with(d.path().join("untitled")));
    assert_eq!(load(&p).unwrap().name, "Untitled");
}

#[test]
fn mutate_is_atomic_under_concurrency() {
    let d = tempfile::tempdir().unwrap();
    let p = d.path().join("c.json");
    save(&p, &mut Workflow::empty("c")).unwrap();
    let hs: Vec<_> = (0..4)
        .map(|_| {
            let p = p.clone();
            std::thread::spawn(move || {
                for _ in 0..25 {
                    let r: PutReq = serde_json::from_value(json!({"nodes":[{"title":"x"}]})).unwrap();
                    mutate(&p, |w| put(w, r)).unwrap();
                }
            })
        })
        .collect();
    for h in hs {
        h.join().unwrap();
    }
    assert_eq!(load(&p).unwrap().nodes.len(), 100);
}

#[test]
fn save_checked_refuses_when_disk_changed() {
    use noth_core::file::{save_checked, Saved};
    let d = tempfile::tempdir().unwrap();
    let p = d.path().join("s.json");
    let mut w = Workflow::empty("s");
    let first = save(&p, &mut w).unwrap();
    // someone else (the AI) writes
    let r: PutReq = serde_json::from_value(json!({"nodes":[{"title":"ai"}]})).unwrap();
    mutate(&p, |w| put(w, r)).unwrap();
    let mut mine = Workflow::empty("s");
    match save_checked(&p, &mut mine, &first).unwrap() {
        Saved::Conflict(disk) => assert!(disk.contains("\"ai\"")),
        Saved::Ok(_) => panic!("overwrote the AI change"),
    }
    assert_eq!(load(&p).unwrap().nodes.len(), 1);
    let now = std::fs::read_to_string(&p).unwrap();
    assert!(matches!(save_checked(&p, &mut mine, &now).unwrap(), Saved::Ok(_)));
}

#[test]
fn load_adds_missing_decision_enable_done() {
    let d = tempfile::tempdir().unwrap();
    let p = d.path().join("old.json");
    std::fs::write(&p, r#"{"noth":2,"name":"old","nodes":[{"id":"n1","kind":"decision","in":[{"id":"i1","type":"sig"}],"out":[{"id":"else","type":"sig"},{"id":"o1","type":"sig"}]}],"edges":[]}"#).unwrap();
    let w = load(&p).unwrap();
    let n = &w.nodes[0];
    assert_eq!(n.ins.iter().map(|x| x.id.as_str()).collect::<Vec<_>>(), ["en", "i1"]);
    assert_eq!(n.outs.iter().map(|x| x.id.as_str()).collect::<Vec<_>>(), ["done", "else", "o1"]);
}
