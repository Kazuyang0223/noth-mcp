use noth_core::check::check;
use noth_core::edit::{put, PutReq};
use noth_core::model::{Kind, Workflow};
use noth_core::steps::steps;
use noth_core::validate::parse;
use serde_json::json;

fn wf(v: serde_json::Value) -> Workflow {
    let mut w = Workflow::empty("i");
    put(&mut w, serde_json::from_value::<PutReq>(v).unwrap()).unwrap();
    w
}

fn one() -> Workflow {
    wf(json!({"nodes":[
        {"ref":"s","kind":"run","title":"Start"},
        {"ref":"g","kind":"image","title":"Poster","do":"A poster of the received text","after":["s"],
         "image":{"model":"flux2-klein-4b","ratio":"16:9","quality":"4k","count":2,"format":"webp","jpeg_quality":80,"seed":7,"use_ref":true,"strength":0.6}}]}))
}

#[test]
fn image_roundtrips() {
    let w = one();
    let back = parse(&serde_json::to_string(&w).unwrap()).unwrap();
    assert_eq!(back, w);
    let g = w.nodes.iter().find(|n| n.kind == Kind::Image).unwrap();
    let c = g.image.as_ref().unwrap();
    assert_eq!((c.ratio.as_str(), c.quality.as_str(), c.count, c.format.as_str()), ("16:9", "4k", 2, "webp"));
    assert!(g.out_port("o1").is_some() && g.out_port("done").is_some() && g.in_port("en").is_some());
}

#[test]
fn image_defaults() {
    let w = wf(json!({"nodes":[{"ref":"g","kind":"image"}]}));
    let c = w.nodes[0].image.clone().unwrap();
    assert_eq!((c.ratio.as_str(), c.quality.as_str(), c.count, c.format.as_str()), ("1:1", "1080p", 1, "png"));
}

#[test]
fn image_rules() {
    let base = serde_json::to_string(&one()).unwrap();
    for (a, b) in [
        (r#""count":2"#, r#""count":0"#),
        (r#""count":2"#, r#""count":5"#),
        (r#""ratio":"16:9""#, r#""ratio":"5:1""#),
        (r#""quality":"4k""#, r#""quality":"8k""#),
        (r#""format":"webp""#, r#""format":"gif""#),
        (r#""strength":0.6"#, r#""strength":1.5"#),
        (r#""jpeg_quality":80"#, r#""jpeg_quality":0"#),
    ] {
        assert!(base.contains(a), "{a}");
        assert!(parse(&base.replace(a, b)).is_err(), "{b} should be refused");
    }
    let on_task = r#"{"noth":2,"name":"x","nodes":[{"id":"a","kind":"task","image":{"model":"m"}}],"edges":[]}"#;
    assert!(parse(on_task).is_err());
}

#[test]
fn steps_reads_image() {
    let s = steps(&one());
    assert!(s.contains("A poster of the received text"), "{s}");
    assert!(s.contains("image"), "{s}");
}

#[test]
fn check_image_without_instruction_or_model() {
    let w = wf(json!({"nodes":[{"ref":"s","kind":"run"},{"ref":"g","kind":"image","after":["s"]}]}));
    let issues = check(&w);
    assert!(issues.iter().any(|i| i.msg.contains("no instructions")), "{issues:?}");
    assert!(issues.iter().any(|i| i.msg.contains("no model")), "{issues:?}");
}
