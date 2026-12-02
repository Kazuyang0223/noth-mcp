//! Finds likely mistakes in a workflow (`get {as:"check"}`), so an AI can review a flow the user drew.
use crate::model::{Kind, Node, OutMode, PType, Workflow};
use crate::model::normalize;
use serde::Serialize;
use std::collections::{HashSet, VecDeque};

#[derive(Debug, Clone, Serialize)]
pub struct Issue {
    /// "error": the flow cannot work as drawn. "warn": probably a mistake.
    pub level: &'static str,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub node: Option<String>,
    pub msg: String,
}

fn issue(level: &'static str, node: Option<&Node>, msg: String) -> Issue {
    Issue { level, node: node.map(|n| n.id.clone()), msg }
}

fn wired_in(w: &Workflow, n: &str, port: &str) -> bool {
    w.edges.iter().any(|e| e.to.0 == n && e.to.1 == port)
}
fn wired_out(w: &Workflow, n: &str, port: &str) -> bool {
    w.edges.iter().any(|e| e.from.0 == n && e.from.1 == port)
}

pub fn check(w: &Workflow) -> Vec<Issue> {
    let mut out = vec![];
    let runs: Vec<&Node> = w.nodes.iter().filter(|n| n.kind == Kind::Run).collect();
    if runs.is_empty() && !w.nodes.is_empty() {
        out.push(issue("error", None, "no run node: nothing starts the flow".into()));
    }
    // Reachability from run nodes.
    let mut seen: HashSet<&str> = HashSet::new();
    let mut q: VecDeque<&str> = runs.iter().map(|n| n.id.as_str()).collect();
    while let Some(id) = q.pop_front() {
        if !seen.insert(id) {
            continue;
        }
        for e in w.edges.iter().filter(|e| e.from.0 == id) {
            q.push_back(&e.to.0);
        }
    }

    for n in &w.nodes {
        let name = if n.title.is_empty() { n.kind.name().to_string() } else { format!("\"{}\"", n.title) };
        if !runs.is_empty() && n.kind != Kind::Run && !seen.contains(n.id.as_str()) {
            out.push(issue("warn", Some(n), format!("{name} is never reached from a run node")));
        }
        match n.kind {
            Kind::Task => {
                if n.do_.trim().is_empty() {
                    out.push(issue("warn", Some(n), format!("{name} has no instructions (\"do\" is empty)")));
                }
                if n.mode == Some(OutMode::Match) {
                    let sigs: Vec<_> = n.outs.iter().filter(|p| p.ty != PType::Bool).collect();
                    if sigs.iter().all(|p| p.when.is_empty()) {
                        out.push(issue("error", Some(n), format!("{name} is in match mode but has no conditions: no output can fire")));
                    } else {
                        for p in sigs.iter().filter(|p| p.when.is_empty()) {
                            out.push(issue("warn", Some(n), format!("{name}: output {} has no condition and never fires", p.id)));
                        }
                    }
                    for p in sigs.iter().filter(|p| !p.when.is_empty() && !wired_out(w, &n.id, &p.id)) {
                        out.push(issue("warn", Some(n), format!("{name}: output {} (when {}) leads nowhere", p.id, join(&p.when))));
                    }
                }
            }
            Kind::Decision => {
                if n.rules.is_empty() {
                    out.push(issue("error", Some(n), format!("{name} has no rules: every value goes to \"else\"")));
                }
                let used: HashSet<String> = n.rules.iter().flat_map(|r| r.when.iter().map(normalize)).collect();
                for c in &n.cases {
                    if !used.contains(&normalize(c)) {
                        out.push(issue("warn", Some(n), format!("{name}: value {c} is not wired to any output")));
                    }
                }
                for r in &n.rules {
                    if !wired_out(w, &n.id, &r.out) {
                        out.push(issue("warn", Some(n), format!("{name}: values {} go to output {}, which leads nowhere", join(&r.when), r.out)));
                    }
                }
            }
            Kind::Llm => {
                if n.do_.trim().is_empty() {
                    out.push(issue("warn", Some(n), format!("{name} has no instructions (\"do\" is empty)")));
                }
                if n.llm.as_ref().is_none_or(|c| c.model.trim().is_empty()) {
                    out.push(issue("warn", Some(n), format!("{name} has no model chosen")));
                }
            }
            Kind::Image => {
                if n.do_.trim().is_empty() {
                    out.push(issue("warn", Some(n), format!("{name} has no instructions (\"do\" is empty)")));
                }
                if n.image.as_ref().is_none_or(|c| c.model.trim().is_empty()) {
                    out.push(issue("warn", Some(n), format!("{name} has no model chosen")));
                }
            }
            Kind::Ai => {
                if n.ai.as_ref().is_none_or(|c| c.question.trim().is_empty()) {
                    out.push(issue("warn", Some(n), format!("{name} has no question")));
                }
                for p in n.outs.iter().filter(|p| p.ty != PType::Bool) {
                    let label = p.name.clone().unwrap_or_default();
                    if label.trim().is_empty() {
                        out.push(issue("warn", Some(n), format!("{name}: option {} has no name", p.id)));
                    }
                    if !wired_out(w, &n.id, &p.id) {
                        out.push(issue("warn", Some(n), format!("{name}: answer {} ({}) leads nowhere", p.id, label)));
                    }
                }
            }
            Kind::Gate if !wired_in(w, &n.id, "on") => {
                out.push(issue("warn", Some(n), format!("{name}: nothing is connected to \"on\", so it never opens")));
            }
            _ => {}
        }
        // Inputs a node needs in order to ever do anything.
        let needs: Vec<&str> = match n.kind {
            Kind::Task | Kind::Decision | Kind::Ai | Kind::Llm | Kind::Image => n.ins.iter().filter(|p| p.ty != PType::Bool).map(|p| p.id.as_str()).collect(),
            Kind::Run => vec![],
            _ => n.ins.iter().filter(|p| p.id != "on").map(|p| p.id.as_str()).collect(),
        };
        if !needs.is_empty() && needs.iter().all(|p| !wired_in(w, &n.id, p)) && n.kind != Kind::Stop {
            out.push(issue("warn", Some(n), format!("{name} has no incoming signal")));
        }
    }
    out
}

fn join(vs: &[serde_json::Value]) -> String {
    vs.iter().map(|v| match v {
        serde_json::Value::String(s) => s.clone(),
        o => o.to_string(),
    }).collect::<Vec<_>>().join("/")
}
