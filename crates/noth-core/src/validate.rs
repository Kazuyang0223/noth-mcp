use crate::model::Graph;
use crate::{NothError, Result};

/// Strictly parse a graph JSON document. Unknown fields and non-JSON input are errors.
pub fn parse_graph(s: &str) -> Result<Graph> {
    serde_json::from_str(s).map_err(|e| NothError::Json(e.to_string()))
}
