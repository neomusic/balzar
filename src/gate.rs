use crate::CommandResult;
use std::sync::{Mutex, MutexGuard, PoisonError};

#[derive(Default)]
struct GateState {
    running: usize,
    closed: bool,
}

/// Keeps an update from ending the app under a running process, and processes from starting under an update.
#[derive(Default)]
pub struct ProcessGate(Mutex<GateState>);

pub struct Running<'a>(&'a ProcessGate);

impl ProcessGate {
    fn state(&self) -> MutexGuard<'_, GateState> {
        self.0.lock().unwrap_or_else(PoisonError::into_inner)
    }

    pub fn enter(&self) -> CommandResult<Running<'_>> {
        let mut state = self.state();
        if state.closed {
            return Err("Balzar is installing an update".into());
        }
        state.running += 1;
        Ok(Running(self))
    }

    /// False, and still open, while anything is running.
    pub fn close(&self) -> bool {
        let mut state = self.state();
        if state.running > 0 || state.closed {
            return false;
        }
        state.closed = true;
        true
    }

    pub fn reopen(&self) {
        self.state().closed = false;
    }
}

impl Drop for Running<'_> {
    fn drop(&mut self) {
        self.0.state().running -= 1;
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn stays_open_while_a_process_runs() {
        let gate = ProcessGate::default();
        let running = gate.enter().unwrap();
        assert!(!gate.close());
        drop(running);
        assert!(gate.close());
    }

    #[test]
    fn lets_nothing_in_once_closed() {
        let gate = ProcessGate::default();
        assert!(gate.close());
        assert!(gate.enter().is_err());
        gate.reopen();
        assert!(gate.enter().is_ok());
    }

    #[test]
    fn a_process_that_fails_leaves_too() {
        let gate = ProcessGate::default();
        let fails = || -> CommandResult<()> {
            let _running = gate.enter()?;
            Err("no such program".into())
        };
        assert!(fails().is_err());
        assert!(gate.close());
    }
}
