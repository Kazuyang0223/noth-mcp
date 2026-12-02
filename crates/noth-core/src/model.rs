//! NOTH v2 workflow file model. Field names are spelled out so an AI can read the file as instructions.
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::sync::OnceLock;

pub const VERSION: u32 = 2;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Kind {
    Task,
    Decision,
    And,
    Or,
    Not,
    Xor,
    Nor,
    Nand,
    Xnor,
    Gate,
    Emit,
    Pulse,
    Memory,
    Run,
    Stop,
    /// Decisions AI: a question answered from the received value (yes/no or one of several options).
    Ai,
    /// Shows the value it receives (to the user / in the run chat).
    Output,
    /// A Local LLM works on the received value (`do` = instructions) and sends its answer on.
    Llm,
    /// Gen Image: a local image model makes images from `do` + the received value.
    Image,
}

impl Kind {
    pub fn name(self) -> &'static str {
        match self {
            Kind::Task => "task",
            Kind::Decision => "decision",
            Kind::And => "and",
            Kind::Or => "or",
            Kind::Not => "not",
            Kind::Xor => "xor",
            Kind::Nor => "nor",
            Kind::Nand => "nand",
            Kind::Xnor => "xnor",
            Kind::Gate => "gate",
            Kind::Emit => "emit",
            Kind::Pulse => "pulse",
            Kind::Memory => "memory",
            Kind::Run => "run",
            Kind::Stop => "stop",
            Kind::Ai => "ai",
            Kind::Output => "output",
            Kind::Llm => "llm",
            Kind::Image => "image",
        }
    }
    /// and/or: with only signal inputs they join (wait for all / any); otherwise they are logic gates.
    pub fn is_join(self) -> bool {
        matches!(self, Kind::And | Kind::Or)
    }
}

/// Port / edge signal type. `any` only appears on ports (and/or, stop).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum PType {
    Sig,
    Bool,
    Any,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum OutMode {
    All,
    Match,
}

fn zero_pos(p: &[f64; 2]) -> bool {
    p[0] == 0.0 && p[1] == 0.0
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Port {
    pub id: String,
    #[serde(rename = "type")]
    pub ty: PType,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub name: Option<String>,
    /// Output ports in `match` mode: the values this port accepts.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub when: Vec<Value>,
    /// Output ports: the value sent (defaults to the received value).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub value: Option<Value>,
    /// ai outputs: when this answer is the right one ("choose when").
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub means: Option<String>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum AiMode {
    /// Answer True or False: P(true) >= threshold goes to "true", otherwise "false".
    /// (0.3 files said "yesno" with yes/no outputs; those are read as this.)
    #[serde(alias = "yesno")]
    TrueFalse,
    /// Pick one of the outputs (each output is an option).
    Choice,
}

/// Decisions AI settings.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct AiCfg {
    pub mode: AiMode,
    #[serde(default)]
    pub question: String,
    /// truefalse: minimum P(true) for "true" (0..1, default 0.8).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub threshold: Option<f64>,
}

/// LLM node settings: which installed model, and reasoning ON/OFF (when the model supports it).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct LlmCfg {
    #[serde(default)]
    pub model: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub think: Option<bool>,
}

/// Gen Image settings. Everything but the model has a default.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct ImageCfg {
    #[serde(default)]
    pub model: String,
    /// 1:1 4:3 3:4 3:2 2:3 16:9 9:16 21:9
    #[serde(default = "d_ratio")]
    pub ratio: String,
    /// 720p 1080p 2k 4k
    #[serde(default = "d_quality")]
    pub quality: String,
    /// 1..=4
    #[serde(default = "d_count")]
    pub count: u8,
    /// png jpg webp
    #[serde(default = "d_format")]
    pub format: String,
    /// jpg/webp quality 1..=100
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub jpeg_quality: Option<u8>,
    /// None = random
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub seed: Option<i64>,
    /// What to avoid (models that use a negative prompt).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub negative: Option<String>,
    /// Redraw from the first image that arrives with the value.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub use_ref: Option<bool>,
    /// 0..=1, how far from that image.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub strength: Option<f64>,
    /// None = the model's own value.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub steps: Option<u32>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub guidance: Option<f64>,
}

fn d_ratio() -> String { "1:1".into() }
fn d_quality() -> String { "1080p".into() }
fn d_count() -> u8 { 1 }
fn d_format() -> String { "png".into() }

impl Default for ImageCfg {
    fn default() -> Self {
        ImageCfg {
            model: String::new(), ratio: d_ratio(), quality: d_quality(), count: 1, format: d_format(),
            jpeg_quality: None, seed: None, negative: None, use_ref: None, strength: None, steps: None, guidance: None,
        }
    }
}

