use noth_core::check::check;
use noth_core::edit::{put, PutReq};
use noth_core::live::{read_live, send_request, take_requests, wait_reply, write_live, write_reply, Live};
use noth_core::model::Workflow;
use serde_json::json;
use std::time::Duration;

fn wf(v: serde_json::Value) -> Workflow {
    let mut w = Workflow::empty("c");
    let r: PutReq = serde_json::from_value(v).unwrap();
    put(&mut w, r).unwrap();
    w
}

#[test]
fn live_roundtrip_and_freshness() {
    let d = tempfile::tempdir().unwrap();
    assert!(read_live(d.path()).is_none());
    let l = Live::now("C:/x.json".into(), false, true, vec!["n1".into()], Workflow::empty("x"));
    write_live(d.path(), &l).unwrap();
    let got = read_live(d.path()).unwrap();
    assert!(got.dirty && got.fresh());
    assert_eq!(got.selected, ["n1"]);
    let mut old = got.clone();
    old.t -= 60_000;
    assert!(!old.fresh());
}

#[test]
fn requests_and_replies_roundtrip() {
    let d = tempfile::tempdir().unwrap();
    let home = d.path().to_path_buf();
    let id = send_request(&home, "put", json!({"nodes":[{"title":"x"}]})).unwrap();
    let h = home.clone();
    let t = std::thread::spawn(move || {
        for _ in 0..100 {
            let reqs = take_requests(&h);
            if let Some(r) = reqs.first() {
                assert_eq!(r.op, "put");
                write_reply(&h, &r.id, Ok(json!({"ids":{"n1":"n1"}}))).unwrap();
                return;
            }
            std::thread::sleep(Duration::from_millis(20));
        }
        panic!("no request seen");
    });
    let reply = wait_reply(&home, &id, Duration::from_secs(3)).unwrap();
    assert_eq!(reply["ids"]["n1"], "n1");
    t.join().unwrap();
    assert!(take_requests(&home).is_empty(), "requests are consumed");
}

#[test]
fn wait_reply_times_out() {
    let d = tempfile::tempdir().unwrap();
    let id = send_request(d.path(), "del", json!({"ids":["n1"]})).unwrap();
    assert!(wait_reply(d.path(), &id, Duration::from_millis(200)).is_err());
}

#[test]
fn check_finds_common_mistakes() {
    let w = wf(json!({"nodes":[
        {"ref":"a","title":"Lonely task"},
        {"ref":"d","kind":"decision","title":"Route","cases":["A","B"],"rules":[{"when":["A"],"out":"o1"}]},
        {"ref":"m","title":"Pick","mode":"match"}]}));
    let issues = check(&w);
    let text = issues.iter().map(|i| i.msg.clone()).collect::<Vec<_>>().join("
");
    assert!(text.contains("no run node"), "{text}");
    assert!(text.contains("no instructions"), "{text}");
    assert!(text.contains("\"B\" is not wired"), "{text}");
    assert!(text.contains("no conditions"), "{text}");
}

#[test]
fn check_is_quiet_for_a_good_flow() {
    let w = wf(json!({"nodes":[{"ref":"s","kind":"run"},{"ref":"a","title":"Build","do":"cargo build","after":["s"]}]}));
    assert!(check(&w).iter().all(|i| i.level != "error"), "{:?}", check(&w));
}
