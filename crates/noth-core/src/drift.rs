//! Automatic drift detection: flags where the AI/user departed from the committed plan.
//! Runs on the op's own changes (before `settle`), so automatic `sys` changes never raise flags.
use crate::engine::ready;
use crate::history::Event;
use crate::model::*;

fn flag(g: &mut Graph, id: &str, d: Drift, ev: &mut Vec<Event>) {
    if let Some(n) = g.node_mut(id) {
        if !n.drift.contains(&d) {
            n.drift.push(d);
            ev.push(Event::new(Actor::Sys, "drift", Some(id), serde_json::to_value(d).unwrap()));
        }
    }
}

/// Inputs satisfied in `g` (used for nodes that did not exist in `prev`).
fn inputs_done(g: &Graph, id: &str) -> bool {
    g.incoming(id, EdgeKind::Flow)
        .iter()
        .filter_map(|e| g.node(&e.from))
        .filter(|n| n.s != Status::Off)
        .all(|n| n.is_done())
}

pub fn check(prev: &Graph, g: &mut Graph, by: Actor, last_commit_seq: Option<u64>, ev: &mut Vec<Event>) {
    if by == Actor::Sys {
        return;
    }
    let was_ready = ready(prev);
    let mut flags: Vec<(String, Drift)> = vec![];
    for n in &g.nodes {
        let active = matches!(n.s, Status::Run | Status::Done);
        match prev.node(&n.id) {
            None => {
                if last_commit_seq.is_some() {
                    flags.push((n.id.clone(), Drift::Add));
                }
                if active && n.k == NodeKind::Task && !inputs_done(g, &n.id) {
                    flags.push((n.id.clone(), Drift::Skip));
                }
            }
            Some(p) => {
                if n.k == NodeKind::Task && p.s == Status::Todo && active && !was_ready.contains(&n.id) {
                    flags.push((n.id.clone(), Drift::Skip));
                }
                if matches!(p.s, Status::Done | Status::Err) && matches!(n.s, Status::Run | Status::Todo) {
                    flags.push((n.id.clone(), Drift::Redo));
                }
                if p.s == Status::Off && n.s != Status::Off {
                    flags.push((n.id.clone(), Drift::Revive));
                }
            }
        }
    }
    if last_commit_seq.is_some() {
        for e in &g.edges {
            if prev.edge(&e.id).is_none() && prev.node(&e.to).is_some() {
                flags.push((e.to.clone(), Drift::Add));
            }
        }
    }
    for (id, d) in flags {
        flag(g, &id, d, ev);
    }
}

/// A commit accepts the current graph as the plan: clears every flag except `skip`.
pub fn clear_on_commit(g: &mut Graph) {
    for n in &mut g.nodes {
        n.drift.retain(|d| *d == Drift::Skip);
    }
}

pub fn open_count(g: &Graph) -> usize {
    g.nodes.iter().map(|n| n.drift.len()).sum()
}
