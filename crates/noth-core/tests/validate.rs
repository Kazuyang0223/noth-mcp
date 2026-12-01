use noth_core::model::{Edge, Workflow};
use noth_core::validate::{can_connect, parse, validate};
use serde_json::Value;

fn cases() -> Value {
    serde_json::from_str(include_str!("../../../schema/rule-cases.json")).unwrap()
}

#[test]
fn rule_cases() {
    let v = cases();
    let base: Workflow = serde_json::from_value(v["base"].clone()).unwrap();
    for c in v["cases"].as_array().unwrap() {
        let mut w = base.clone();
        let extra: Vec<Edge> = serde_json::from_value(c["edges"].clone()).unwrap();
        w.edges.extend(extra);
        let f = (c["from"][0].as_str().unwrap(), c["from"][1].as_str().unwrap());
        let t = (c["to"][0].as_str().unwrap(), c["to"][1].as_str().unwrap());
        let r = can_connect(&w, f, t);
        let name = c["name"].as_str().unwrap();
        assert_eq!(r.is_ok(), c["ok"].as_bool().unwrap(), "case '{name}': {r:?}");
        if let (Ok(ty), Some(want)) = (&r, c.get("type")) {
            assert_eq!(serde_json::to_value(ty).unwrap(), *want, "case '{name}'");
        }
    }
}

#[test]
fn rejects_wrong_version() {
    assert!(parse(r#"{"noth":1,"name":"x","nodes":[],"edges":[]}"#).is_err());
}

#[test]
fn rejects_unknown_kind() {
    assert!(parse(r#"{"noth":2,"name":"x","nodes":[{"id":"a","kind":"branch"}],"edges":[]}"#).is_err());
}

#[test]
fn rejects_non_json() {
    assert!(parse("title: hello").is_err());
}

#[test]
fn rejects_edge_to_missing_port() {
    let s = r#"{"noth":2,"name":"x","nodes":[{"id":"r","kind":"run","out":[{"id":"o1","type":"sig"}]}],
      "edges":[{"id":"e1","from":["r","o1"],"to":["zz","i1"],"type":"sig"}]}"#;
    assert!(parse(s).is_err());
}

#[test]
fn validate_rejects_mixed_and() {
    let v = cases();
    let mut w: Workflow = serde_json::from_value(v["base"].clone()).unwrap();
    w.edges = serde_json::from_value(serde_json::json!([
        {"id":"e1","from":["r","o1"],"to":["a","i1"],"type":"sig"},
        {"id":"e2","from":["rb","o1"],"to":["a","i2"],"type":"bool"}]))
    .unwrap();
    assert!(validate(&w).is_err());
}

#[test]
fn validate_accepts_base() {
    let w: Workflow = serde_json::from_value(cases()["base"].clone()).unwrap();
    validate(&w).unwrap();
}
