pub mod edit;
pub mod file;
pub mod how;
pub mod model;
pub mod steps;
pub mod validate;

mod error;
pub use error::NothError;
pub type Result<T> = std::result::Result<T, NothError>;
