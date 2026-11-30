//! The 7 NOTH tools. Kept terse on purpose: every byte here is read by the AI each session.
use noth_core::drift::open_count;
use noth_core::engine::ready;
use noth_core::model::Actor;
use noth_core::ops::{self, PutReq, SetReq};
use noth_core::store::Store;
use noth_core::NothError;
use serde_json::{json, Value};
use std::time::{Duration, Instant};

pub fn list() -> Value {
    let s = |t: &str| json!({ "type": t });
    let obj = |props: Value, req: &[&str]| json!({ "type": "object", "properties": props, "required": req });
    json!([
        { "name": "proj", "description": "Projects. op=ls|new|use",
          "inputSchema": obj(json!({ "op": { "enum": ["ls", "new", "use"] }, "name": s("string") }), &["op"]) },
        { "name": "get", "description": "Graph+ready ids. id=one node. since=seq: events after it",
          "inputSchema": obj(json!({ "id": s("string"), "since": s("integer") }), &[]) },
        { "name": "put", "description": "Add/update. node{ref|id,k:task|branch|and|or,title,body,s,after:[ref|id],mode:user|ai,files,tags,pct} edge{id?,from,to,k:flow|start|stop,on,label}. Never deletes",
          "inputSchema": obj(json!({ "nodes": s("array"), "edges": s("array") }), &[]) },
        { "name": "set", "description": "Update node: id,s:todo|run|done|err|ask|off,result,err,pct,... Batch: items[]",
          "inputSchema": obj(json!({ "id": s("string"), "s": s("string"), "items": s("array") }), &[]) },
        { "name": "start", "description": "Start task node(s) now (->run, unpause). id: string|array",
          "inputSchema": obj(json!({ "id": {} }), &["id"]) },
        { "name": "stop", "description": "Stop task node(s) (pause; run->todo). id: string|array",
          "inputSchema": obj(json!({ "id": {} }), &["id"]) },
        { "name": "pick", "description": "Choose branch output node id(s)",
          "inputSchema": obj(json!({ "id": s("string"), "to": {} }), &["id", "to"]) },
        { "name": "ask", "description": "Ask user (node->orange). wait=sec blocks for answer",
          "inputSchema": obj(json!({ "id": s("string"), "q": s("string"), "wait": s("integer") }), &["id", "q"]) },
        { "name": "commit", "description": "Checkpoint plan; clears drift flags",
          "inputSchema": obj(json!({ "m": s("string") }), &["m"]) }
    ])
}

pub struct Ctx {
    pub store: Store,
    pub project: Option<String>,
}

type R = Result<Value, NothError>;

fn arg_str<'a>(a: &'a Value, k: &str) -> Result<&'a str, NothError> {
    a.get(k).and_then(|v| v.as_str()).ok_or_else(|| NothError::Invalid(format!("missing {k}")))
}

/// Accepts "n1" or ["n1","n2"].
fn ids_of(v: &Value) -> Result<Vec<String>, NothError> {
    match v {
        Value::String(s) => Ok(vec![s.clone()]),
        Value::Array(_) => Ok(serde_json::from_value(v.clone())?),
        _ => Err(NothError::Invalid("id must be a string or array".into())),
    }
}

impl Ctx {
    fn use_project(&mut self, id: String) -> R {
        self.store.meta(&id)?;
        let _ = self.store.set_last_used(&id);
        self.project = Some(id.clone());
        Ok(json!({ "id": id }))
    }

    /// Selected project, auto-creating/selecting "default" if none.
    fn pid(&mut self) -> Result<String, NothError> {
        if let Some(p) = &self.project {
            return Ok(p.clone());
        }
        let id = match self.store.meta("default") {
            Ok(m) => m.id,
            Err(_) => self.store.create("default")?.id,
        };
        self.use_project(id.clone())?;
        Ok(id)
    }

