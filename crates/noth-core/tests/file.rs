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
