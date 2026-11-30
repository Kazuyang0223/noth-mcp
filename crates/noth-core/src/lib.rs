pub mod model;
pub mod validate;

mod error;
pub use error::NothError;
pub type Result<T> = std::result::Result<T, NothError>;
