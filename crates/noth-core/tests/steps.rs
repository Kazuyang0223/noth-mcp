use noth_core::edit::{put, PutReq};
use noth_core::model::Workflow;
use noth_core::steps::steps;
use serde_json::json;

fn wf(v: serde_json::Value) -> Workflow {
    let mut w = Workflow::empty("s");
    let r: PutReq = serde_json::from_value(v).unwrap();
    put(&mut w, r).unwrap();
    w
}

#[test]
fn steps_orders_from_run_and_marks_cycles() {
    let w = wf(json!({
        "nodes":[{"ref":"s","kind":"run","title":"Start"},
                 {"ref":"a","title":"Build","do":"cargo build","after":["s"]},
                 {"ref":"b","title":"Test","after":["a"]}],
        "edges":[{"from":["b","o1"],"to":["a","i1"]}]}));
    let s = steps(&w);
    let start = s.find("Start").unwrap();
    let build = s.find("Build").unwrap();
    let test = s.find("Test").unwrap();
    assert!(start < build && build < test, "{s}");
    assert!(s.contains("cargo build"), "{s}");
    assert!(s.contains("back to n2"), "{s}");
}

#[test]
fn steps_match_mode_lists_conditions() {
    let w = wf(json!({
        "nodes":[{"ref":"s","kind":"run"},
                 {"ref":"a","title":"Check","mode":"match","after":["s"],
                  "out":[{"id":"o1","type":"sig","when":["ok"]},{"id":"o2","type":"sig","when":["fail"]}]},
                 {"ref":"b","title":"Ship","after":["a"]}],
        "edges":[{"from":["a","o2"],"to":["s2","i1"]}]}).as_object().map(|o| {
            let mut o = o.clone();
            o["nodes"].as_array_mut().unwrap().push(json!({"ref":"s2","title":"Fix"}));
            serde_json::Value::Object(o)
        }).unwrap());
    let s = steps(&w);
    assert!(s.contains("if ok"), "{s}");
    assert!(s.contains("if fail"), "{s}");
}

#[test]
fn steps_lists_unreached() {
    let w = wf(json!({"nodes":[{"ref":"s","kind":"run"},{"ref":"x","title":"Orphan"}]}));
    let s = steps(&w);
    let u = s.find("Unreached").unwrap();
    assert!(s[u..].contains("Orphan"), "{s}");
}
