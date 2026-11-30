pub mod drift;
pub mod engine;
pub mod history;
pub mod model;
pub mod ops;
pub mod store;
pub mod validate;

mod error;
mod pipeline;
pub use error::NothError;
pub type Result<T> = std::result::Result<T, NothError>;
