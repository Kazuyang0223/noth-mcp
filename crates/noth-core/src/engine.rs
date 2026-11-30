//! Derived state: gates, branch pruning, start/stop edges, readiness.
//! NOTH never runs work itself; it only recomputes what follows from the AI's/user's updates.
use crate::history::Event;
use crate::model::*;
use chrono::Utc;
use std::collections::{BTreeSet, HashSet};

const MAX_PASSES: usize = 100;

fn sources<'a>(g: &'a Graph, id: &str) -> Vec<&'a Node> {
    g.incoming(id, EdgeKind::Flow).iter().filter_map(|e| g.node(&e.from)).collect()
}

/// Inputs state: None = no inputs, Some(None) = all inputs off, Some(Some(all_done)).
fn inputs(g: &Graph, id: &str) -> Option<Option<bool>> {
    let src = sources(g, id);
    if src.is_empty() {
        return None;
    }
    let live: Vec<_> = src.iter().filter(|n| n.s != Status::Off).collect();
    if live.is_empty() {
        return Some(None);
    }
    Some(Some(live.iter().all(|n| n.is_done())))
}

/// Task nodes that are `todo`, not paused, and whose live inputs are all done.
pub fn ready(g: &Graph) -> BTreeSet<String> {
    g.nodes
        .iter()
        .filter(|n| n.k == NodeKind::Task && n.s == Status::Todo && !n.paused)
        .filter(|n| matches!(inputs(g, &n.id), None | Some(Some(true))))
        .map(|n| n.id.clone())
        .collect()
}

/// Nodes cut off by branch picks: reachable from a non-picked output, but not from any root
/// without passing through a non-picked output.
fn pruned(g: &Graph) -> HashSet<String> {
    let follow = |n: &Node| -> Vec<String> {
        g.outgoing(&n.id, EdgeKind::Flow)
            .into_iter()
            .filter(|e| n.k != NodeKind::Branch || n.picked.is_empty() || n.picked.contains(&e.to))
            .map(|e| e.to.clone())
            .collect()
    };
    let mut live = HashSet::new();
    let mut stack: Vec<String> = g.nodes.iter().filter(|n| g.incoming(&n.id, EdgeKind::Flow).is_empty()).map(|n| n.id.clone()).collect();
    while let Some(id) = stack.pop() {
        if live.insert(id.clone()) {
            if let Some(n) = g.node(&id) {
                stack.extend(follow(n));
            }
        }
    }
    let mut cut = HashSet::new();
    let mut stack: Vec<String> = g
        .nodes
        .iter()
        .filter(|n| n.k == NodeKind::Branch && !n.picked.is_empty())
        .flat_map(|n| g.outgoing(&n.id, EdgeKind::Flow).into_iter().filter(|e| !n.picked.contains(&e.to)).map(|e| e.to.clone()))
        .collect();
    while let Some(id) = stack.pop() {
        if !live.contains(&id) && cut.insert(id.clone()) {
            stack.extend(g.outgoing(&id, EdgeKind::Flow).into_iter().map(|e| e.to.clone()));
        }
    }
    cut
}

/// What a node's (status, offBy) should be given the rest of the graph, or None to leave it.
fn desired(g: &Graph, n: &Node, cut: &HashSet<String>) -> Option<(Status, Option<OffBy>)> {
    if n.off_by == Some(OffBy::Manual) {
        return None;
    }
    if cut.contains(&n.id) {
        return Some((Status::Off, Some(OffBy::Pick)));
    }
    let inp = inputs(g, &n.id);
    match n.k {
        NodeKind::And | NodeKind::Or => {
            let src = sources(g, &n.id);
            let live: Vec<_> = src.iter().filter(|s| s.s != Status::Off).collect();
            if src.is_empty() {
                return None;
            }
            if live.is_empty() {
                return Some((Status::Off, Some(OffBy::Pick)));
            }
            let fire = if n.k == NodeKind::And { live.iter().all(|s| s.is_done()) } else { live.iter().any(|s| s.is_done()) };
            Some((if fire { Status::Done } else { Status::Todo }, None))
        }
        NodeKind::Branch => {
            if inp == Some(None) {
                return Some((Status::Off, Some(OffBy::Pick)));
            }
            if !n.picked.is_empty() {
                return Some((Status::Done, None));
            }
            let satisfied = matches!(inp, None | Some(Some(true)));
            let waiting = if n.mode == Some(BranchMode::Ai) { Status::Run } else { Status::Ask };
            match n.s {
                Status::Todo | Status::Ask | Status::Run | Status::Off if satisfied => Some((waiting, None)),
                Status::Ask | Status::Run | Status::Off => Some((Status::Todo, None)),
                _ => None,
            }
        }
        NodeKind::Task => {
            if n.off_by == Some(OffBy::Pick) {
                Some((Status::Todo, None))
            } else {
                None
            }
        }
    }
}

