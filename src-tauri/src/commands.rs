//! Tauri commands: thin wrappers over noth-core. Every UI write is attributed to `user`.
use noth_core::drift::open_count;
use noth_core::engine::ready;
use noth_core::history::{diff, replay, Commit, Diff, Event};
use noth_core::model::{Actor, Graph};
use noth_core::ops::{self, PutReq, PutRes, SetReq};
use noth_core::store::{ProjectMeta, Store};
use serde::Serialize;
use tauri::State;

type R<T> = Result<T, String>;
fn e<E: std::fmt::Display>(x: E) -> String {
    x.to_string()
}

#[derive(Serialize)]
pub struct GraphView {
    graph: Graph,
    ready: Vec<String>,
    drift: usize,
    commits: Vec<Commit>,
    #[serde(skip_serializing_if = "Option::is_none")]
    diff: Option<Diff>,
}

fn view(s: &Store, id: &str, g: Graph, d: Option<Diff>) -> R<GraphView> {
    Ok(GraphView {
        ready: ready(&g).into_iter().collect(),
        drift: open_count(&g),
        commits: s.commits(id).map_err(e)?,
        graph: g,
        diff: d,
    })
}

#[tauri::command]
pub fn list_projects(s: State<Store>) -> R<Vec<ProjectMeta>> {
    s.list().map_err(e)
}

#[tauri::command]
pub fn create_project(s: State<Store>, name: String) -> R<ProjectMeta> {
    s.create(&name).map_err(e)
}

#[tauri::command]
pub fn load(s: State<Store>, id: String) -> R<GraphView> {
    let g = s.load(&id).map_err(e)?;
    view(&s, &id, g, None)
}

#[tauri::command]
pub fn put(s: State<Store>, id: String, req: PutReq) -> R<PutRes> {
    s.mutate(&id, Actor::User, |g, ev| ops::put(g, req, Actor::User, ev)).map(|r| r.0).map_err(e)
}

#[tauri::command]
pub fn set(s: State<Store>, id: String, req: SetReq) -> R<()> {
    s.mutate(&id, Actor::User, |g, ev| ops::set(g, req, Actor::User, ev)).map(|_| ()).map_err(e)
}

#[tauri::command]
pub fn pick(s: State<Store>, id: String, node: String, to: Vec<String>) -> R<()> {
    s.mutate(&id, Actor::User, |g, ev| ops::pick(g, &node, to, Actor::User, ev)).map(|_| ()).map_err(e)
}

#[tauri::command]
pub fn answer(s: State<Store>, id: String, node: String, a: String) -> R<()> {
    s.mutate(&id, Actor::User, |g, ev| ops::answer(g, &node, &a, Actor::User, ev)).map(|_| ()).map_err(e)
}

#[tauri::command]
pub fn commit(s: State<Store>, id: String, m: String) -> R<Commit> {
    s.commit(&id, &m, Actor::User).map_err(e)
}

#[tauri::command]
pub fn history(s: State<Store>, id: String) -> R<Vec<Event>> {
    s.events_since(&id, 0).map_err(e)
}

/// Read-only graph as of `seq`, with a diff against the live graph.
#[tauri::command]
pub fn graph_at(s: State<Store>, id: String, seq: u64) -> R<GraphView> {
    let ev = s.events_since(&id, 0).map_err(e)?;
    let old = replay(&ev, seq).map_err(e)?;
    let now = s.load(&id).map_err(e)?;
    let d = diff(&old, &now);
    view(&s, &id, old, Some(d))
}

#[tauri::command]
pub fn export(s: State<Store>, id: String, path: String) -> R<()> {
    std::fs::write(path, s.export(&id).map_err(e)?).map_err(e)
}

#[tauri::command]
pub fn import(s: State<Store>, path: String) -> R<ProjectMeta> {
    let text = std::fs::read_to_string(&path).map_err(|_| "file is not readable UTF-8 JSON".to_string())?;
    s.import(&text).map_err(e)
}

/// Path of the bundled MCP server (installed next to NOTH.exe).
#[tauri::command]
pub fn mcp_path() -> R<String> {
    let exe = std::env::current_exe().map_err(e)?;
    let name = if cfg!(windows) { "noth-mcp.exe" } else { "noth-mcp" };
    Ok(exe.parent().unwrap().join(name).to_string_lossy().into_owned())
}
