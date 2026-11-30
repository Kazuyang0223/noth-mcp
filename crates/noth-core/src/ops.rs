//! Mutations made by the AI (MCP) or the user (UI). Nothing here deletes anything.
use crate::history::Event;
use crate::model::*;
use crate::{NothError, Result};
use chrono::Utc;
use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct NodeIn {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub id: Option<String>,
    #[serde(rename = "ref", default, skip_serializing_if = "Option::is_none")]
    pub r#ref: Option<String>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub after: Vec<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub k: Option<NodeKind>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub mode: Option<BranchMode>,
    #[serde(flatten)]
    pub f: Fields,
}

/// Editable node fields shared by `put` and `set`.
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Fields {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub title: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub body: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub s: Option<Status>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub result: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub err: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub q: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub a: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub files: Option<Vec<String>>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub tags: Option<Vec<String>>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub pct: Option<u8>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub pos: Option<[f64; 2]>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct EdgeIn {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub id: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub from: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub to: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub k: Option<EdgeKind>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub on: Option<bool>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub label: Option<String>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct PutReq {
    #[serde(default)]
    pub nodes: Vec<NodeIn>,
    #[serde(default)]
    pub edges: Vec<EdgeIn>,
}

#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
pub struct PutRes {
    pub map: BTreeMap<String, String>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct SetReq {
    pub id: String,
    #[serde(flatten)]
    pub f: Fields,
}

fn node_mut<'a>(g: &'a mut Graph, id: &str) -> Result<&'a mut Node> {
    g.node_mut(id).ok_or_else(|| NothError::NotFound(id.into()))
}

/// Would a flow edge from→to create a cycle over enabled flow edges?
fn creates_cycle(g: &Graph, from: &str, to: &str) -> bool {
    if from == to {
        return true;
    }
    let mut stack = vec![to.to_string()];
    let mut seen = std::collections::HashSet::new();
    while let Some(n) = stack.pop() {
        if n == from {
            return true;
        }
        if seen.insert(n.clone()) {
            stack.extend(g.outgoing(&n, EdgeKind::Flow).into_iter().map(|e| e.to.clone()));
        }
    }
    false
}

fn apply_status(n: &mut Node, s: Status) {
    if s == Status::Run && n.t0.is_none() {
        n.t0 = Some(Utc::now());
    }
    if matches!(s, Status::Done | Status::Err) {
        n.t1 = Some(Utc::now());
    }
    n.off_by = if s == Status::Off { Some(OffBy::Manual) } else { None };
    n.s = s;
}

fn apply_fields(n: &mut Node, f: &Fields) -> Result<()> {
    if let Some(p) = f.pct {
        if p > 100 {
            return Err(NothError::Invalid("pct must be 0-100".into()));
        }
        n.pct = Some(p);
    }
    if let Some(v) = &f.title { n.title = v.clone(); }
    if let Some(v) = &f.body { n.body = v.clone(); }
    if let Some(v) = &f.result { n.result = v.clone(); }
    if let Some(v) = &f.err { n.err = v.clone(); }
    if let Some(v) = &f.q { n.q = v.clone(); }
    if let Some(v) = &f.a { n.a = v.clone(); }
    if let Some(v) = &f.files { n.files = v.clone(); }
    if let Some(v) = &f.tags { n.tags = v.clone(); }
    if let Some(v) = f.pos { n.pos = Some(v); }
    if let Some(s) = f.s { apply_status(n, s); }
    Ok(())
}

fn add_edge(g: &mut Graph, from: &str, to: &str, k: EdgeKind, label: Option<String>) -> Result<()> {
    for id in [from, to] {
        if g.node(id).is_none() {
            return Err(NothError::NotFound(id.into()));
        }
    }
    if k == EdgeKind::Flow && creates_cycle(g, from, to) {
        return Err(NothError::Cycle(format!("{from}->{to}")));
    }
    let id = g.alloc_edge_id();
    g.edges.push(Edge { id, from: from.into(), to: to.into(), k, on: true, label });
    Ok(())
}

pub fn put(g: &mut Graph, req: PutReq, by: Actor, ev: &mut Vec<Event>) -> Result<PutRes> {
    let mut map = BTreeMap::new();
    let mut ids = vec![];
    for n in &req.nodes {
        let id = match &n.id {
            Some(id) => {
                let node = node_mut(g, id)?;
                if let Some(m) = n.mode { node.mode = Some(m); }
                apply_fields(node, &n.f)?;
                id.clone()
            }
            None => {
                let id = g.alloc_node_id();
                let mut node = Node::new(&id, n.k.unwrap_or_default(), "", by);
                node.mode = n.mode;
                apply_fields(&mut node, &n.f)?;
                g.nodes.push(node);
                id
            }
        };
        if let Some(r) = &n.r#ref {
            map.insert(r.clone(), id.clone());
        }
        ids.push(id);
    }
    let resolve = |s: &String| map.get(s).cloned().unwrap_or_else(|| s.clone());
    for (n, id) in req.nodes.iter().zip(&ids) {
        for a in &n.after {
            add_edge(g, &resolve(a), id, EdgeKind::Flow, None)?;
        }
    }
    for e in &req.edges {
        match &e.id {
            Some(eid) => {
                let cur = g.edge(eid).cloned().ok_or_else(|| NothError::NotFound(eid.clone()))?;
                let k = e.k.unwrap_or(cur.k);
                let on = e.on.unwrap_or(cur.on);
                if on && k == EdgeKind::Flow && !(cur.on && cur.k == EdgeKind::Flow) && creates_cycle(g, &cur.from, &cur.to) {
                    return Err(NothError::Cycle(format!("{}->{}", cur.from, cur.to)));
                }
                let edge = g.edges.iter_mut().find(|x| x.id == *eid).unwrap();
                edge.k = k;
                edge.on = on;
                if e.label.is_some() { edge.label = e.label.clone(); }
            }
            None => {
                let (Some(f), Some(t)) = (&e.from, &e.to) else {
                    return Err(NothError::Invalid("new edge needs from and to".into()));
                };
                add_edge(g, &resolve(f), &resolve(t), e.k.unwrap_or_default(), e.label.clone())?;
                if e.on == Some(false) { g.edges.last_mut().unwrap().on = false; }
            }
        }
    }
    let res = PutRes { map };
    let mut v = serde_json::to_value(&req)?;
    v["map"] = serde_json::to_value(&res.map)?;
    ev.push(Event::new(by, "put", None, v));
    Ok(res)
}

