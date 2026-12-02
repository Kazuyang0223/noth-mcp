//! A numbered, top-down reading of a workflow for an AI (`get {as:"steps"}`).
use crate::model::{Kind, Node, OutMode, Workflow};
use serde_json::Value;
use std::collections::{HashMap, VecDeque};

fn val(v: &Value) -> String {
    match v {
        Value::String(s) => s.clone(),
        Value::Bool(true) => "ON".into(),
        Value::Bool(false) => "OFF".into(),
        o => o.to_string(),
    }
}

fn label(w: &Workflow, n: &Node) -> String {
    let frames: Vec<&str> = w.frames.iter().filter(|f| f.nodes.contains(&n.id)).map(|f| f.name.as_str()).collect();
    let mut s = if frames.is_empty() {
        format!("[{} {}]", n.kind.name(), n.id)
    } else {
        format!("[{} {} @ {}]", n.kind.name(), n.id, frames.join(", "))
    };
    if !n.title.is_empty() {
        s += &format!(" {}", n.title);
    }
    if !n.do_.is_empty() {
        s += &format!(" — {}", n.do_.replace('\n', " "));
    }
    if !n.files.is_empty() {
        s += &format!(" (files: {})", n.files.join(", "));
    }
    s
}

pub fn steps(w: &Workflow) -> String {
    let mut order: HashMap<&str, usize> = HashMap::new();
    let mut queue: VecDeque<&str> = w.nodes.iter().filter(|n| n.kind == Kind::Run).map(|n| n.id.as_str()).collect();
    let mut list: Vec<&Node> = vec![];
    while let Some(id) = queue.pop_front() {
        if order.contains_key(id) {
            continue;
        }
        let Some(n) = w.node(id) else { continue };
        order.insert(id, list.len());
        list.push(n);
        for e in w.edges.iter().filter(|e| e.from.0 == id) {
            queue.push_back(&e.to.0);
        }
    }

    let targets = |n: &Node, port: &str, me: usize| -> Vec<String> {
        w.edges
            .iter()
            .filter(|e| e.from.0 == n.id && e.from.1 == port)
            .map(|e| match order.get(e.to.0.as_str()) {
                Some(&i) if i <= me => format!("back to {}", e.to.0),
                _ => e.to.0.clone(),
            })
            .collect()
    };

    let mut out = String::new();
    for (i, n) in list.iter().enumerate() {
        let mut parts: Vec<String> = vec![];
        match n.kind {
            Kind::Decision => {
                for r in &n.rules {
                    let to = targets(n, &r.out, i);
                    let when: Vec<String> = r.when.iter().map(val).collect();
                    let send = r.send.as_ref().or_else(|| n.out_port(&r.out).and_then(|p| p.value.as_ref())).map(|v| format!(" send \"{}\"", val(v))).unwrap_or_default();
                    parts.push(format!("if {}:{send} → {}", when.join("/"), to.join(", ")));
                }
                let e = targets(n, "else", i);
                if !e.is_empty() {
                    parts.push(format!("else → {}", e.join(", ")));
                }
                let d = targets(n, "done", i);
                if !d.is_empty() {
                    parts.push(format!("when done (ON): → {}", d.join(", ")));
                }
            }
            Kind::Output => parts.push("show the received value to the user".into()),
            Kind::Ai => {
                let cfg = n.ai.as_ref();
                let q = cfg.map(|c| c.question.as_str()).unwrap_or("");
                parts.push(format!("decide yourself: \"{q}\""));
                for p in n.outs.iter().filter(|p| p.ty != crate::model::PType::Bool) {
                    let name = p.name.clone().unwrap_or_else(|| p.id.clone());
                    let when = p.means.as_deref().filter(|m| !m.is_empty()).map(|m| format!(" (when {m})")).unwrap_or_default();
                    let to = targets(n, &p.id, i);
                    let to = if to.is_empty() { "nowhere".to_string() } else { to.join(", ") };
                    parts.push(format!("{name}{when} → {to}"));
                }
                let d = targets(n, "done", i);
                if !d.is_empty() {
                    parts.push(format!("when done (ON): → {}", d.join(", ")));
                }
            }
            _ => {
                let matching = n.kind == Kind::Task && n.mode == Some(OutMode::Match);
                if n.kind == Kind::Llm {
                    parts.push("do the instructions with the received value; send your answer".into());
                }
                if n.kind == Kind::Image {
                    parts.push("make an image from the instructions and the received value (or describe it); send it".into());
                }
                for p in &n.outs {
                    let to = targets(n, &p.id, i);
                    if to.is_empty() {
                        continue;
                    }
                    let cond = if matching && !p.when.is_empty() {
                        format!("if {}: ", p.when.iter().map(val).collect::<Vec<_>>().join("/"))
                    } else if p.id == "done" {
                        "when done (ON): ".into()
                    } else {
                        String::new()
                    };
                    let send = p.value.as_ref().map(|v| format!("send \"{}\" ", val(v))).unwrap_or_default();
                    parts.push(format!("{cond}{send}→ {}", to.join(", ")));
                }
            }
        }
        let next = if parts.is_empty() { "end".to_string() } else { parts.join("; ") };
        out += &format!("{}. {} ⇒ {}\n", i + 1, label(w, n), next);
    }
    let unreached: Vec<&Node> = w.nodes.iter().filter(|n| !order.contains_key(n.id.as_str())).collect();
    if !w.frames.is_empty() {
        out += "Frames:\n";
        for f in &w.frames {
            let note = if f.note.is_empty() { String::new() } else { format!(" ({})", f.note) };
            out += &format!("- {}{note}: {}\n", f.name, f.nodes.join(", "));
        }
    }
    if !unreached.is_empty() {
        out += "Unreached:\n";
        for n in unreached {
            out += &format!("- {}\n", label(w, n));
        }
    }
    out
}
