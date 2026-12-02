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
    assert_eq!(cfg.mode, AiMode::TrueFalse);
    assert_eq!(cfg.question, "Is this safe?");
    assert_eq!(n.out_port("true").unwrap().means.as_deref(), Some("Reversible"));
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
fn ai_truefalse_needs_true_false_ports() {
    let s = AI.replace(r#""id":"no""#, r#""id":"nah""#);
    assert!(parse(&s).is_err());
}

/// 0.3 files said yesno with yes/no outputs; they open as truefalse with true/false, edges included.
#[test]
fn old_yesno_file_opens_as_true_false() {
    let s = AI.replace(r#""edges":[]"#, r#""edges":[{"id":"e1","from":["n7","yes"],"to":["n7","i1"],"type":"sig"}]"#);
    let w = parse(&s).unwrap();
    let n = &w.nodes[0];
    let outs: Vec<(&str, Option<&str>)> = n.outs.iter().map(|p| (p.id.as_str(), p.name.as_deref())).collect();
    assert_eq!(outs, vec![("done", Some("done")), ("true", Some("true")), ("false", Some("false"))]);
    assert_eq!(w.edges[0].from, ("n7".to_string(), "true".to_string()));
    let text = serde_json::to_string(&w).unwrap();
    assert!(text.contains(r#""mode":"truefalse""#), "{text}");
}

#[test]
fn ai_threshold_in_range() {
    assert!(parse(&AI.replace("0.8", "1.5")).is_err());
}

#[test]
fn new_ai_node_defaults() {
    let n = Node::new(Kind::Ai, "a".into());
    let c = n.ai.clone().unwrap();
    assert_eq!(c.mode, AiMode::TrueFalse);
    assert_eq!(c.threshold, Some(0.8));
    assert!(n.out_port("true").is_some() && n.out_port("false").is_some() && n.out_port("done").is_some());
}

mod edits {
    use noth_core::check::check;
    use noth_core::edit::{put, PutReq};
    use noth_core::model::{AiMode, Workflow};
    use noth_core::steps::steps;
    use serde_json::json;

    fn wf(v: serde_json::Value) -> Workflow {
        let mut w = Workflow::empty("s");
        put(&mut w, serde_json::from_value::<PutReq>(v).unwrap()).unwrap();
        w
    }

    fn router() -> Workflow {
        wf(json!({"nodes":[
            {"ref":"s","kind":"run","title":"Start"},
            {"ref":"a","kind":"ai","title":"Route","after":["s"],"ai":{"mode":"choice","question":"Which team?"},
             "out":[{"id":"o1","type":"sig","name":"billing","means":"Payments"},{"id":"o2","type":"sig","name":"sales"}]},
            {"ref":"b","title":"Billing team","do":"x"}],
            "edges":[{"from":["a","o1"],"to":["b","i1"]}]}))
    }

    #[test]
    fn put_ai_node_keeps_done() {
        let w = router();
        let n = w.nodes.iter().find(|n| n.title == "Route").unwrap();
        assert_eq!(n.ai.as_ref().unwrap().mode, AiMode::Choice);
        assert_eq!(n.out_port("o1").unwrap().means.as_deref(), Some("Payments"));
        assert!(n.out_port("done").is_some(), "done kept: {:?}", n.outs);
    }

    #[test]
    fn steps_reads_ai() {
        let s = steps(&router());
        assert!(s.contains("Which team?"), "{s}");
        assert!(s.contains("billing (when Payments)"), "{s}");
        assert!(s.contains("Billing team") || s.contains("n3"), "{s}");
    }

    #[test]
    fn check_ai_empty_question_and_dead_output() {
        let mut w = router();
        w.nodes[1].ai.as_mut().unwrap().question.clear();
        let issues = check(&w);
        assert!(issues.iter().any(|i| i.msg.contains("no question")), "{issues:?}");
        assert!(issues.iter().any(|i| i.msg.contains("sales") && i.msg.contains("leads nowhere")), "{issues:?}");
    }
}

mod output_node {
    use noth_core::edit::{put, PutReq};
    use noth_core::model::Workflow;
    use noth_core::steps::steps;
    use noth_core::validate::parse;
    use serde_json::json;

    #[test]
    fn output_node_parses_and_reads_as_show() {
        let mut w = Workflow::empty("o");
        let r: PutReq = serde_json::from_value(json!({"nodes":[
            {"ref":"s","kind":"run","title":"Start"},
            {"ref":"o","kind":"output","title":"Result","after":["s"]}]})).unwrap();
        put(&mut w, r).unwrap();
        let back = parse(&serde_json::to_string(&w).unwrap()).unwrap();
        assert_eq!(back.nodes.len(), 2);
        let s = steps(&w);
        assert!(s.contains("show the received value to the user"), "{s}");
    }
}

mod llm_node {
    use noth_core::check::check;
    use noth_core::edit::{put, PutReq};
    use noth_core::model::{Kind, Workflow};
    use noth_core::steps::steps;
    use noth_core::validate::parse;
    use serde_json::json;

    fn wf(v: serde_json::Value) -> Workflow {
        let mut w = Workflow::empty("l");
        put(&mut w, serde_json::from_value::<PutReq>(v).unwrap()).unwrap();
        w
    }

    #[test]
    fn llm_roundtrips_and_reads_as_task() {
        let w = wf(json!({"nodes":[
            {"ref":"s","kind":"run","title":"Start","files":["C:/docs/brief.pdf"]},
            {"ref":"l","kind":"llm","title":"Summarise","do":"Summarise the text in 3 bullets","llm":{"model":"qwen3.5-9b","think":false},"after":["s"]}]}));
        let back = parse(&serde_json::to_string(&w).unwrap()).unwrap();
        assert_eq!(back, w);
        let l = w.nodes.iter().find(|n| n.kind == Kind::Llm).unwrap();
        assert_eq!(l.llm.as_ref().unwrap().model, "qwen3.5-9b");
        assert!(l.out_port("done").is_some() && l.out_port("o1").is_some());
        assert_eq!(w.nodes[0].files, vec!["C:/docs/brief.pdf".to_string()]);
        let s = steps(&w);
        assert!(s.contains("Summarise the text in 3 bullets"), "{s}");
        assert!(s.contains("brief.pdf"), "{s}");
    }

    #[test]
    fn check_llm_without_instruction_or_model() {
        let w = wf(json!({"nodes":[{"ref":"s","kind":"run"},{"ref":"l","kind":"llm","after":["s"]}]}));
        let issues = check(&w);
        assert!(issues.iter().any(|i| i.msg.contains("no instructions")), "{issues:?}");
        assert!(issues.iter().any(|i| i.msg.contains("no model")), "{issues:?}");
    }

    #[test]
    fn files_only_on_run_nodes() {
        let s = r#"{"noth":2,"name":"x","nodes":[{"id":"a","kind":"task","files":["a.txt"]}],"edges":[]}"#;
        assert!(parse(s).is_err());
    }
}
