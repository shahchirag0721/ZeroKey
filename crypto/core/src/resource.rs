/// Stable error categories for isolated contracts. They carry no input values.
#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub enum ContractError {
    UnsupportedFormat,
    InvalidEncoding,
    InvalidProfile,
    ScopeMismatch,
    RevisionConflict,
    InputLimit,
    OutputLimit,
    QueueFull,
    Cancelled,
}

pub use crate::generated_policy_v1::BROWSER_QUEUE_LIMIT;

/// Mirrors the browser queue check. Availability of host RAM is evaluated by
/// the host and is outside this deterministic queue contract.
pub fn admit_browser_queue(
    queued: usize,
    active: bool,
    cancelled: bool,
) -> Result<(), ContractError> {
    if cancelled {
        return Err(ContractError::Cancelled);
    }
    if queued >= BROWSER_QUEUE_LIMIT - usize::from(active) {
        return Err(ContractError::QueueFull);
    }
    Ok(())
}
