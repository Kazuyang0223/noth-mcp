//! The 4 NOTH tools. Kept terse on purpose: every byte here is read by the AI each session.
use noth_core::edit::{del, put, PutReq};
use noth_core::check::check;
use noth_core::file::{self, home, load, mutate, new_untitled, save, set_current, state};
use noth_core::live::{read_live, send_request, wait_reply, Live};
use std::time::Duration;
use noth_core::model::Workflow;
use noth_core::steps::steps;
use noth_core::NothError;
use serde_json::{json, Value};
use std::path::PathBuf;

pub fn list() -> Value {
    let s = |t: &str| json!({ "type": t });
    let obj = |props: Value, req: &[&str]| json!({ "type": "object", "properties": props, "required": req });
    json!([
        { "name": "file", "description": "Workflow file. op=cur|open|new|recent. Default target: the file open in NOTH",
          "inputSchema": obj(json!({ "op": { "enum": ["cur", "open", "new", "recent"] }, "path": s("string"), "name": s("string") }), &["op"]) },
        { "name": "get", "description": "What NOTH shows now (unsaved edits + selection), else the file. id=one node+its edges. as=\"steps\": numbered reading + how to follow. as=\"check\": likely mistakes",
          "inputSchema": obj(json!({ "id": s("string"), "as": { "enum": ["steps", "check"] } }), &[]) },
        { "name": "put", "description": "Add/update (applied to the NOTH screen as an unsaved, undoable edit when it is open). node{id|ref,kind:task|decision|ai|llm|image|output|and|or|not|xor|nor|nand|xnor|gate|emit|pulse|memory|run|stop,title,do,mode:all|match,in[],out[]{id,type:sig|bool,name,when[],value,means},rules[]{when[],out,send},cases[],value,ai{mode:truefalse|choice,question,threshold},llm{model,think},image{model,ratio:1:1|4:3|3:4|3:2|2:3|16:9|9:16|21:9,quality:720p|1080p|2k|4k,count:1-4,format:png|jpg|webp,jpeg_quality,seed,negative,use_ref,strength},files[] (run only),after:[ref|id]} (output = show the value to the user; llm = local-model work, do = its instructions) (ai truefalse outs: true,false; choice outs: o1..o10, name=option, means=choose when) edge{id?,from:[node|ref,port],to:[node|ref,port],color} frame{id|ref,name,note,nodes:[ref|id]} (frame = named group, e.g. Frontend)",
          "inputSchema": obj(json!({ "nodes": s("array"), "edges": s("array"), "frames": s("array") }), &[]) },
        { "name": "del", "description": "Delete nodes, edges, frames or ports (\"node.port\"); attached edges go too",
          "inputSchema": obj(json!({ "ids": {} }), &["ids"]) }
    ])
}

pub struct Ctx {
    pub home: PathBuf,
    /// Set by `file open|new`; otherwise follow whatever NOTH has open.
    pub path: Option<PathBuf>,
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
        _ => Err(NothError::Invalid("ids must be a string or array".into())),
    }
}

/// The workflow without display-only fields (pos, color, via) and without the fixed how-to text.
fn lean(w: &Workflow) -> Value {
    let mut v = serde_json::to_value(w).unwrap_or(Value::Null);
    if let Some(o) = v.as_object_mut() {
        o.remove("howToFollow");
        for n in o.get_mut("nodes").and_then(|x| x.as_array_mut()).into_iter().flatten() {
            n.as_object_mut().map(|n| n.remove("pos"));
        }
        for f in o.get_mut("frames").and_then(|x| x.as_array_mut()).into_iter().flatten() {
            if let Some(f) = f.as_object_mut() {
                for k in ["pos", "size", "color"] {
                    f.remove(k);
                }
            }
        }
        for e in o.get_mut("edges").and_then(|x| x.as_array_mut()).into_iter().flatten() {
            if let Some(e) = e.as_object_mut() {
                e.remove("color");
                e.remove("via");
            }
        }
    }
    v
}

impl Ctx {
    pub fn new() -> Ctx {
        Ctx { home: home(), path: None }
    }

    fn target(&mut self) -> Result<PathBuf, NothError> {
        if let Some(p) = &self.path {
            return Ok(p.clone());
        }
        if let Some(p) = state(&self.home).current.filter(|p| p.is_file()) {
            return Ok(p);
        }
        let p = new_untitled(&self.home)?;
        set_current(&self.home, &p)?;
        Ok(p)
    }

    /// What NOTH is showing, when it is open on the file we target (or we have not picked another file).
    fn screen(&self) -> Option<Live> {
        let l = read_live(&self.home).filter(|l| l.fresh())?;
        match &self.path {
            Some(p) if !p.to_string_lossy().eq_ignore_ascii_case(&l.path) => None,
            _ => Some(l),
        }
    }

