use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize, Default)]
#[serde(rename_all = "lowercase")]
pub enum Status { #[default] Todo, Run, Done, Err, Ask, Off }

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "lowercase")]
pub enum NodeKind { #[default] Task, Branch, And, Or }

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "lowercase")]
pub enum EdgeKind { #[default] Flow, Start, Stop }

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "lowercase")]
pub enum Actor { #[default] Ai, User, Sys }

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum OffBy { Pick, Manual }

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "lowercase")]
pub enum BranchMode { #[default] User, Ai }

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Drift { Skip, Add, Redo, Revive }

fn is_false(b: &bool) -> bool { !*b }

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, Default)]
#[serde(deny_unknown_fields)]
pub struct Node {
    pub id: String,
    #[serde(default)]
    pub k: NodeKind,
    #[serde(default)]
    pub title: String,
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub body: String,
    #[serde(default)]
    pub s: Status,
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub result: String,
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub err: String,
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub q: String,
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub a: String,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub files: Vec<String>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub tags: Vec<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub pct: Option<u8>,
    #[serde(default)]
    pub by: Actor,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub mode: Option<BranchMode>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub t0: Option<DateTime<Utc>>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub t1: Option<DateTime<Utc>>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub pos: Option<[f64; 2]>,
    #[serde(default, skip_serializing_if = "is_false")]
    pub paused: bool,
    #[serde(rename = "offBy", default, skip_serializing_if = "Option::is_none")]
    pub off_by: Option<OffBy>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub picked: Vec<String>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub drift: Vec<Drift>,
}

impl Node {
    pub fn new(id: &str, k: NodeKind, title: &str, by: Actor) -> Self {
        Node { id: id.into(), k, title: title.into(), by, ..Default::default() }
    }
    pub fn is_done(&self) -> bool { self.s == Status::Done }
}

fn yes() -> bool { true }

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, Default)]
#[serde(deny_unknown_fields)]
pub struct Edge {
    pub id: String,
    pub from: String,
    pub to: String,
    #[serde(default)]
    pub k: EdgeKind,
    #[serde(default = "yes")]
    pub on: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub label: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Graph {
    #[serde(default)]
    pub nodes: Vec<Node>,
    #[serde(default)]
    pub edges: Vec<Edge>,
    #[serde(default = "one")]
    pub next_n: u32,
    #[serde(default = "one")]
    pub next_e: u32,
    #[serde(default)]
    pub seq: u64,
}
fn one() -> u32 { 1 }

impl Default for Graph {
    fn default() -> Self { Graph { nodes: vec![], edges: vec![], next_n: 1, next_e: 1, seq: 0 } }
}

impl Graph {
    pub fn node(&self, id: &str) -> Option<&Node> { self.nodes.iter().find(|n| n.id == id) }
    pub fn node_mut(&mut self, id: &str) -> Option<&mut Node> { self.nodes.iter_mut().find(|n| n.id == id) }
    pub fn edge(&self, id: &str) -> Option<&Edge> { self.edges.iter().find(|e| e.id == id) }
    /// Enabled edges of kind `k` ending at `id`.
    pub fn incoming(&self, id: &str, k: EdgeKind) -> Vec<&Edge> {
        self.edges.iter().filter(|e| e.on && e.k == k && e.to == id).collect()
    }
    /// Enabled edges of kind `k` starting at `id`.
    pub fn outgoing(&self, id: &str, k: EdgeKind) -> Vec<&Edge> {
        self.edges.iter().filter(|e| e.on && e.k == k && e.from == id).collect()
    }
    pub fn alloc_node_id(&mut self) -> String { let id = format!("n{}", self.next_n); self.next_n += 1; id }
    pub fn alloc_edge_id(&mut self) -> String { let id = format!("e{}", self.next_e); self.next_e += 1; id }
}
