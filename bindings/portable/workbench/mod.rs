// One transport for the native comparison consumer, Node-API and browser WASM.
#[path = "../equality.rs"]
mod equality;
#[allow(dead_code, unused_imports)]
#[path = "../metamodel/mod.rs"]
mod metamodel;
mod scene;

use equality::same;
use metamodel::{
    assessment, read_argument as read, sessions,
    wire::{Read, Wire, invalid},
};
use modeling_core::*;
use modeling_metamodel::*;
use modeling_workbench::{projection::*, *};
use serde_json::{Value, json};

const REQUIRE_LOSSLESS_PROJECTION: bool = true;
#[derive(Debug)]
enum Problem {
    Invalid(String),
    Refused(Value),
}
#[allow(dead_code)]
enum Outcome {
    Returned(Value),
}

fn runtime() -> Value {
    json!({"contract":CONTRACT_VERSION,"workbench":"0.0.1","core":"0.0.2","metamodel":"0.1.4"})
}

fn definitions(items: Vec<Diagnostic>) -> Problem {
    let details: Vec<_> = items
        .iter()
        .map(|d| json!({"code":d.code,"path":d.path,"message":d.message}))
        .collect();
    Problem::Refused(json!({"code":"definitions","diagnostics":details}))
}

fn capabilities(c: Capabilities) -> Value {
    json!({"semantic":c.semantic,"views":c.views})
}

fn execute(input: &Value) -> Read<Value> {
    let trusted = &input["context"];
    if !same(&trusted["runtime"], &runtime()) {
        return Err(Problem::Refused(json!({"code":"runtime-mismatch"})));
    }
    let ctx = assessment::Context::read(trusted)?;
    let assessment = ctx.assessment();
    let defaults: Vec<DefaultRule> = read(&trusted["defaultRules"])?;
    let profile = compose_modeling_profile(&read(&trusted["profile"])?, assessment.packs)
        .map_err(definitions)?;
    let caps = &trusted["capabilities"];
    let workbench = Workbench {
        model: &read(&trusted["modelId"])?,
        profile: &profile,
        context: SessionContext {
            assessment: &assessment,
            default_rules: &defaults,
            external_evidence: ctx.evidence.as_ref(),
        },
        capabilities: Capabilities {
            semantic: read(&caps["semantic"])?,
            views: read(&caps["views"])?,
        },
        history: trusted
            .get("history")
            .map(read)
            .transpose()?
            .unwrap_or_default(),
    };
    let raw = &input["session"];
    let session: DocumentSession<Value> = read(raw)?;
    let refusal = |error| {
        Problem::Refused(match error {
            Refusal::WrongModel => json!({"code":"wrong-model"}),
            Refusal::ProfileMismatch => json!({"code":"profile-mismatch"}),
            Refusal::Definitions(d) => return definitions(d),
            Refusal::Checkpoint(a) => {
                json!({"code":"checkpoint","assessment":assessment::render(*a,&session.checkpoint.snapshot.extensions)})
            }
            Refusal::History(d) => {
                json!({"code":"history","diagnostics":d.iter().map(sessions::diagnostic).collect::<Vec<_>>()})
            }
            Refusal::MissingTarget => json!({"code":"missing-target"}),
            Refusal::UnsupportedTarget => json!({"code":"unsupported-target"}),
            Refusal::Unavailable(c) => json!({"code":"unavailable","required":capabilities(c)}),
            Refusal::ReceiptMissing => json!({"code":"receipt-missing"}),
            Refusal::ReceiptConflict => json!({"code":"receipt-conflict"}),
        })
    };
    let r = &input["request"];
    let command = &r["command"];
    if r["kind"] == "reconcile" {
        workbench
            .reconcile(&read(command)?, &session)
            .map_err(refusal)?;
        return Ok(session.checkpoint.snapshot.model.revision.write());
    }
    let author = workbench.open(&session).map_err(refusal)?;
    Ok(match r["kind"].as_str() {
        Some("project") => {
            let descriptor = r.get("presentation").map(scene::presentation).transpose()?;
            scene::render(
                &author.project(descriptor.as_ref()).map_err(scene::error)?,
                trusted,
            )?
        }
        Some("rename") => author
            .rename(&read(&r["target"])?, read(&r["value"])?)
            .map_err(refusal)?
            .write(),
        Some("place") => author
            .place(&read(&r["target"])?, read(&r["bounds"])?)
            .map_err(refusal)?
            .write(),
        Some("property") => {
            let scene = author.project(None).map_err(scene::error)?;
            let fields = scene.inspector(&read(&r["target"])?).map_err(refusal)?;
            fields
                .iter()
                .find(|f| f.definition.id == r["property"])
                .ok_or_else(|| refusal(Refusal::MissingTarget))?
                .edit(read(&r["value"])?)
                .map_err(refusal)?
                .write()
        }
        Some("inspect") => {
            let action = author.inspect(&read(&r["intent"])?).map_err(refusal)?;
            let deletions: Vec<_> = action.deletions.iter().map(|(index, d)| {
                let coverage = match d.coverage {
                    DeletionCoverage::Complete => "complete",
                    DeletionCoverage::Partial => "partial",
                    DeletionCoverage::NotApplicable => "not-applicable",
                };
                json!({"operationIndex":index,"coverage":coverage,"dependents":d.dependents.write()})
            }).collect();
            json!({"required":capabilities(action.required),"available":action.available,"deletions":deletions})
        }
        Some("command") => author
            .command(
                read(&r["id"])?,
                read(&r["actor"])?,
                read(&r["source"])?,
                read(&r["nextRevision"])?,
                read(&r["intent"])?,
            )
            .write(),
        Some("prepare") => {
            let submitted = read(command)?;
            let result = author.prepare(&submitted).map_err(refusal)?;
            sessions::prepared(result, &session, raw, &submitted, command)?
        }
        _ => return Err(invalid("unknown workbench request")),
    })
}

fn dispatch(input: &str) -> String {
    let result = serde_json::from_str::<Value>(input)
        .map_err(|e| invalid(e.to_string()))
        .and_then(|v| {
            if v == "runtime" {
                Ok(runtime())
            } else {
                execute(&v)
            }
        });
    match result {
        Ok(value) => json!({"ok":true,"value":value}),
        Err(Problem::Refused(error)) => json!({"ok":false,"error":error}),
        Err(Problem::Invalid(message)) => {
            json!({"ok":false,"error":{"code":"invalid-input","message":message}})
        }
    }
    .to_string()
}