    pub fn call(&mut self, name: &str, a: &Value) -> R {
        match name {
            "proj" => match arg_str(a, "op")? {
                "ls" => Ok(json!(self.store.list()?.into_iter().map(|m| json!({ "id": m.id, "name": m.name })).collect::<Vec<_>>())),
                "new" => {
                    let m = self.store.create(arg_str(a, "name")?)?;
                    self.use_project(m.id)
                }
                "use" => {
                    let want = arg_str(a, "name")?;
                    let id = self.store.list()?.into_iter().find(|m| m.id == want || m.name == want).map(|m| m.id)
                        .ok_or_else(|| NothError::NotFound(want.into()))?;
                    self.use_project(id)
                }
                o => Err(NothError::Invalid(format!("op {o}"))),
            },
            "get" => {
                let p = self.pid()?;
                if let Some(since) = a.get("since").and_then(|v| v.as_u64()) {
                    let ev = self.store.events_since(&p, since)?;
                    let seq = ev.last().map(|e| e.seq).unwrap_or(since);
                    return Ok(json!({ "seq": seq, "ev": ev }));
                }
                let g = self.store.load(&p)?;
                if let Some(id) = a.get("id").and_then(|v| v.as_str()) {
                    return Ok(serde_json::to_value(g.node(id).ok_or_else(|| NothError::NotFound(id.into()))?)?);
                }
                Ok(json!({ "seq": g.seq, "nodes": g.nodes, "edges": g.edges, "ready": ready(&g), "drift": open_count(&g) }))
            }
            "put" => {
                let p = self.pid()?;
                let req: PutReq = serde_json::from_value(a.clone())?;
                let (res, seq) = self.store.mutate(&p, Actor::Ai, |g, ev| ops::put(g, req, Actor::Ai, ev))?;
                Ok(json!({ "map": res.map, "seq": seq }))
            }
            "set" => {
                let p = self.pid()?;
                let ((), seq) = match a.get("items") {
                    Some(v) => {
                        let items: Vec<SetReq> = serde_json::from_value(v.clone())?;
                        self.store.mutate(&p, Actor::Ai, |g, ev| ops::set_batch(g, items, Actor::Ai, ev))?
                    }
                    None => {
                        let r: SetReq = serde_json::from_value(a.clone())?;
                        self.store.mutate(&p, Actor::Ai, |g, ev| ops::set(g, r, Actor::Ai, ev))?
                    }
                };
                Ok(json!({ "seq": seq }))
            }
            "start" | "stop" => {
                let p = self.pid()?;
                let ids = ids_of(&a["id"])?;
                let ((), seq) = self.store.mutate(&p, Actor::Ai, |g, ev| {
                    if name == "start" { ops::start(g, ids, Actor::Ai, ev) } else { ops::stop(g, ids, Actor::Ai, ev) }
                })?;
                Ok(json!({ "seq": seq }))
            }
            "pick" => {
                let p = self.pid()?;
                let id = arg_str(a, "id")?.to_string();
                let to = ids_of(&a["to"])?;
                let ((), seq) = self.store.mutate(&p, Actor::Ai, |g, ev| ops::pick(g, &id, to, Actor::Ai, ev))?;
                Ok(json!({ "seq": seq }))
            }
            "ask" => {
                let p = self.pid()?;
                let id = arg_str(a, "id")?.to_string();
                let q = arg_str(a, "q")?.to_string();
                let ((), seq) = self.store.mutate(&p, Actor::Ai, |g, ev| ops::ask(g, &id, &q, Actor::Ai, ev))?;
                let wait = a.get("wait").and_then(|v| v.as_u64()).unwrap_or(0).min(300);
                if wait == 0 {
                    return Ok(json!({ "seq": seq }));
                }
                let end = Instant::now() + Duration::from_secs(wait);
                while Instant::now() < end {
                    std::thread::sleep(Duration::from_millis(500));
                    let g = self.store.load(&p)?;
                    if let Some(n) = g.node(&id) {
                        if !n.a.is_empty() {
                            return Ok(json!({ "a": n.a }));
                        }
                    }
                }
                Ok(json!({ "a": null, "timeout": true }))
            }
            "commit" => {
                let p = self.pid()?;
                let c = self.store.commit(&p, arg_str(a, "m")?, Actor::Ai)?;
                Ok(json!({ "c": c.c, "seq": c.seq }))
            }
            other => Err(NothError::NotFound(format!("tool {other}"))),
        }
    }
}
