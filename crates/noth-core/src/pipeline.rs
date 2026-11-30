use crate::history::Event;
use crate::model::{Actor, Graph};

/// Run after every write: drift flags on the op's own changes, then derived state.
pub(crate) fn after_write(prev: &Graph, g: &mut Graph, by: Actor, last_commit: Option<u64>, ev: &mut Vec<Event>) {
    crate::drift::check(prev, g, by, last_commit, ev);
    crate::engine::settle(prev, g, ev);
}