pub fn set(g: &mut Graph, req: SetReq, by: Actor, ev: &mut Vec<Event>) -> Result<()> {
    apply_fields(node_mut(g, &req.id)?, &req.f)?;
    ev.push(Event::new(by, "set", Some(&req.id), serde_json::to_value(&req.f)?));
    Ok(())
}

/// Several `set`s applied as one unit (one event), so replay runs drift/settle exactly as live did.
pub fn set_batch(g: &mut Graph, items: Vec<SetReq>, by: Actor, ev: &mut Vec<Event>) -> Result<()> {
    for r in &items {
        apply_fields(node_mut(g, &r.id)?, &r.f)?;
    }
    ev.push(Event::new(by, "setn", None, serde_json::json!({ "items": items })));
    Ok(())
}

fn task_nodes(g: &Graph, ids: &[String]) -> Result<()> {
    if ids.is_empty() {
        return Err(NothError::Invalid("no node ids".into()));
    }
    for id in ids {
        let n = g.node(id).ok_or_else(|| NothError::NotFound(id.clone()))?;
        if n.k != NodeKind::Task {
            return Err(NothError::Invalid(format!("{id} is not a task")));
        }
    }
    Ok(())
}

/// Start task nodes now: status `run`, clears `paused`. Disabled nodes can't be started.
pub fn start(g: &mut Graph, ids: Vec<String>, by: Actor, ev: &mut Vec<Event>) -> Result<()> {
    task_nodes(g, &ids)?;
    if let Some(off) = ids.iter().find(|id| g.node(id).map(|n| n.s == Status::Off).unwrap_or(false)) {
        return Err(NothError::Invalid(format!("{off} is disabled; enable it first")));
    }
    for id in &ids {
        let n = node_mut(g, id)?;
        n.paused = false;
        apply_status(n, Status::Run);
    }
    ev.push(Event::new(by, "start", None, serde_json::json!({ "ids": ids })));
    Ok(())
}

/// Stop task nodes: `paused` (never ready), and `run` goes back to `todo`. Finished/off/err nodes are left alone.
pub fn stop(g: &mut Graph, ids: Vec<String>, by: Actor, ev: &mut Vec<Event>) -> Result<()> {
    task_nodes(g, &ids)?;
    for id in &ids {
        let n = node_mut(g, id)?;
        if matches!(n.s, Status::Todo | Status::Run | Status::Ask) {
            n.paused = true;
            if n.s == Status::Run {
                apply_status(n, Status::Todo);
            }
        }
    }
    ev.push(Event::new(by, "stop", None, serde_json::json!({ "ids": ids })));
    Ok(())
}

pub fn pick(g: &mut Graph, id: &str, to: Vec<String>, by: Actor, ev: &mut Vec<Event>) -> Result<()> {
    let n = g.node(id).ok_or_else(|| NothError::NotFound(id.into()))?;
    if n.k != NodeKind::Branch {
        return Err(NothError::Invalid(format!("{id} is not a branch")));
    }
    if to.is_empty() {
        return Err(NothError::Invalid("pick needs at least one target".into()));
    }
    let outs: Vec<String> = g.outgoing(id, EdgeKind::Flow).into_iter().map(|e| e.to.clone()).collect();
    if let Some(bad) = to.iter().find(|t| !outs.contains(t)) {
        return Err(NothError::Invalid(format!("{bad} is not an output of {id}")));
    }
    node_mut(g, id)?.picked = to.clone();
    ev.push(Event::new(by, "pick", Some(id), serde_json::json!({ "to": to })));
    Ok(())
}

pub fn ask(g: &mut Graph, id: &str, q: &str, by: Actor, ev: &mut Vec<Event>) -> Result<()> {
    let n = node_mut(g, id)?;
    n.q = q.into();
    n.a.clear();
    apply_status(n, Status::Ask);
    ev.push(Event::new(by, "ask", Some(id), serde_json::json!({ "q": q })));
    Ok(())
}

pub fn answer(g: &mut Graph, id: &str, a: &str, by: Actor, ev: &mut Vec<Event>) -> Result<()> {
    let n = node_mut(g, id)?;
    n.a = a.into();
    apply_status(n, Status::Run);
    ev.push(Event::new(by, "answer", Some(id), serde_json::json!({ "a": a })));
    Ok(())
}
