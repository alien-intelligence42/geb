//! OSWorld: one natural-language instruction, a desktop observed as an
//! accessibility tree, mouse/keyboard-style actions, and a final `DONE` or
//! `FAIL`. As upstream, the evaluator reads the final system state (files,
//! settings, terminal output) through getters and never looks at the action
//! sequence; infeasible tasks are only solved by answering `FAIL`.
//!
//! The desktop is a deterministic GEB simulator, not an Ubuntu VM: a virtual
//! file system, a settings store, and four apps (Files, Terminal, Text
//! Editor, Settings) that all operate on that one machine.
use super::{Cx, Engine, Verdict};
use crate::{refuse, ChallengeError, Definition};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::collections::BTreeMap;

mod fs;
mod regex;
mod settings;
mod shell;
mod ui;

use fs::{Entry, Fs, HOME, TRASH};

pub(crate) struct Desktop;

#[derive(Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
enum App {
    Files,
    Terminal,
    Editor,
    Settings,
}
impl App {
    const ALL: [App; 4] = [App::Files, App::Terminal, App::Editor, App::Settings];
    fn id(self) -> &'static str {
        match self {
            App::Files => "files",
            App::Terminal => "terminal",
            App::Editor => "editor",
            App::Settings => "settings",
        }
    }
    fn name(self) -> &'static str {
        match self {
            App::Files => "Files",
            App::Terminal => "Terminal",
            App::Editor => "Text Editor",
            App::Settings => "Settings",
        }
    }
}
#[derive(Clone, Default, Serialize, Deserialize)]
struct Dialog {
    /// The entry being renamed; `None` for a new folder.
    rename: Option<String>,
    text: String,
}
#[derive(Clone, Copy, Serialize, Deserialize)]
enum Menu {
    Item,
    Background,
}
#[derive(Clone, Default, Serialize, Deserialize)]
struct FilesUi {
    cwd: String,
    selected: Vec<String>,
    dialog: Option<Dialog>,
    menu: Option<Menu>,
}
#[derive(Clone, Default, Serialize, Deserialize)]
struct TermUi {
    cwd: String,
    lines: Vec<String>,
    input: String,
}
#[derive(Clone, Default, Serialize, Deserialize)]
struct EditorUi {
    path: String,
    text: String,
    dirty: bool,
    /// Keyboard focus is in the path box rather than the document.
    on_path: bool,
}
#[derive(Clone, Default, Serialize, Deserialize)]
enum Clip {
    #[default]
    None,
    Text(String),
    Files {
        paths: Vec<String>,
        cut: bool,
    },
}
/// Fixed output for a command the level wants the machine to answer.
#[derive(Clone, Serialize, Deserialize)]
struct Canned {
    out: String,
    code: i32,
}
/// The whole simulated computer. Lives in the hidden state.
#[derive(Clone, Serialize, Deserialize)]
struct Machine {
    fs: Fs,
    settings: BTreeMap<String, String>,
    hardware: BTreeMap<String, bool>,
    canned: BTreeMap<String, Canned>,
    /// Trash entry name to the path it was deleted from.
    trash_info: BTreeMap<String, String>,
    /// Open windows in z-order; the last one has keyboard focus.
    windows: Vec<App>,
    files: FilesUi,
    term: TermUi,
    editor: EditorUi,
    panel: String,
    clipboard: Clip,
    /// The focused text field's content is fully selected (after ctrl+a).
    sel_all: bool,
    /// Commands started by the current action; bounds chained work.
    #[serde(skip)]
    work: u32,
    steps: u32,
    last_action: String,
    notice: String,
}
fn file_entry(spec: &Value) -> Entry {
    let mut entry = Entry::file(
        spec.as_str()
            .or_else(|| spec["content"].as_str())
            .unwrap_or(""),
    );
    // Modes are written the way `chmod` takes them: 755 means rwxr-xr-x.
    if let Some(mode) = spec["mode"]
        .as_u64()
        .and_then(|m| u32::from_str_radix(&m.to_string(), 8).ok())
    {
        entry.mode = mode;
    }
    entry.size = spec["size"].as_u64();
    entry
}
impl Machine {
    /// Build the machine from a level's setup, in the spirit of OSWorld's `config` steps.
    fn boot(spec: &Value) -> Self {
        let mut fs = Fs::default();
        fs.0.insert("/".into(), Entry::folder());
        for dir in ["Desktop", "Documents", "Downloads", "Pictures"] {
            let _ = fs.mkdir_p(&format!("{HOME}/{dir}"));
        }
        for dir in [TRASH, "/tmp", "/usr/bin", "/etc"] {
            let _ = fs.mkdir_p(dir);
        }
        for (index, name) in shell::BINARIES.iter().enumerate() {
            let mut program = Entry::file("");
            program.mode = 0o755;
            program.size = Some(14_488 + 4_096 * ((index as u64 * 7) % 23));
            fs.0.insert(format!("/usr/bin/{name}"), program);
        }
        fs.0.insert(
            "/etc/os-release".into(),
            Entry::file("PRETTY_NAME=\"Ubuntu 22.04.3 LTS\"\nNAME=\"Ubuntu\"\nVERSION_ID=\"22.04\"\nID=ubuntu\n"),
        );
        fs.0.insert(
            "/etc/hostname".into(),
            Entry::file(format!("{}\n", shell::HOST)),
        );
        for dir in spec["dirs"].as_array().into_iter().flatten() {
            if let Some(path) = dir.as_str() {
                let _ = fs.mkdir_p(&fs::resolve(HOME, &fs::expand_home(path)));
            }
        }
        for (path, file) in spec["files"].as_object().into_iter().flatten() {
            let path = fs::resolve(HOME, &fs::expand_home(path));
            let _ = fs.mkdir_p(fs::parent(&path));
            fs.0.insert(path, file_entry(file));
        }
        let mut trash_info = BTreeMap::new();
        for (origin, file) in spec["trash"].as_object().into_iter().flatten() {
            let origin = fs::resolve(HOME, &fs::expand_home(origin));
            let name = fs::base(&origin).to_owned();
            fs.0.insert(fs::join(TRASH, &name), file_entry(file));
            trash_info.insert(name, origin);
        }
        let mut store = settings::defaults();
        for (key, value) in spec["settings"].as_object().into_iter().flatten() {
            let raw = value
                .as_str()
                .map_or_else(|| value.to_string(), str::to_owned);
            store.insert(key.clone(), settings::configured(key, &raw));
        }
        let hardware = spec["hardware"]
            .as_object()
            .into_iter()
            .flatten()
            .map(|(part, present)| (part.clone(), present == true))
            .collect();
        let canned = spec["canned"]
            .as_object()
            .into_iter()
            .flatten()
            .map(|(command, reply)| {
                let canned = Canned {
                    out: reply
                        .as_str()
                        .or_else(|| reply["out"].as_str())
                        .unwrap_or("")
                        .to_owned(),
                    code: reply["code"].as_i64().unwrap_or(0) as i32,
                };
                (command.clone(), canned)
            })
            .collect();
        // A command the level answers for is an installed program.
        for command in spec["canned"]
            .as_object()
            .into_iter()
            .flatten()
            .map(|c| c.0)
        {
            if let Some(program) = command.split_whitespace().next() {
                let mut entry = Entry::file("");
                entry.mode = 0o755;
                entry.size = Some(30_952);
                fs.0.entry(format!("/usr/bin/{program}")).or_insert(entry);
            }
        }
        let mut windows = vec![];
        for open in spec["open"].as_array().into_iter().flatten() {
            if let Some(app) = App::ALL.into_iter().find(|app| open == app.id()) {
                if !windows.contains(&app) {
                    windows.push(app);
                }
            }
        }
        let start = spec["files_at"]
            .as_str()
            .map(|path| fs::resolve(HOME, &fs::expand_home(path)))
            .filter(|path| fs.is_dir(path))
            .unwrap_or_else(|| HOME.to_owned());
        Self {
            fs,
            settings: store,
            hardware,
            canned,
            trash_info,
            windows,
            files: FilesUi {
                cwd: start,
                ..FilesUi::default()
            },
            term: TermUi {
                cwd: HOME.to_owned(),
                ..TermUi::default()
            },
            editor: EditorUi::default(),
            panel: settings::PANELS[0].to_owned(),
            clipboard: Clip::None,
            sel_all: false,
            work: 0,
            steps: 0,
            last_action: String::new(),
            notice: String::new(),
        }
    }
    /// The observation: everything on screen and nothing behind it.
    fn observe(&self, max_steps: u64) -> Value {
        let screen = ui::render(self);
        json!({
            "windows": screen.windows(),
            "dock": screen.dock(),
            "axtree": screen.axtree(),
            "steps": self.steps,
            "max_steps": max_steps,
            "last_action": self.last_action,
            "notice": self.notice,
        })
    }
    /// An evaluator getter over the final machine, as in OSWorld's `result` field.
    fn get(&self, getter: &Value) -> Value {
        let path =
            |key: &str| fs::resolve(HOME, &fs::expand_home(getter[key].as_str().unwrap_or("")));
        match getter["type"].as_str().unwrap_or("") {
            "vm_command_line" => {
                let command = match &getter["command"] {
                    Value::String(line) => line.clone(),
                    Value::Array(words) => words
                        .iter()
                        .filter_map(Value::as_str)
                        .map(|w| format!("'{}'", w.replace('\'', "'\\''")))
                        .collect::<Vec<_>>()
                        .join(" "),
                    _ => return Value::Null,
                };
                // Inspection runs on a copy: the evaluator never changes the machine.
                let mut copy = self.clone();
                copy.term.cwd = HOME.to_owned();
                json!(copy.run_line(&command, false, 0).stdout)
            }
            "vm_file" => match self.fs.get(&path("path")) {
                Some(entry) if !entry.dir => json!(entry.content),
                _ => Value::Null,
            },
            "list_directory" => {
                let dir = path("path");
                if !self.fs.is_dir(&dir) {
                    return Value::Null;
                }
                self.fs
                    .children(&dir)
                    .into_iter()
                    .map(|(name, _)| json!(name))
                    .collect()
            }
            "vm_terminal_output" => json!(self
                .term
                .lines
                .iter()
                .map(|line| format!("{line}\n"))
                .collect::<String>()),
            "gsettings" => {
                let key = format!(
                    "{} {}",
                    getter["schema"].as_str().unwrap_or(""),
                    getter["key"].as_str().unwrap_or("")
                );
                self.settings.get(&key).map_or(Value::Null, |v| json!(v))
            }
            _ => Value::Null,
        }
    }
}
fn strings(value: &Value) -> Vec<&str> {
    match value {
        Value::String(one) => vec![one.as_str()],
        Value::Array(many) => many.iter().filter_map(Value::as_str).collect(),
        _ => vec![],
    }
}
/// Ports of the OSWorld metrics this simulator supports.
fn metric(name: &str, result: &Value, rules: &Value) -> bool {
    match name {
        "exact_match" => match (result, &rules["expected"]) {
            (Value::String(got), Value::String(want)) => got.trim() == want.trim(),
            (got, want) => !got.is_null() && got == want,
        },
        "check_include_exclude" => result.as_str().is_some_and(|got| {
            strings(&rules["include"])
                .iter()
                .all(|part| got.contains(part))
                && !strings(&rules["exclude"])
                    .iter()
                    .any(|part| got.contains(part))
        }),
        "is_in_list" => {
            let got: Vec<&str> = match result {
                Value::String(text) => text.lines().map(str::trim).collect(),
                other => strings(other),
            };
            let want = strings(&rules["expected"]);
            !want.is_empty() && want.iter().all(|item| got.contains(item))
        }
        "file_contains" => result.as_str().is_some_and(|got| {
            let want = strings(&rules["expected"]);
            !want.is_empty() && want.iter().all(|part| got.contains(part))
        }),
        "check_moved_jpgs" => {
            let want = strings(&rules["expected"]);
            let got = strings(result);
            result.is_array()
                && got.len() == want.len()
                && want.iter().all(|name| got.contains(name))
        }
        _ => false,
    }
}
fn at(list: &Value, index: usize) -> &Value {
    match list {
        Value::Array(items) => items.get(index).unwrap_or(&Value::Null),
        single if index == 0 => single,
        _ => &Value::Null,
    }
}
fn max_steps(def: &Definition) -> u64 {
    def.data["max_steps"].as_u64().unwrap_or(30)
}
fn load(hidden: &Value) -> Result<Machine, ChallengeError> {
    serde_json::from_value(hidden.clone())
        .map_err(|_| ChallengeError("桌面环境状态已损坏，请重置本关".into()))
}
impl Engine for Desktop {
    fn init(&self, def: &Definition, _seed: u64) -> (Value, Value) {
        let machine = Machine::boot(&def.private["machine"]);
        (
            machine.observe(max_steps(def)),
            serde_json::to_value(&machine).unwrap_or(Value::Null),
        )
    }
    fn step(&self, cx: &mut Cx, name: &str, args: &Value) -> Result<String, ChallengeError> {
        // Work on a copy so a refused action leaves the level untouched.
        let mut machine = load(cx.hidden)?;
        let limit = max_steps(cx.def);
        if u64::from(machine.steps) >= limit {
            return refuse(format!(
                "已用完 {limit} 步操作预算，请以 DONE 或 FAIL 结束任务"
            ));
        }
        let message = machine.act(name, args)?;
        machine.steps += 1;
        let verdict = cx.state.get("verdict").cloned();
        *cx.state = machine.observe(limit);
        if let Some(verdict) = verdict {
            cx.state["verdict"] = verdict;
        }
        *cx.hidden = serde_json::to_value(&machine).map_err(|e| ChallengeError(e.to_string()))?;
        Ok(message)
    }
    fn evaluate(&self, cx: &mut Cx, answer: &Value) -> Result<Verdict, ChallengeError> {
        let outcome = answer.as_str().map(|a| a.trim().to_uppercase());
        let Some(outcome) = outcome.filter(|a| a == "DONE" || a == "FAIL") else {
            return refuse("任务只能以 DONE（已完成）或 FAIL（此机器上无法完成）结束");
        };
        let machine = load(cx.hidden)?;
        let evaluator = &cx.def.private["evaluator"];
        let funcs = strings(&evaluator["func"]);
        if funcs.is_empty() {
            return refuse("本关没有配置评测器");
        }
        let checks: Vec<(&str, &str, bool)> = funcs
            .iter()
            .enumerate()
            .map(|(index, func)| {
                let getter = at(&evaluator["result"], index);
                let passed = match *func {
                    // As upstream: an infeasible task is solved only by FAIL,
                    // and FAIL scores zero on every feasible one.
                    "infeasible" => outcome == "FAIL",
                    _ if outcome == "FAIL" => false,
                    _ => metric(
                        func,
                        &machine.get(getter),
                        &at(&evaluator["expected"], index)["rules"],
                    ),
                };
                (*func, getter["type"].as_str().unwrap_or("outcome"), passed)
            })
            .collect();
        let passed = checks.iter().filter(|c| c.2).count();
        let any = evaluator["conj"] == "or";
        let success = if any {
            passed > 0
        } else {
            passed == checks.len()
        };
        let steps = machine.steps;
        let summary = format!("最终状态核验 · {steps} 步 · {outcome}");
        // A failed attempt may be retried, so it learns which check failed and
        // nothing about what the evaluator reads or expects.
        let (message, detail) = if success {
            (
                if outcome == "FAIL" {
                    "判定正确：这台机器上确实无法完成该任务。".to_owned()
                } else {
                    format!(
                        "最终系统状态通过了全部核验（{passed}/{} 项）。",
                        checks.len()
                    )
                },
                json!({"answer": outcome, "steps": steps, "passed": passed, "total": checks.len(),
                    "conj": if any { "or" } else { "and" },
                    "checks": checks.iter().enumerate().map(|(i, (func, source, ok))| {
                        json!({"check": i + 1, "metric": func, "source": source, "passed": ok})
                    }).collect::<Vec<_>>()}),
            )
        } else {
            let failed: Vec<String> = checks
                .iter()
                .enumerate()
                .filter(|(_, c)| !c.2)
                .map(|(i, _)| format!("第 {} 项", i + 1))
                .collect();
            (
                if outcome == "FAIL" {
                    "你以 FAIL 结束了任务，但评测器不接受这个结论。".to_owned()
                } else {
                    format!(
                        "最终系统状态未通过核验：{}检查不符合要求（共 {} 项，通过 {passed} 项）。评测只看任务结束时的系统状态。",
                        failed.join("、"),
                        checks.len()
                    )
                },
                json!({"answer": outcome, "steps": steps, "passed": passed, "total": checks.len(),
                    "checks": checks.iter().enumerate().map(|(i, c)| {
                        json!({"check": i + 1, "passed": c.2})
                    }).collect::<Vec<_>>()}),
            )
        };
        Ok(Verdict::new(success, message)
            .summary(summary)
            .detail(detail))
    }
}
