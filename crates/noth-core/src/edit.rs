//! Edits used by the MCP server: `put` (add/update, all-or-nothing) and `del` (with cascade).
use crate::model::{Edge, Kind, Node, OutMode, PType, Port, Rule, Workflow};
use crate::validate::{can_connect, validate};
use crate::{NothError, Result};
use serde::Deserialize;
use serde_json::{Map, Value};
use std::collections::HashMap;

#[derive(Debug, Clone, Default, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct NodeIn {
    pub id: Option<String>,
    #[serde(rename = "ref")]
    pub r#ref: Option<String>,
    pub kind: Option<Kind>,
    pub title: Option<String>,
    #[serde(rename = "do")]
    pub do_: Option<String>,
    #[serde(rename = "in")]
    pub ins: Option<Vec<Port>>,
    #[serde(rename = "out")]
    pub outs: Option<Vec<Port>>,
    pub mode: Option<OutMode>,
    pub rules: Option<Vec<Rule>>,
    pub value: Option<Value>,
    pub pos: Option<[f64; 2]>,
    /// Refs or ids of nodes this one follows (a signal edge is added from each).
    #[serde(default)]
    pub after: Vec<String>,
}

#[derive(Debug, Clone, Default, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct EdgeIn {
    pub id: Option<String>,
    pub from: Option<(String, String)>,
    pub to: Option<(String, String)>,
    pub color: Option<String>,
    pub via: Option<Vec<[f64; 2]>>,
}

#[derive(Debug, Clone, Default, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct PutReq {
    #[serde(default)]
    pub nodes: Vec<NodeIn>,
    #[serde(default)]
    pub edges: Vec<EdgeIn>,
}

fn next_id(prefix: &str, taken: impl Iterator<Item = String>) -> String {
    let max = taken
        .filter_map(|id| id.strip_prefix(prefix).and_then(|n| n.parse::<u64>().ok()))
        .max()
        .unwrap_or(0);
    format!("{prefix}{}", max + 1)
}

fn new_node_id(w: &Workflow) -> String {
    next_id("n", w.nodes.iter().map(|n| n.id.clone()))
}
fn new_edge_id(w: &Workflow) -> String {
    next_id("e", w.edges.iter().map(|e| e.id.clone()))
}

fn add_edge(w: &mut Workflow, from: (String, String), to: (String, String)) -> Result<String> {
    let ty = can_connect(w, (&from.0, &from.1), (&to.0, &to.1))?;
    let id = new_edge_id(w);
    w.edges.push(Edge { id: id.clone(), from, to, ty, color: None, via: vec![] });
    Ok(id)
}

fn first_port(ports: &[Port]) -> Option<String> {
    ports.iter().find(|p| p.ty != PType::Bool).map(|p| p.id.clone())
}

/// Add or update nodes and edges. Returns `{ref: id}` for every new node. Nothing changes on error.
pub fn put(w: &mut Workflow, r: PutReq) -> Result<Map<String, Value>> {
    let mut work = w.clone();
    let mut refs: HashMap<String, String> = HashMap::new();
    let mut out = Map::new();
    let resolve = |refs: &HashMap<String, String>, s: &str| refs.get(s).cloned().unwrap_or_else(|| s.to_string());

    let mut ids_in_order: Vec<String> = vec![];
    for n in &r.nodes {
        let id = match &n.id {
            Some(id) => {
                let cur = work.node(id).ok_or_else(|| NothError::NotFound(format!("node {id} (use \"ref\" for new nodes)")))?;
                if n.kind.is_some_and(|k| k != cur.kind) {
                    return Err(NothError::Invalid(format!("node {id}: kind cannot change")));
                }
                id.clone()
            }
            None => {
                let id = new_node_id(&work);
                work.nodes.push(Node::new(n.kind.unwrap_or(Kind::Task), id.clone()));
                if let Some(rf) = &n.r#ref {
                    refs.insert(rf.clone(), id.clone());
                    out.insert(rf.clone(), Value::String(id.clone()));
                } else {
                    out.insert(id.clone(), Value::String(id.clone()));
                }
                id
            }
        };
        ids_in_order.push(id.clone());
        let node = work.node_mut(&id).unwrap();
        if let Some(v) = &n.title { node.title = v.clone(); }
        if let Some(v) = &n.do_ { node.do_ = v.clone(); }
        if let Some(v) = &n.ins { node.ins = v.clone(); }
        if let Some(v) = &n.outs { node.outs = v.clone(); }
        if let Some(v) = n.mode { node.mode = Some(v); }
        if let Some(v) = &n.rules { node.rules = v.clone(); }
        if let Some(v) = &n.value { node.value = Some(v.clone()); }
        if let Some(v) = n.pos { node.pos = v; }
    }

    // Links and placement after all nodes exist, so `after` may point forward within the request.
    for (n, id) in r.nodes.iter().zip(ids_in_order) {
        for a in &n.after {
            let src = resolve(&refs, a);
            let s = work.node(&src).ok_or_else(|| NothError::NotFound(format!("after: node {a}")))?;
            let fp = first_port(&s.outs).ok_or_else(|| NothError::Invalid(format!("{src} has no signal output")))?;
            let t = work.node(&id).unwrap();
            let tp = first_port(&t.ins).ok_or_else(|| NothError::Invalid(format!("{id} has no signal input")))?;
            add_edge(&mut work, (src, fp), (id.clone(), tp))?;
        }
        if n.id.is_none() && n.pos.is_none() {
            let pos = place(&work, &id, n.after.first().map(|a| resolve(&refs, a)));
            work.node_mut(&id).unwrap().pos = pos;
        }
    }

    for e in &r.edges {
        if let Some(id) = &e.id {
            if let Some(cur) = work.edges.iter_mut().find(|x| &x.id == id) {
                if e.from.is_some() || e.to.is_some() {
                    return Err(NothError::Invalid(format!("edge {id}: endpoints cannot change; delete and reconnect")));
                }
                if let Some(c) = &e.color { cur.color = Some(c.clone()); }
                if let Some(v) = &e.via { cur.via = v.clone(); }
                continue;
            }
            return Err(NothError::NotFound(format!("edge {id}")));
        }
        let (Some(f), Some(t)) = (&e.from, &e.to) else {
            return Err(NothError::Invalid("new edge needs from and to: [node, port]".into()));
        };
        let eid = add_edge(&mut work, (resolve(&refs, &f.0), f.1.clone()), (resolve(&refs, &t.0), t.1.clone()))?;
        let cur = work.edges.iter_mut().find(|x| x.id == eid).unwrap();
        cur.color = e.color.clone();
        cur.via = e.via.clone().unwrap_or_default();
    }

    validate(&work)?;
    *w = work;
    Ok(out)
}