pub const IMAGE_RATIOS: [&str; 8] = ["1:1", "4:3", "3:4", "3:2", "2:3", "16:9", "9:16", "21:9"];
pub const IMAGE_QUALITIES: [&str; 4] = ["720p", "1080p", "2k", "4k"];
pub const IMAGE_FORMATS: [&str; 3] = ["png", "jpg", "webp"];

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Rule {
    pub when: Vec<Value>,
    pub out: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub send: Option<Value>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Node {
    pub id: String,
    pub kind: Kind,
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub title: String,
    #[serde(rename = "do", default, skip_serializing_if = "String::is_empty")]
    pub do_: String,
    #[serde(rename = "in", default, skip_serializing_if = "Vec::is_empty")]
    pub ins: Vec<Port>,
    #[serde(rename = "out", default, skip_serializing_if = "Vec::is_empty")]
    pub outs: Vec<Port>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub mode: Option<OutMode>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub rules: Vec<Rule>,
    /// decision: the input values listed on its left side (rules connect them to outputs).
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub cases: Vec<Value>,
    /// run: the value it sends when clicked.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub value: Option<Value>,
    /// ai: the question and how to answer it.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub ai: Option<AiCfg>,
    /// llm: which model and reasoning.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub llm: Option<LlmCfg>,
    /// image: Gen Image settings.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub image: Option<ImageCfg>,
    /// run: attached files (absolute paths); their contents go out with its value.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub files: Vec<String>,
    #[serde(default, skip_serializing_if = "zero_pos")]
    pub pos: [f64; 2],
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Edge {
    pub id: String,
    pub from: (String, String),
    pub to: (String, String),
    #[serde(rename = "type")]
    pub ty: PType,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub color: Option<String>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub via: Vec<[f64; 2]>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Workflow {
    pub noth: u32,
    #[serde(default)]
    pub name: String,
    #[serde(rename = "howToFollow", default, skip_serializing_if = "String::is_empty")]
    pub how: String,
    #[serde(default)]
    pub nodes: Vec<Node>,
    #[serde(default)]
    pub edges: Vec<Edge>,
    /// Named areas: every node listed in a frame belongs to it (e.g. "Frontend").
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub frames: Vec<Frame>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Frame {
    pub id: String,
    pub name: String,
    /// What the frame means for the work (e.g. "React + TypeScript").
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub note: String,
    /// Member node ids.
    #[serde(default)]
    pub nodes: Vec<String>,
    pub pos: [f64; 2],
    pub size: [f64; 2],
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub color: Option<String>,
}

impl Workflow {
    pub fn empty(name: &str) -> Workflow {
        Workflow { noth: VERSION, name: name.into(), how: String::new(), nodes: vec![], edges: vec![], frames: vec![] }
    }
    pub fn node(&self, id: &str) -> Option<&Node> {
        self.nodes.iter().find(|n| n.id == id)
    }
    pub fn node_mut(&mut self, id: &str) -> Option<&mut Node> {
        self.nodes.iter_mut().find(|n| n.id == id)
    }
}

/// Per-kind defaults from `schema/kinds.json` (shared with the UI).
#[derive(Debug, Deserialize)]
pub struct KindDef {
    #[serde(rename = "in")]
    pub ins: Vec<Port>,
    #[serde(rename = "out")]
    pub outs: Vec<Port>,
    #[serde(rename = "addIn")]
    pub add_in: Option<PType>,
    #[serde(rename = "addOut")]
    pub add_out: Option<PType>,
    #[serde(default)]
    pub mode: Option<OutMode>,
}

pub fn kind_def(k: Kind) -> &'static KindDef {
    static DEFS: OnceLock<std::collections::HashMap<String, KindDef>> = OnceLock::new();
    let defs = DEFS.get_or_init(|| {
        serde_json::from_str(include_str!("../../../schema/kinds.json")).expect("schema/kinds.json is valid")
    });
    &defs[k.name()]
}

impl Node {
    pub fn new(kind: Kind, id: String) -> Node {
        let d = kind_def(kind);
        Node {
            id,
            kind,
            title: String::new(),
            do_: String::new(),
            ins: d.ins.clone(),
            outs: d.outs.clone(),
            mode: d.mode,
            rules: vec![],
            cases: vec![],
            value: None,
            ai: (kind == Kind::Ai).then(|| AiCfg { mode: AiMode::TrueFalse, question: String::new(), threshold: Some(0.8) }),
            llm: (kind == Kind::Llm).then(|| LlmCfg { model: String::new(), think: None }),
            image: (kind == Kind::Image).then(ImageCfg::default),
            files: vec![],
            pos: [0.0, 0.0],
        }
    }
    pub fn in_port(&self, id: &str) -> Option<&Port> {
        self.ins.iter().find(|p| p.id == id)
    }
    pub fn out_port(&self, id: &str) -> Option<&Port> {
        self.outs.iter().find(|p| p.id == id)
    }
}

/// Canonical form for matching signal values:
/// true ≡ "ON" ≡ "true", false ≡ "OFF" ≡ "false", strings trimmed and case-insensitive, numbers numerically.
pub fn normalize(v: &Value) -> String {
    match v {
        Value::Bool(true) => "on".into(),
        Value::Bool(false) => "off".into(),
        Value::Number(n) => num(n.as_f64().unwrap_or(0.0)),
        Value::String(s) => {
            let s = s.trim().to_lowercase();
            match s.as_str() {
                "true" | "on" => "on".into(),
                "false" | "off" => "off".into(),
                _ => s.parse::<f64>().map(num).unwrap_or(s),
            }
        }
        Value::Null => String::new(),
        other => other.to_string(),
    }
}

fn num(f: f64) -> String {
    if f.fract() == 0.0 && f.abs() < 1e15 { format!("{}", f as i64) } else { format!("{f}") }
}
