use crate::history::Event;
use crate::model::{Actor, Graph};

/// Derived-state and drift processing run after every write (filled in by engine/drift).
pub(crate) fn after_write(_prev: &Graph, _g: &mut Graph, _by: Actor, _last_commit: Option<u64>, _ev: &mut Vec<Event>) {}