/// Right of the source node (its other children stack downward), else below everything.
fn place(w: &Workflow, id: &str, src: Option<String>) -> [f64; 2] {
    if let Some(s) = src.and_then(|s| w.node(&s).cloned()) {
        let siblings = w.edges.iter().filter(|e| e.from.0 == s.id && e.to.0 != id).count() as f64;
        return [s.pos[0] + 300.0, s.pos[1] + siblings * 160.0];
    }
    let low = w.nodes.iter().filter(|n| n.id != id).map(|n| n.pos[1]).fold(f64::NEG_INFINITY, f64::max);
    if low.is_finite() { [0.0, low + 160.0] } else { [0.0, 0.0] }
}

/// Delete nodes, edges or ports (`"node.port"`). Attached edges go too. Returns every removed id.
pub fn del(w: &mut Workflow, ids: &[String]) -> Result<Vec<String>> {
    let mut work = w.clone();
    let mut removed: Vec<String> = vec![];
    // Every id must exist up front; ids already removed by an earlier cascade (or listed twice) are skipped.
    for id in ids {
        let known = w.node(id).is_some()
            || w.edges.iter().any(|e| &e.id == id)
            || id.split_once('.').is_some_and(|(n, p)| w.node(n).is_some_and(|n| n.in_port(p).is_some() || n.out_port(p).is_some()));
        if !known {
            return Err(NothError::NotFound(id.clone()));
        }
    }
    for id in ids {
        if removed.contains(id) || id.split_once('.').is_some_and(|(n, _)| removed.iter().any(|r| r == n)) {
            continue;
        }
        if let Some(i) = work.nodes.iter().position(|n| &n.id == id) {
            work.nodes.remove(i);
            work.edges.retain(|e| {
                let keep = &e.from.0 != id && &e.to.0 != id;
                if !keep { removed.push(e.id.clone()); }
                keep
            });
        } else if let Some(i) = work.edges.iter().position(|e| &e.id == id) {
            work.edges.remove(i);
        } else if let Some((n, p)) = id.split_once('.') {
            let node = work.node_mut(n).ok_or_else(|| NothError::NotFound(format!("node {n}")))?;
            let had = node.ins.len() + node.outs.len();
            node.ins.retain(|x| x.id != p);
            node.outs.retain(|x| x.id != p);
            if node.ins.len() + node.outs.len() == had {
                return Err(NothError::NotFound(format!("port {id}")));
            }
            node.rules.retain(|r| r.out != p);
            work.edges.retain(|e| {
                let keep = !((e.from.0 == n && e.from.1 == p) || (e.to.0 == n && e.to.1 == p));
                if !keep { removed.push(e.id.clone()); }
                keep
            });
        } else {
            return Err(NothError::NotFound(id.clone()));
        }
        removed.push(id.clone());
    }
    *w = work;
    Ok(removed)
}
