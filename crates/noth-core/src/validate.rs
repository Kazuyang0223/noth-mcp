//! Structural rules shared with the UI (see `schema/rule-cases.json`).
use crate::model::{AiMode, Kind, Node, PType, Workflow, IMAGE_FORMATS, IMAGE_QUALITIES, IMAGE_RATIOS, VERSION};
use crate::{NothError, Result};
use serde_json::Value;
use std::collections::HashSet;

fn bad(msg: impl Into<String>) -> NothError {
    NothError::Invalid(msg.into())
}

/// Parse and validate a workflow document. Non-JSON, unknown fields/kinds and broken links are errors.
pub fn parse(s: &str) -> Result<Workflow> {
    let mut w: Workflow = serde_json::from_str(s)?;
    upgrade(&mut w);
    validate(&w)?;
    Ok(w)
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
    let (ft, tt) = (fp.ty, tp.ty);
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

/// Older shapes read as today's: a true/false ai node's "yes"/"no" outputs (and their edges) become "true"/"false".
pub fn upgrade(w: &mut Workflow) {
    for n in w.nodes.iter_mut().filter(|n| n.kind == Kind::Ai && n.ai.as_ref().is_some_and(|a| a.mode == AiMode::TrueFalse)) {
        for (old, new) in [("yes", "true"), ("no", "false")] {
            let Some(p) = n.outs.iter_mut().find(|p| p.id == old) else { continue };
            p.id = new.into();
            if p.name.as_deref().is_none_or(|x| x == old) {
                p.name = Some(new.into());
            }
            for e in w.edges.iter_mut().filter(|e| e.from.0 == n.id && e.from.1 == old) {
                e.from.1 = new.into();
            }
        }
    }
}

/// ai nodes: settings present; truefalse has true/false outputs; choice has 2..=10 options.
fn ai_rules(n: &Node) -> Result<()> {
    if n.kind != Kind::Ai {
        return match n.ai {
            Some(_) => Err(bad(format!("node {}: only ai nodes have ai settings", n.id))),
            None => Ok(()),
        };
    }
    let cfg = n.ai.as_ref().ok_or_else(|| bad(format!("node {}: ai node needs ai settings", n.id)))?;
    if let Some(t) = cfg.threshold {
        if !(0.0..=1.0).contains(&t) {
            return Err(bad(format!("node {}: threshold must be between 0 and 1", n.id)));
        }
    }
    let sigs: Vec<&str> = n.outs.iter().filter(|p| p.ty == PType::Sig).map(|p| p.id.as_str()).collect();
    match cfg.mode {
        AiMode::TrueFalse if sigs != ["true", "false"] => Err(bad(format!("node {}: truefalse needs outputs true and false", n.id))),
        AiMode::Choice if !(2..=10).contains(&sigs.len()) => Err(bad(format!("node {}: choice needs 2 to 10 options", n.id))),
        _ => Ok(()),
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
        for v in &n.cases {
            scalar(v, &format!("{} cases", n.id))?;
        }
        ai_rules(n)?;
        if n.llm.is_some() != (n.kind == Kind::Llm) {
            return Err(bad(format!("node {}: llm settings belong to llm nodes only (and llm nodes need them)", n.id)));
        }
        if n.image.is_some() != (n.kind == Kind::Image) {
            return Err(bad(format!("node {}: image settings belong to image nodes only (and image nodes need them)", n.id)));
        }
        if let Some(c) = &n.image {
            let id = &n.id;
            if !IMAGE_RATIOS.contains(&c.ratio.as_str()) {
                return Err(bad(format!("node {id}: image ratio must be one of {}", IMAGE_RATIOS.join(", "))));
            }
            if !IMAGE_QUALITIES.contains(&c.quality.as_str()) {
                return Err(bad(format!("node {id}: image quality must be one of {}", IMAGE_QUALITIES.join(", "))));
            }
            if !IMAGE_FORMATS.contains(&c.format.as_str()) {
                return Err(bad(format!("node {id}: image format must be one of {}", IMAGE_FORMATS.join(", "))));
            }
            if !(1..=4).contains(&c.count) {
                return Err(bad(format!("node {id}: image count must be 1 to 4")));
            }
            if c.jpeg_quality.is_some_and(|q| !(1..=100).contains(&q)) {
                return Err(bad(format!("node {id}: image jpeg_quality must be 1 to 100")));
            }
            if c.strength.is_some_and(|s| !(0.0..=1.0).contains(&s)) {
                return Err(bad(format!("node {id}: image strength must be between 0 and 1")));
            }
        }
        if !n.files.is_empty() && n.kind != Kind::Run {
            return Err(bad(format!("node {}: only run nodes have files", n.id)));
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
    let mut fids = HashSet::new();
    for f in &w.frames {
        if f.id.is_empty() || !fids.insert(f.id.as_str()) || ids.contains(f.id.as_str()) {
            return Err(bad(format!("duplicate or empty frame id '{}'", f.id)));
        }
        for n in &f.nodes {
            if w.node(n).is_none() {
                return Err(bad(format!("frame {}: unknown node {n}", f.id)));
            }
        }
    }
    Ok(())
}
