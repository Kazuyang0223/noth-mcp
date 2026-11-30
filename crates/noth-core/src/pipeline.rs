use crate::history::Event;
use crate::model::{Actor, Graph};

/// Derived-state and drift processing run after every write.
pub(crate) fn after_write(prev: &Graph, g: &mut Graph, _by: Actor, _last_commit: Option<u64>, ev: &mut Vec<Event>) {
    crate::engine::settle(prev, g, ev);
}
