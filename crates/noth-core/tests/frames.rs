use noth_core::edit::{del, put, PutReq};
use noth_core::model::Workflow;
use noth_core::steps::steps;
use noth_core::validate::parse;
use serde_json::json;

fn req(v: serde_json::Value) -> PutReq {
    serde_json::from_value(v).unwrap()
}

fn two() -> Workflow {
    let mut w = Workflow::empty("f");
    put(&mut w, req(json!({"nodes":[
        {"ref":"s","kind":"run","pos":[0,0]},
        {"ref":"a","title":"Build UI","after":["s"],"pos":[300,0]},
        {"ref":"b","title":"Build API","after":["s"],"pos":[300,200]}]}))).unwrap();
    w
}

#[test]
fn frame_roundtrips_and_lists_members() {
    let s = r#"{"noth":2,"name":"x","nodes":[{"id":"n1","kind":"task","pos":[10,10]}],"edges":[],
      "frames":[{"id":"f1","name":"Frontend","note":"React","nodes":["n1"],"pos":[0,0],"size":[400,300]}]}"#;
    let w = parse(s).unwrap();
    assert_eq!(w.frames[0].name, "Frontend");
    let out = serde_json::to_string(&w).unwrap();
    assert!(out.contains("\"frames\"") && out.contains("\"Frontend\""));
}

#[test]
fn frame_with_unknown_node_is_invalid() {
    let s = r#"{"noth":2,"name":"x","nodes":[],"edges":[],"frames":[{"id":"f1","name":"A","nodes":["n9"],"pos":[0,0],"size":[10,10]}]}"#;
    assert!(parse(s).is_err());
}

#[test]
fn put_frame_fits_around_its_nodes() {
    let mut w = two();
    let ids = put(&mut w, req(json!({"frames":[{"ref":"fe","name":"Frontend","note":"React","nodes":["n2"]}]}))).unwrap();
    assert_eq!(ids["fe"], "f1");
    let f = &w.frames[0];
    assert_eq!(f.nodes, ["n2"]);
    let n2 = w.node("n2").unwrap().pos;
    assert!(f.pos[0] < n2[0] && f.pos[1] < n2[1]);
    assert!(f.pos[0] + f.size[0] > n2[0] + 200.0 && f.pos[1] + f.size[1] > n2[1] + 60.0);
}

#[test]
fn put_frame_update_keeps_other_fields() {
    let mut w = two();
    put(&mut w, req(json!({"frames":[{"name":"Frontend","nodes":["n2"]}]}))).unwrap();
    put(&mut w, req(json!({"frames":[{"id":"f1","note":"Vue"}]}))).unwrap();
    assert_eq!(w.frames[0].name, "Frontend");
    assert_eq!(w.frames[0].note, "Vue");
}

#[test]
fn deleting_a_node_removes_it_from_frames_and_frames_can_be_deleted() {
    let mut w = two();
    put(&mut w, req(json!({"frames":[{"name":"Back","nodes":["n3","n2"]}]}))).unwrap();
    del(&mut w, &["n2".into()]).unwrap();
    assert_eq!(w.frames[0].nodes, ["n3"]);
    let removed = del(&mut w, &["f1".into()]).unwrap();
    assert_eq!(removed, ["f1"]);
    assert!(w.frames.is_empty());
    assert!(w.node("n3").is_some(), "deleting a frame keeps its nodes");
}

#[test]
fn steps_show_frame_names() {
    let mut w = two();
    put(&mut w, req(json!({"frames":[{"name":"Frontend","note":"React","nodes":["n2"]}]}))).unwrap();
    let s = steps(&w);
    let line = s.lines().find(|l| l.contains("Build UI")).unwrap();
    assert!(line.contains("Frontend"), "{s}");
    assert!(s.contains("React"), "{s}");
}

#[test]
fn decision_cases_roundtrip() {
    let s = r#"{"noth":2,"name":"x","nodes":[{"id":"d","kind":"decision","cases":["A","B"],
      "in":[{"id":"i1","type":"sig"}],"out":[{"id":"else","type":"sig"},{"id":"o1","type":"sig","value":"1"}],
      "rules":[{"when":["A"],"out":"o1"}]}],"edges":[]}"#;
    let w = parse(s).unwrap();
    assert_eq!(w.nodes[0].cases.len(), 2);
}
