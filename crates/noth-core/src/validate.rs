//! Structural rules shared with the UI (see `schema/rule-cases.json`).
use crate::model::{Node, PType, Workflow, VERSION};
use crate::{NothError, Result};
use serde_json::Value;
use std::collections::HashSet;

fn bad(msg: impl Into<String>) -> NothError {
    NothError::Invalid(msg.into())
}

/// Parse and validate a workflow document. Non-JSON, unknown fields/kinds and broken links are errors.
pub fn parse(s: &str) -> Result<Workflow> {
    let w: Workflow = serde_json::from_str(s)?;
    validate(&w)?;
    Ok(w)
}

/// The type an and/or node has taken from its edges (None while nothing is connected).
pub fn resolved(w: &Workflow, node: &str) -> Option<PType> {
    w.edges.iter().find(|e| e.from.0 == node || e.to.0 == node).map(|e| e.ty)
}

fn effective(w: &Workflow, n: &Node, ty: PType) -> PType {
    if ty == PType::Any && n.kind.is_join() { resolved(w, &n.id).unwrap_or(PType::Any) } else { ty }
}

fn find<'a>(w: &'a Workflow, id: &str) -> Result<&'a Node> {
    w.node(id).ok_or_else(|| NothError::NotFound(format!("node {id}")))
}

/// Whether an edge from an output port to an input port is allowed; returns the edge type.
pub fn can_connect(w: &Workflow, from: (&str, &str), to: (&str, &str)) -> Result<PType> {
    let fnode = find(w, from.0)?;
    let tnode = find(w, to.0)?;
    let fp = fnode.out_port(from.1).ok_or_else(|| bad(format!("{}.{} is not an output port", from.0, from.1)))?;
    let tp = tnode.in_port(to.1).ok_or_else(|| bad(format!("{}.{} is not an input port", to.0, to.1)))?;
    if w.edges.iter().any(|e| e.from.0 == from.0 && e.from.1 == from.1 && e.to.0 == to.0 && e.to.1 == to.1) {
        return Err(bad("already connected"));
    }
    let ft = effective(w, fnode, fp.ty);
    let tt = effective(w, tnode, tp.ty);
    match (ft, tt) {
        (PType::Any, PType::Any) => Ok(PType::Sig),
        (PType::Any, t) | (t, PType::Any) => Ok(t),
        (a, b) if a == b => Ok(a),
        (a, b) => Err(bad(format!("cannot connect {a:?} to {b:?} (signal edges and ON/OFF edges do not mix)").to_lowercase())),
    }
}

fn scalar(v: &Value, what: &str) -> Result<()> {
    match v {
        Value::String(_) | Value::Number(_) | Value::Bool(_) => Ok(()),
        _ => Err(bad(format!("{what}: values must be text, number or ON/OFF"))),
    }
}

pub fn validate(w: &Workflow) -> Result<()> {
    if w.noth != VERSION {
        return Err(bad(format!("unsupported file version noth={} (expected {VERSION})", w.noth)));
    }
    let mut ids = HashSet::new();
    for n in &w.nodes {
        if n.id.is_empty() || !ids.insert(n.id.as_str()) {
            return Err(bad(format!("duplicate or empty node id '{}'", n.id)));
        }
        let mut ports = HashSet::new();
        for p in n.ins.iter().chain(&n.outs) {
            if p.id.is_empty() || p.id.contains('.') || !ports.insert(p.id.as_str()) {
                return Err(bad(format!("node {}: duplicate or invalid port id '{}'", n.id, p.id)));
            }
            for v in &p.when {
                scalar(v, &format!("{}.{} when", n.id, p.id))?;
            }
            if let Some(v) = &p.value {
                scalar(v, &format!("{}.{} value", n.id, p.id))?;
            }
        }
        for r in &n.rules {
            if n.out_port(&r.out).is_none() {
                return Err(bad(format!("node {}: rule sends to missing port '{}'", n.id, r.out)));
            }
            for v in r.when.iter().chain(r.send.iter()) {
                scalar(v, &format!("{} rule", n.id))?;
            }
        }
        if let Some(v) = &n.value {
            scalar(v, &format!("{} value", n.id))?;
        }
    }
    let mut eids = HashSet::new();
    for e in &w.edges {
        if e.id.is_empty() || !eids.insert(e.id.as_str()) {
            return Err(bad(format!("duplicate or empty edge id '{}'", e.id)));
        }
        if e.ty == PType::Any {
            return Err(bad(format!("edge {}: type must be sig or bool", e.id)));
        }
        let f = find(w, &e.from.0)?;
        let t = find(w, &e.to.0)?;
        let fp = f.out_port(&e.from.1).ok_or_else(|| bad(format!("edge {}: {}.{} is not an output port", e.id, e.from.0, e.from.1)))?;
        let tp = t.in_port(&e.to.1).ok_or_else(|| bad(format!("edge {}: {}.{} is not an input port", e.id, e.to.0, e.to.1)))?;
        for p in [fp, tp] {
            if p.ty != PType::Any && p.ty != e.ty {
                return Err(bad(format!("edge {}: port {} is {:?} but the edge is {:?}", e.id, p.id, p.ty, e.ty).to_lowercase()));
            }
        }
    }
    for n in w.nodes.iter().filter(|n| n.kind.is_join()) {
        let mut tys = w.edges.iter().filter(|e| e.from.0 == n.id || e.to.0 == n.id).map(|e| e.ty);
        if let Some(first) = tys.next() {
            if tys.any(|t| t != first) {
                return Err(bad(format!("node {}: {} cannot mix signal and ON/OFF edges", n.id, n.kind.name())));
            }
        }
    }
    Ok(())
}
