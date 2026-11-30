use crate::model::{Actor, Graph};
use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};

/// One line of `log.jsonl`.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Event {
    pub seq: u64,
    pub ts: DateTime<Utc>,
    pub by: Actor,
    pub op: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub id: Option<String>,
    #[serde(default, skip_serializing_if = "serde_json::Value::is_null")]
    pub v: serde_json::Value,
}

impl Event {
    /// New event; `seq` is assigned by the store when written.
    pub fn new(by: Actor, op: &str, id: Option<&str>, v: serde_json::Value) -> Self {
        Event { seq: 0, ts: Utc::now(), by, op: op.into(), id: id.map(Into::into), v }
    }
}

/// Named checkpoint.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Commit {
    pub c: u32,
    pub seq: u64,
    pub m: String,
    pub by: Actor,
    pub ts: DateTime<Utc>,
}

pub fn replay(_events: &[Event], _upto: u64) -> crate::Result<Graph> {
    Err(crate::NothError::Invalid("replay not implemented".into()))
}
