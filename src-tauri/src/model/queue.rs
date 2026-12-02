//! First-come, first-served turns: every model question (Decisions, LLM nodes, NOTH Chat) waits here.
use std::sync::{Condvar, Mutex};

#[derive(Default)]
pub struct Queue {
    /// (next ticket to hand out, ticket being served)
    state: Mutex<(u64, u64)>,
    cv: Condvar,
}

pub struct Ticket<'a> {
    q: &'a Queue,
    n: u64,
}

impl Queue {
    /// Wait for our turn. The turn ends when the ticket is dropped.
    pub fn enter(&self) -> Ticket<'_> {
        let mut g = self.state.lock().unwrap();
        let n = g.0;
        g.0 += 1;
        while g.1 != n {
            g = self.cv.wait(g).unwrap();
        }
        Ticket { q: self, n }
    }

    /// How many are waiting behind the one being served.
    pub fn waiting(&self) -> u64 {
        let g = self.state.lock().unwrap();
        g.0.saturating_sub(g.1 + 1)
    }
}

impl Drop for Ticket<'_> {
    fn drop(&mut self) {
        let mut g = self.q.state.lock().unwrap();
        debug_assert_eq!(g.1, self.n);
        g.1 += 1;
        self.q.cv.notify_all();
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::Arc;
    use std::time::Duration;

    #[test]
    fn queue_is_fifo() {
        let q = Arc::new(Queue::default());
        let order = Arc::new(Mutex::new(vec![]));
        let first = q.enter(); // hold the turn while the others line up
        let mut hs = vec![];
        for i in 0..3 {
            let (q, order) = (q.clone(), order.clone());
            hs.push(std::thread::spawn(move || {
                let _t = q.enter();
                order.lock().unwrap().push(i);
            }));
            std::thread::sleep(Duration::from_millis(40)); // line up in order 0,1,2
        }
        assert_eq!(q.waiting(), 3);
        drop(first);
        for h in hs {
            h.join().unwrap();
        }
        assert_eq!(*order.lock().unwrap(), vec![0, 1, 2]);
        assert_eq!(q.waiting(), 0);
    }
}
