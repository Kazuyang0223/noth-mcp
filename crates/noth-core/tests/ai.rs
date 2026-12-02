use noth_core::model::{AiMode, Kind, Node};
use noth_core::validate::parse;

const AI: &str = r#"{"noth":2,"name":"x","nodes":[{"id":"n7","kind":"ai","title":"Safe?",
 "ai":{"mode":"yesno","question":"Is this safe?","threshold":0.8},
 "in":[{"id":"en","type":"bool","name":"enable"},{"id":"i1","type":"sig"}],
 "out":[{"id":"done","type":"bool","name":"done"},
        {"id":"yes","type":"sig","name":"yes","means":"Reversible"},
        {"id":"no","type":"sig","name":"no","means":"Destructive"}]}],"edges":[]}"#;

fn choice(n: usize) -> String {
    let outs: Vec<String> = (1..=n).map(|i| format!(r#"{{"id":"o{i}","type":"sig","name":"opt{i}"}}"#)).collect();
    format!(
        r#"{{"noth":2,"name":"x","nodes":[{{"id":"a","kind":"ai","ai":{{"mode":"choice","question":"Which?"}},
        "in":[{{"id":"en","type":"bool"}},{{"id":"i1","type":"sig"}}],
        "out":[{{"id":"done","type":"bool"}},{}]}}],"edges":[]}}"#,
        outs.join(",")
    )
}

#[test]
fn ai_node_roundtrips() {
    let w = parse(AI).unwrap();
    let n = &w.nodes[0];
    assert_eq!(n.kind, Kind::Ai);
    let cfg = n.ai.as_ref().unwrap();
    assert_eq!(cfg.mode, AiMode::YesNo);
    assert_eq!(cfg.question, "Is this safe?");
    assert_eq!(n.out_port("yes").unwrap().means.as_deref(), Some("Reversible"));
    let back = parse(&serde_json::to_string(&w).unwrap()).unwrap();
    assert_eq!(back, w);
}

#[test]
fn ai_requires_cfg() {
    let s = AI.replace(r#""ai":{"mode":"yesno","question":"Is this safe?","threshold":0.8},"#, "");
    assert!(parse(&s).is_err());
}

#[test]
fn ai_choice_needs_2_to_10() {
    assert!(parse(&choice(1)).is_err());
    assert!(parse(&choice(11)).is_err());
    assert!(parse(&choice(3)).is_ok());
}

#[test]
fn ai_yesno_needs_yes_no_ports() {
    let s = AI.replace(r#""id":"no""#, r#""id":"nah""#);
    assert!(parse(&s).is_err());
}

#[test]
fn ai_threshold_in_range() {
    assert!(parse(&AI.replace("0.8", "1.5")).is_err());
}

#[test]
fn new_ai_node_defaults() {
    let n = Node::new(Kind::Ai, "a".into());
    let c = n.ai.clone().unwrap();
    assert_eq!(c.mode, AiMode::YesNo);
    assert_eq!(c.threshold, Some(0.8));
    assert!(n.out_port("yes").is_some() && n.out_port("no").is_some() && n.out_port("done").is_some());
}