    /// Send an edit to the NOTH screen and wait for its answer.
    fn to_screen(&self, op: &str, args: &Value) -> R {
        let id = send_request(&self.home, op, args.clone())?;
        wait_reply(&self.home, &id, Duration::from_secs(8))
    }

    pub fn call(&mut self, name: &str, a: &Value) -> R {
        match name {
            "file" => self.file(a),
            "get" => {
                let live = self.screen();
                let w = match &live {
                    Some(l) => l.wf.clone(),
                    None => load(&self.target()?)?,
                };
                let source = if live.is_some() { "screen" } else { "file" };
                match a.get("as").and_then(|v| v.as_str()) {
                    Some("steps") => return Ok(json!({ "steps": steps(&w), "how": noth_core::how::HOW_TO_FOLLOW, "source": source })),
                    Some("check") => {
                        let issues = check(&w);
                        return Ok(json!({ "issues": issues, "ok": issues.iter().all(|i| i.level != "error"), "source": source }));
                    }
                    _ => {}
                }
                if let Some(id) = a.get("id").and_then(|v| v.as_str()) {
                    let n = w.node(id).ok_or_else(|| NothError::NotFound(format!("node {id}")))?;
                    let mut nv = serde_json::to_value(n)?;
                    nv.as_object_mut().map(|o| o.remove("pos"));
                    let edges: Vec<Value> = w
                        .edges
                        .iter()
                        .filter(|e| e.from.0 == id || e.to.0 == id)
                        .map(|e| json!({ "id": e.id, "from": e.from, "to": e.to, "type": e.ty }))
                        .collect();
                    return Ok(json!({ "node": nv, "edges": edges }));
                }
                let mut v = lean(&w);
                if let (Some(l), Some(o)) = (&live, v.as_object_mut()) {
                    o.insert("screen".into(), json!({ "path": l.path, "unsaved": l.dirty, "selected": l.selected }));
                }
                Ok(v)
            }
            "put" => {
                let req: PutReq = serde_json::from_value(a.clone())?; // reject bad input before anything is sent
                if self.screen().is_some() {
                    return self.to_screen("put", a);
                }
                let p = self.target()?;
                let ids = mutate(&p, |w| put(w, req))?;
                Ok(json!({ "ids": ids }))
            }
            "del" => {
                let ids = ids_of(a.get("ids").unwrap_or(&Value::Null))?;
                if self.screen().is_some() {
                    return self.to_screen("del", &json!({ "ids": ids }));
                }
                let p = self.target()?;
                let removed = mutate(&p, |w| del(w, &ids))?;
                Ok(json!({ "removed": removed }))
            }
            _ => Err(NothError::Invalid(format!("unknown tool {name}"))),
        }
    }

    fn file(&mut self, a: &Value) -> R {
        match arg_str(a, "op")? {
            "cur" => {
                if let Some(l) = self.screen() {
                    return Ok(json!({ "path": l.path, "name": l.wf.name, "open_in_noth": true, "unsaved": l.dirty }));
                }
                let p = self.target()?;
                let w = load(&p)?;
                Ok(json!({ "path": p, "name": w.name, "open_in_noth": false }))
            }
            "recent" => Ok(json!(state(&self.home).recent)),
            "open" => {
                let p = PathBuf::from(arg_str(a, "path")?);
                let w = load(&p)?;
                set_current(&self.home, &p)?;
                self.path = Some(p.clone());
                Ok(json!({ "path": p, "name": w.name, "nodes": w.nodes.len() }))
            }
            "new" => {
                let p = match a.get("path").and_then(|v| v.as_str()) {
                    Some(s) => {
                        let p = PathBuf::from(s);
                        if p.exists() {
                            return Err(NothError::Invalid(format!("{s} already exists; use op=open")));
                        }
                        let name = a.get("name").and_then(|v| v.as_str()).map(String::from).unwrap_or_else(|| {
                            p.file_stem().map(|s| s.to_string_lossy().into_owned()).unwrap_or_else(|| "Workflow".into())
                        });
                        save(&p, &mut Workflow::empty(&name))?;
                        p
                    }
                    None => {
                        let p = new_untitled(&self.home)?;
                        if let Some(n) = a.get("name").and_then(|v| v.as_str()) {
                            let mut w = load(&p)?;
                            w.name = n.into();
                            save(&p, &mut w)?;
                        }
                        p
                    }
                };
                set_current(&self.home, &p)?;
                self.path = Some(p.clone());
                Ok(json!({ "path": p, "untitled": file::is_untitled(&self.home, &p) }))
            }
            op => Err(NothError::Invalid(format!("unknown op {op}"))),
        }
    }
}
