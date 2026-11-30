use thiserror::Error;

#[derive(Debug, Error, Clone, PartialEq)]
pub enum NothError {
    #[error("invalid json: {0}")]
    Json(String),
    #[error("not found: {0}")]
    NotFound(String),
    #[error("nodes and edges cannot be deleted; disable them instead")]
    Delete,
    #[error("flow cycle: {0}")]
    Cycle(String),
    #[error("invalid: {0}")]
    Invalid(String),
    #[error("io: {0}")]
    Io(String),
    #[error("project is locked")]
    Lock,
}

impl From<std::io::Error> for NothError {
    fn from(e: std::io::Error) -> Self { NothError::Io(e.to_string()) }
}
impl From<serde_json::Error> for NothError {
    fn from(e: serde_json::Error) -> Self { NothError::Json(e.to_string()) }
}