fn set_status(n: &mut Node, s: Status, off_by: Option<OffBy>, ev: &mut Vec<Event>) {
    if s == Status::Run && n.t0.is_none() {
        n.t0 = Some(Utc::now());
    }
    if s == Status::Done {
        n.t1 = Some(Utc::now());
    }
    n.s = s;
    n.off_by = off_by;
    ev.push(Event::new(Actor::Sys, "set", Some(&n.id), serde_json::json!({ "s": s })));
}

/// Recompute derived state after a write. `prev` is the graph before the write (used to fire
/// start/stop edges only on a source's transition into `done`).
pub fn settle(prev: &Graph, g: &mut Graph, ev: &mut Vec<Event>) {
    let mut fired: HashSet<String> = HashSet::new();
    for _ in 0..MAX_PASSES {
        let mut changed = false;
        let cut = pruned(g);
        // A branch revived by a re-pick needs a fresh decision: forget its old choice.
        for n in g.nodes.iter_mut() {
            if n.k == NodeKind::Branch && n.off_by == Some(OffBy::Pick) && !cut.contains(&n.id) && !n.picked.is_empty() {
                n.picked.clear();
                ev.push(Event::new(Actor::Sys, "set", Some(&n.id), serde_json::json!({ "picked": [] })));
                changed = true;
            }
        }
        let cut = if changed { pruned(g) } else { cut };
        let updates: Vec<(String, Status, Option<OffBy>)> = g
            .nodes
            .iter()
            .filter_map(|n| desired(g, n, &cut).filter(|(s, o)| (*s, *o) != (n.s, n.off_by)).map(|(s, o)| (n.id.clone(), s, o)))
            .collect();
        for (id, s, o) in updates {
            set_status(g.node_mut(&id).unwrap(), s, o, ev);
            changed = true;
        }
        let triggers: Vec<Edge> = g
            .edges
            .iter()
            .filter(|e| e.on && e.k != EdgeKind::Flow && !fired.contains(&e.id))
            .filter(|e| g.node(&e.from).map(|n| n.is_done()).unwrap_or(false))
            .filter(|e| !prev.node(&e.from).map(|n| n.is_done()).unwrap_or(false))
            .cloned()
            .collect();
        for e in triggers {
            fired.insert(e.id.clone());
            let Some(t) = g.node_mut(&e.to) else { continue };
            match e.k {
                EdgeKind::Start if t.s != Status::Off => {
                    t.paused = false;
                    if t.s != Status::Run {
                        set_status(t, Status::Run, None, ev);
                    }
                    changed = true;
                }
                EdgeKind::Stop if matches!(t.s, Status::Todo | Status::Run | Status::Ask) => {
                    t.paused = true;
                    if t.s == Status::Run {
                        set_status(t, Status::Todo, None, ev);
                    } else {
                        ev.push(Event::new(Actor::Sys, "set", Some(&e.to), serde_json::json!({ "paused": true })));
                    }
                    changed = true;
                }
                _ => {}
            }
        }
        if !changed {
            return;
        }
    }
    ev.push(Event::new(Actor::Sys, "err", None, serde_json::json!("settle-cap")));
}
