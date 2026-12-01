//! The desktop's windows: rendering to an accessibility tree, and the pointer,
//! keyboard and widget actions that operate them.
use super::super::text;
use super::fs::{self, HOME, TRASH};
use super::settings::{self, Kind, CONTROLS, PANELS};
use super::shell;
use super::{App, Clip, Dialog, Machine, Menu};
use crate::{refuse, ChallengeError};
use serde_json::{json, Value};

/// File rows shown before the list is cut off.
const MAX_ROWS: usize = 30;
/// Largest document the Text Editor holds, in characters.
pub(super) const MAX_DOC: usize = 2000;
/// Scrollback characters visible in the terminal node.
const TERM_VIEW: usize = 2000;
/// Longest value printed on one line of the text tree.
const TREE_VALUE: usize = 500;
/// Scrollback lines the terminal keeps.
const SCROLLBACK: usize = 60;

#[derive(Clone, Copy, PartialEq)]
pub(super) enum FAct {
    NewFolder,
    Rename,
    Copy,
    Cut,
    Paste,
    Trash,
    Restore,
    EmptyTrash,
    Open,
}
/// What a node does when it is acted on.
#[derive(Clone, PartialEq)]
pub(super) enum Bind {
    None,
    Dock(App),
    Close(App),
    Go(String),
    Up,
    Entry(String),
    List,
    Act(FAct),
    DialogText,
    DialogOk,
    DialogCancel,
    Term,
    EditorPath,
    EditorDoc,
    EditorSave,
    EditorNew,
    Panel(String),
    Setting(usize),
    Favorite(String),
}
/// A text field that can receive typing.
#[derive(Clone, Copy, PartialEq)]
pub(super) enum Field {
    Dialog,
    Term,
    EditorPath,
    EditorDoc,
}
pub(super) struct N {
    id: u32,
    role: &'static str,
    name: String,
    value: Option<String>,
    checked: Option<bool>,
    options: Vec<String>,
    selected: Option<bool>,
    disabled: bool,
    multiline: bool,
    kids: Vec<N>,
    bind: Bind,
}
fn n(role: &'static str, name: impl Into<String>) -> N {
    N {
        id: 0,
        role,
        name: name.into(),
        value: None,
        checked: None,
        options: vec![],
        selected: None,
        disabled: false,
        multiline: false,
        kids: vec![],
        bind: Bind::None,
    }
}
impl N {
    fn bind(mut self, bind: Bind) -> Self {
        self.bind = bind;
        self
    }
    fn val(mut self, value: impl Into<String>) -> Self {
        self.value = Some(value.into());
        self
    }
    fn check(mut self, checked: bool) -> Self {
        self.checked = Some(checked);
        self
    }
    fn sel(mut self, selected: bool) -> Self {
        self.selected = Some(selected);
        self
    }
    fn off(mut self, disabled: bool) -> Self {
        self.disabled = disabled;
        self
    }
    fn kids(mut self, kids: Vec<N>) -> Self {
        self.kids = kids;
        self
    }
    fn json(&self) -> Value {
        let mut v = json!({"id": self.id, "role": self.role, "name": self.name});
        if let Some(value) = &self.value {
            v["value"] = json!(value);
        }
        if let Some(checked) = self.checked {
            v["checked"] = json!(checked);
        }
        if !self.options.is_empty() {
            v["options"] = json!(self.options);
        }
        if let Some(selected) = self.selected {
            v["selected"] = json!(selected);
        }
        if self.disabled {
            v["disabled"] = json!(true);
        }
        if self.multiline {
            v["multiline"] = json!(true);
        }
        if !self.kids.is_empty() {
            v["children"] = self.kids.iter().map(N::json).collect();
        }
        v
    }
    fn line(&self, depth: usize, out: &mut String) {
        out.push_str(&"\t".repeat(depth));
        out.push_str(&format!("[{}] {} '{}'", self.id, self.role, self.name));
        if let Some(value) = &self.value {
            let flat = value.replace('\n', "\\n");
            let count = flat.chars().count();
            let shown: String = if count <= TREE_VALUE {
                flat
            } else if self.role == "terminal" {
                format!(
                    "…{}",
                    flat.chars().skip(count - TREE_VALUE).collect::<String>()
                )
            } else {
                format!("{}…", flat.chars().take(TREE_VALUE).collect::<String>())
            };
            out.push_str(&format!(" value: '{shown}'"));
        }
        if let Some(checked) = self.checked {
            out.push_str(&format!(" checked: {checked}"));
        }
        if self.selected == Some(true) {
            out.push_str(" selected: true");
        }
        if self.disabled {
            out.push_str(" disabled: true");
        }
        if self.multiline {
            out.push_str(" multiline: true");
        }
        if !self.options.is_empty() {
            out.push_str(&format!(" options: [{}]", self.options.join(" | ")));
        }
        out.push('\n');
        for kid in &self.kids {
            kid.line(depth + 1, out);
        }
    }
    fn find(&self, id: u32) -> Option<&N> {
        if self.id == id {
            return Some(self);
        }
        self.kids.iter().find_map(|kid| kid.find(id))
    }
}
struct Win {
    app: App,
    title: String,
    focused: bool,
    nodes: Vec<N>,
}
pub(super) struct Screen {
    dock: Vec<(App, bool, u32)>,
    wins: Vec<Win>,
}
/// The node an action addressed, detached from the screen it was found on.
struct Hit {
    app: Option<App>,
    role: &'static str,
    name: String,
    bind: Bind,
    disabled: bool,
}
impl Screen {
    pub(super) fn windows(&self) -> Value {
        self.wins
            .iter()
            .map(|w| {
                json!({"id": w.app.id(), "title": w.title, "focused": w.focused,
                    "nodes": w.nodes.iter().map(N::json).collect::<Vec<_>>()})
            })
            .collect()
    }
    pub(super) fn dock(&self) -> Value {
        self.dock
            .iter()
            .map(|(app, open, id)| json!({"app": app.id(), "name": app.name(), "open": open, "id": id}))
            .collect()
    }
    pub(super) fn axtree(&self) -> String {
        let mut out = String::from("toolbar 'Dock'\n");
        for (app, open, id) in &self.dock {
            out.push_str(&format!("\t[{id}] button '{}' open: {open}\n", app.name()));
        }
        for w in &self.wins {
            out.push_str(&format!("window '{}' focused: {}\n", w.title, w.focused));
            for node in &w.nodes {
                node.line(1, &mut out);
            }
        }
        out
    }
    fn hit(&self, id: u32) -> Option<Hit> {
        if let Some((app, _, _)) = self.dock.iter().find(|d| d.2 == id) {
            return Some(Hit {
                app: None,
                role: "button",
                name: app.name().to_owned(),
                bind: Bind::Dock(*app),
                disabled: false,
            });
        }
        self.wins.iter().find_map(|w| {
            w.nodes
                .iter()
                .find_map(|node| node.find(id))
                .map(|node| Hit {
                    app: Some(w.app),
                    role: node.role,
                    name: node.name.clone(),
                    bind: node.bind.clone(),
                    disabled: node.disabled,
                })
        })
    }
}
fn number(nodes: &mut [N], next: &mut u32) {
    for node in nodes {
        *next += 1;
        node.id = *next;
        number(&mut node.kids, next);
    }
}
pub(super) fn render(m: &Machine) -> Screen {
    let mut next = 0;
    let dock = App::ALL
        .iter()
        .map(|app| {
            next += 1;
            (*app, m.windows.contains(app), next)
        })
        .collect();
    let mut wins = vec![];
    for app in &m.windows {
        let (title, mut nodes) = match app {
            App::Files => files_window(m),
            App::Terminal => terminal_window(m),
            App::Editor => editor_window(m),
            App::Settings => settings_window(m),
        };
        nodes.insert(0, n("button", "Close").bind(Bind::Close(*app)));
        number(&mut nodes, &mut next);
        wins.push(Win {
            app: *app,
            title,
            focused: m.top() == Some(*app),
            nodes,
        });
    }
    Screen { dock, wins }
}
fn extension(name: &str) -> String {
    // Rotated logs (`backup.log.1`) keep the kind of the file they came from.
    let name = name
        .trim_end_matches(|c: char| c.is_ascii_digit())
        .trim_end_matches('.');
    match name.rsplit_once('.') {
        Some((stem, ext)) if !stem.is_empty() => ext.to_lowercase(),
        _ => String::new(),
    }
}
fn kind_of(name: &str) -> &'static str {
    match extension(name).as_str() {
        "jpg" | "jpeg" => "JPEG image",
        "png" => "PNG image",
        "webp" => "WebP image",
        "gif" => "GIF image",
        "pdf" => "PDF document",
        "zip" | "gz" | "tar" => "archive",
        "mp3" | "wav" => "audio",
        "mp4" | "mkv" => "video",
        "txt" => "text",
        "md" => "Markdown text",
        "log" => "log",
        "sh" => "shell script",
        "py" => "Python script",
        "json" | "conf" | "ini" | "cfg" | "yaml" | "yml" => "configuration",
        "csv" => "CSV table",
        _ => "file",
    }
}
fn binary(name: &str) -> bool {
    matches!(
        kind_of(name),
        "JPEG image"
            | "PNG image"
            | "WebP image"
            | "GIF image"
            | "PDF document"
            | "archive"
            | "audio"
            | "video"
    )
}
fn human(size: u64) -> String {
    match size {
        0..=999 => format!("{size} B"),
        1_000..=999_999 => format!("{:.1} kB", size as f64 / 1e3),
        _ => format!("{:.1} MB", size as f64 / 1e6),
    }
}
fn files_window(m: &Machine) -> (String, Vec<N>) {
    let f = &m.files;
    let in_trash = f.cwd == TRASH;
    let rows = m.listing();
    let one = f.selected.len() == 1;
    let any = !f.selected.is_empty();
    let locked = !fs::writable(&f.cwd);
    let act = |label: &str, act: FAct, disabled: bool| {
        n("button", label).bind(Bind::Act(act)).off(disabled)
    };
    let mut tools = vec![n("button", "Up")
        .bind(Bind::Up)
        .off(in_trash || f.cwd == "/")];
    if in_trash {
        tools.push(act("Restore", FAct::Restore, !any));
        tools.push(act("Empty Trash", FAct::EmptyTrash, rows.is_empty()));
    } else {
        tools.push(act("New Folder", FAct::NewFolder, locked));
        tools.push(act("Rename", FAct::Rename, !one || locked));
        tools.push(act("Copy", FAct::Copy, !any));
        tools.push(act("Cut", FAct::Cut, !any || locked));
        tools.push(act(
            "Paste",
            FAct::Paste,
            locked || !matches!(m.clipboard, Clip::Files { .. }),
        ));
        tools.push(act("Move to Trash", FAct::Trash, !any || locked));
    }
    let mut crumbs = vec![];
    if in_trash {
        crumbs.push(n("button", "Trash").bind(Bind::Go(TRASH.into())));
    } else {
        crumbs.push(n("button", "/").bind(Bind::Go("/".into())));
        let mut at = String::new();
        for part in f.cwd.split('/').filter(|p| !p.is_empty()) {
            at.push('/');
            at.push_str(part);
            crumbs.push(n("button", part).bind(Bind::Go(at.clone())));
        }
    }
    let places = [
        ("Home", HOME.to_owned()),
        ("Desktop", format!("{HOME}/Desktop")),
        ("Documents", format!("{HOME}/Documents")),
        ("Downloads", format!("{HOME}/Downloads")),
        ("Trash", TRASH.to_owned()),
    ]
    .into_iter()
    .filter(|(_, path)| m.fs.is_dir(path))
    .map(|(label, path)| n("treeitem", label).sel(f.cwd == path).bind(Bind::Go(path)))
    .collect();
    let mut items: Vec<N> = rows
        .iter()
        .take(MAX_ROWS)
        .map(|(name, _, about)| {
            n("listitem", name.as_str())
                .val(about.as_str())
                .sel(f.selected.contains(name))
                .bind(Bind::Entry(name.clone()))
        })
        .collect();
    if rows.is_empty() {
        items.push(n(
            "StaticText",
            if in_trash {
                "Trash is empty"
            } else {
                "Folder is empty"
            },
        ));
    } else if rows.len() > MAX_ROWS {
        items.push(n(
            "StaticText",
            format!(
                "… and {} more items (list them in the Terminal)",
                rows.len() - MAX_ROWS
            ),
        ));
    }
    let mut nodes = vec![
        n("toolbar", "Toolbar").kids(tools),
        n("group", "Location").kids(crumbs),
        n("tree", "Places").kids(places),
        n("list", if in_trash { "Trash" } else { "Folder contents" })
            .bind(Bind::List)
            .kids(items),
    ];
    if let Some(dialog) = &f.dialog {
        let (title, label, confirm) = match dialog.rename {
            Some(_) => ("Rename", "New name", "Rename"),
            None => ("New Folder", "Folder name", "Create"),
        };
        nodes.push(n("group", title).kids(vec![
            n("textbox", label).val(dialog.text.as_str()).bind(Bind::DialogText),
            n("button", confirm).bind(Bind::DialogOk),
            n("button", "Cancel").bind(Bind::DialogCancel),
        ]));
    }
    if let Some(menu) = &f.menu {
        let item = |label: &str, act: FAct, disabled: bool| {
            n("menuitem", label).bind(Bind::Act(act)).off(disabled)
        };
        let entries = match (menu, in_trash) {
            (Menu::Item, true) => vec![item("Restore", FAct::Restore, false)],
            (Menu::Item, false) => vec![
                item("Open", FAct::Open, !one),
                item("Rename…", FAct::Rename, !one || locked),
                item("Copy", FAct::Copy, false),
                item("Cut", FAct::Cut, locked),
                item("Move to Trash", FAct::Trash, locked),
            ],
            (Menu::Background, true) => {
                vec![item("Empty Trash", FAct::EmptyTrash, rows.is_empty())]
            }
            (Menu::Background, false) => vec![
                item("New Folder…", FAct::NewFolder, locked),
                item(
                    "Paste",
                    FAct::Paste,
                    locked || !matches!(m.clipboard, Clip::Files { .. }),
                ),
            ],
        };
        nodes.push(n("menu", "Context menu").kids(entries));
    }
    let title = if in_trash {
        "Files — Trash".to_owned()
    } else {
        format!("Files — {}", f.cwd)
    };
    (title, nodes)
}
fn terminal_window(m: &Machine) -> (String, Vec<N>) {
    let mut view = String::new();
    for line in &m.term.lines {
        view.push_str(line);
        view.push('\n');
    }
    view.push_str(&m.prompt());
    view.push_str(&m.term.input);
    let count = view.chars().count();
    if count > TERM_VIEW {
        let tail: String = view.chars().skip(count - TERM_VIEW).collect();
        view = match tail.split_once('\n') {
            Some((_, rest)) => rest.to_owned(),
            None => tail,
        };
    }
    let prompt = m.prompt();
    let title = format!("Terminal — {}", prompt.trim_end_matches("$ "));
    (
        title,
        vec![n("terminal", "Terminal").val(view).bind(Bind::Term)],
    )
}
fn editor_window(m: &Machine) -> (String, Vec<N>) {
    let e = &m.editor;
    let name = if e.path.is_empty() {
        "Untitled"
    } else {
        fs::base(&e.path)
    };
    let status = match (e.dirty, e.path.is_empty()) {
        (true, _) => "Unsaved changes",
        (false, true) => "New document",
        (false, false) => "Saved",
    };
    let mut document = n("textbox", "Document")
        .val(e.text.as_str())
        .bind(Bind::EditorDoc);
    document.multiline = true;
    (
        format!(
            "Text Editor — {name}{}",
            if e.dirty { " (unsaved)" } else { "" }
        ),
        vec![
            n("toolbar", "Toolbar").kids(vec![
                n("button", "New").bind(Bind::EditorNew),
                n("button", "Save").bind(Bind::EditorSave),
            ]),
            n("textbox", "File path")
                .val(e.path.as_str())
                .bind(Bind::EditorPath),
            document,
            n("StaticText", status),
        ],
    )
}
fn settings_window(m: &Machine) -> (String, Vec<N>) {
    let tabs = PANELS
        .iter()
        .map(|panel| {
            n("tab", *panel)
                .sel(*panel == m.panel)
                .bind(Bind::Panel((*panel).to_owned()))
        })
        .collect();
    let mut body = vec![n("heading", m.panel.as_str())];
    for (index, control) in CONTROLS.iter().enumerate() {
        if control.panel != m.panel || control.needs.is_some_and(|part| !m.has(part)) {
            continue;
        }
        let value = m.settings.get(control.key).cloned().unwrap_or_default();
        let node = match &control.kind {
            Kind::Switch(..) => {
                n("switch", control.label).check(settings::switched_on(control, &value))
            }
            Kind::Combo(options) => {
                let mut node = n("combobox", control.label).val(
                    options
                        .iter()
                        .find(|o| o.1 == value)
                        .map_or(value.as_str(), |o| o.0),
                );
                node.options = options.iter().map(|o| o.0.to_owned()).collect();
                node
            }
            Kind::Slider(..) => n("slider", control.label).val(value.trim_end_matches('%')),
        };
        body.push(node.bind(Bind::Setting(index)));
    }
    match m.panel.as_str() {
        "Appearance" => {
            let pinned = settings::list_items(
                m.settings
                    .get(settings::FAVORITES)
                    .map_or("", String::as_str),
            );
            let mut known = settings::list_items(
                settings::defaults()
                    .get(settings::FAVORITES)
                    .map_or("", String::as_str),
            );
            for id in &pinned {
                if !known.contains(id) {
                    known.push(id.clone());
                }
            }
            let boxes = known
                .into_iter()
                .map(|id| {
                    n("checkbox", settings::app_name(&id))
                        .check(pinned.contains(&id))
                        .bind(Bind::Favorite(id))
                })
                .collect();
            body.push(n("group", "Dock favorites").kids(boxes));
        }
        "Bluetooth" if !m.has("bluetooth") => {
            body.push(n("heading", "No Bluetooth Found"));
            body.push(n("StaticText", "Plug in a dongle to use Bluetooth."));
        }
        "Power" if !m.has("battery") => {
            body.push(n(
                "StaticText",
                "Power source: AC adapter (no battery detected)",
            ));
        }
        _ => {}
    }
    (
        format!("Settings — {}", m.panel),
        vec![
            n("group", "Panels").kids(tabs),
            n("group", m.panel.as_str()).kids(body),
        ],
    )
}

impl Machine {
    pub(super) fn has(&self, part: &str) -> bool {
        self.hardware.get(part).copied().unwrap_or(false)
    }
    pub(super) fn top(&self) -> Option<App> {
        self.windows.last().copied()
    }
    pub(super) fn raise(&mut self, app: App) {
        self.windows.retain(|open| *open != app);
        self.windows.push(app);
    }
    pub(super) fn close(&mut self, app: App) {
        self.windows.retain(|open| *open != app);
        match app {
            App::Editor => {
                if self.editor.dirty {
                    self.notice = "Text Editor closed without saving.".into();
                }
                self.editor = Default::default();
            }
            App::Files => {
                self.files.dialog = None;
                self.files.menu = None;
            }
            App::Terminal => self.term.input.clear(),
            App::Settings => {}
        }
    }
    pub(super) fn go(&mut self, path: String) {
        self.files.cwd = path;
        self.files.selected.clear();
        self.files.dialog = None;
    }
    /// Visible entries of the Files folder: name, is-folder, description.
    pub(super) fn listing(&self) -> Vec<(String, bool, String)> {
        let cwd = &self.files.cwd;
        let mut rows: Vec<(String, bool, String)> = self
            .fs
            .children(cwd)
            .into_iter()
            .filter(|(name, _)| !name.starts_with('.'))
            .map(|(name, e)| {
                let mut about = if e.dir {
                    let count = self
                        .fs
                        .children(&fs::join(cwd, name))
                        .iter()
                        .filter(|(kid, _)| !kid.starts_with('.'))
                        .count();
                    format!("folder · {count} item{}", if count == 1 { "" } else { "s" })
                } else {
                    format!("{} · {}", kind_of(name), human(e.size()))
                };
                if cwd == TRASH {
                    if let Some(origin) = self.trash_info.get(name) {
                        about.push_str(&format!(" · deleted from {}", fs::parent(origin)));
                    }
                }
                (name.to_owned(), e.dir, about)
            })
            .collect();
        rows.sort_by(|a, b| {
            b.1.cmp(&a.1)
                .then_with(|| a.0.to_lowercase().cmp(&b.0.to_lowercase()))
                .then_with(|| a.0.cmp(&b.0))
        });
        rows
    }
    /// Move a path into the Trash, remembering where it came from.
    pub(super) fn trash(&mut self, path: &str) -> Result<String, String> {
        if !self.fs.exists(path) {
            return Err("No such file or directory".into());
        }
        if !fs::writable(path) || fs::within(TRASH, path) || fs::within(path, TRASH) {
            return Err("cannot be moved to the Trash".into());
        }
        if self.fs.mkdir_p(TRASH).is_err() {
            return Err("cannot be moved to the Trash".into());
        }
        let base = fs::base(path).to_owned();
        let mut name = base.clone();
        let mut copy = 2;
        while self.fs.exists(&fs::join(TRASH, &name)) {
            name = format!("{base}.{copy}");
            copy += 1;
        }
        self.fs.move_tree(path, &fs::join(TRASH, &name));
        self.trash_info.insert(name, path.to_owned());
        Ok(base)
    }
    pub(super) fn new_document(&mut self, path: String) {
        self.editor = super::EditorUi {
            path,
            ..Default::default()
        };
        self.raise(App::Editor);
    }
    pub(super) fn open_in_editor(&mut self, path: &str) -> Result<(), String> {
        let name = fs::base(path);
        let Some(entry) = self.fs.get(path).filter(|e| !e.dir) else {
            return Err(format!("Could not open “{name}”: no such file."));
        };
        if binary(name) || entry.size.is_some() {
            return Err(format!(
                "Could not open “{name}”: no application is installed for {} files.",
                kind_of(name)
            ));
        }
        if entry.content.chars().count() > MAX_DOC {
            return Err(format!(
                "Could not open “{name}”: the file is too large for Text Editor."
            ));
        }
        self.editor = super::EditorUi {
            path: path.to_owned(),
            text: entry.content.clone(),
            dirty: false,
            on_path: false,
        };
        self.raise(App::Editor);
        Ok(())
    }
    fn save(&mut self) {
        let typed = self.editor.path.trim().to_owned();
        if typed.is_empty() {
            self.notice = "Enter a file path before saving.".into();
            return;
        }
        let path = fs::resolve(HOME, &fs::expand_home(&typed));
        self.notice = if self.fs.is_dir(&path) {
            format!("Could not save: “{path}” is a folder.")
        } else if !self.fs.is_dir(fs::parent(&path)) {
            format!(
                "Could not save: folder “{}” does not exist.",
                fs::parent(&path)
            )
        } else if !fs::writable(&path) {
            format!("Could not save “{path}”: permission denied.")
        } else {
            self.fs.write(&path, self.editor.text.clone());
            self.editor.dirty = false;
            self.editor.path = path.clone();
            format!("Saved {path}")
        };
    }
    fn open_entry(&mut self, name: &str) {
        let path = fs::join(&self.files.cwd, name);
        if self.files.cwd == TRASH {
            self.notice = format!("“{name}” is in the Trash. Restore it to open it.");
        } else if self.fs.is_dir(&path) {
            self.go(path);
        } else if let Err(problem) = self.open_in_editor(&path) {
            self.notice = problem;
        }
    }
    fn confirm_dialog(&mut self) {
        let Some(dialog) = self.files.dialog.clone() else {
            return;
        };
        let name = dialog.text.trim().to_owned();
        let target = fs::join(&self.files.cwd, &name);
        if name.is_empty() || name.contains('/') || name == "." || name == ".." {
            self.notice = "Enter a valid name (it cannot be empty or contain “/”).".into();
        } else if dialog.rename.as_deref() == Some(name.as_str()) {
            self.files.dialog = None;
        } else if self.fs.exists(&target) {
            self.notice = format!("A file or folder named “{name}” already exists here.");
        } else {
            match dialog.rename {
                Some(old) => {
                    self.fs.move_tree(&fs::join(&self.files.cwd, &old), &target);
                    self.notice = format!("Renamed “{old}” to “{name}”");
                }
                None => {
                    self.fs.0.insert(target, fs::Entry::folder());
                    self.notice = format!("Created folder “{name}”");
                }
            }
            self.files.selected = vec![name];
            self.files.dialog = None;
        }
    }
    fn files_act(&mut self, act: FAct) -> Result<(), ChallengeError> {
        let cwd = self.files.cwd.clone();
        let in_trash = cwd == TRASH;
        let chosen = self.files.selected.clone();
        let needs_selection = !matches!(act, FAct::NewFolder | FAct::Paste | FAct::EmptyTrash);
        let needs_write = matches!(
            act,
            FAct::NewFolder | FAct::Rename | FAct::Cut | FAct::Paste | FAct::Trash
        );
        if needs_selection && chosen.is_empty() {
            return refuse("请先在文件列表中选中一个条目");
        }
        if matches!(act, FAct::Rename | FAct::Open) && chosen.len() != 1 {
            return refuse("此操作只能用于单个条目");
        }
        if in_trash != matches!(act, FAct::Restore | FAct::EmptyTrash) {
            return refuse(if in_trash {
                "回收站里只能恢复条目或清空回收站"
            } else {
                "此操作只能在回收站中使用"
            });
        }
        if needs_write && !fs::writable(&cwd) {
            return refuse("当前用户无权修改这个文件夹");
        }
        let plural = |count: usize| if count == 1 { "item" } else { "items" };
        match act {
            FAct::NewFolder => {
                self.files.dialog = Some(Dialog {
                    rename: None,
                    text: String::new(),
                });
            }
            FAct::Rename => {
                self.files.dialog = Some(Dialog {
                    rename: Some(chosen[0].clone()),
                    text: chosen[0].clone(),
                });
                self.sel_all = true;
            }
            FAct::Copy | FAct::Cut => {
                let cut = act == FAct::Cut;
                self.clipboard = Clip::Files {
                    paths: chosen.iter().map(|name| fs::join(&cwd, name)).collect(),
                    cut,
                };
                self.notice = format!(
                    "{} {} {} to the clipboard",
                    if cut { "Cut" } else { "Copied" },
                    chosen.len(),
                    plural(chosen.len())
                );
            }
            FAct::Paste => {
                let Clip::Files { paths, cut } = self.clipboard.clone() else {
                    return refuse("剪贴板里没有文件");
                };
                let mut pasted = vec![];
                let mut problems = vec![];
                let full = self.full();
                if full {
                    problems.push("no space left on device".to_owned());
                }
                for source in paths.iter().filter(|_| !full) {
                    let name = fs::base(source).to_owned();
                    let mut target = fs::join(&cwd, &name);
                    if !self.fs.exists(source) {
                        problems.push(format!("“{name}” no longer exists"));
                        continue;
                    }
                    if target == *source {
                        if cut {
                            continue;
                        }
                        let (stem, ext) = match name.rsplit_once('.') {
                            Some((stem, ext)) if !stem.is_empty() && !self.fs.is_dir(source) => {
                                (stem.to_owned(), format!(".{ext}"))
                            }
                            _ => (name.clone(), String::new()),
                        };
                        let mut copy = 1;
                        while self.fs.exists(&target) {
                            let tag = if copy == 1 {
                                " (copy)".to_owned()
                            } else {
                                format!(" (copy {copy})")
                            };
                            target = fs::join(&cwd, &format!("{stem}{tag}{ext}"));
                            copy += 1;
                        }
                    } else if self.fs.exists(&target) {
                        problems.push(format!("an item named “{name}” already exists here"));
                        continue;
                    } else if fs::within(&target, source) {
                        problems.push(format!("“{name}” cannot be placed inside itself"));
                        continue;
                    }
                    if cut {
                        self.fs.move_tree(source, &target);
                    } else {
                        self.fs.copy_tree(source, &target);
                    }
                    pasted.push(fs::base(&target).to_owned());
                }
                if cut {
                    self.clipboard = Clip::None;
                }
                self.notice = format!(
                    "Pasted {} {} into {cwd}",
                    pasted.len(),
                    plural(pasted.len())
                );
                if !problems.is_empty() {
                    self.notice
                        .push_str(&format!("; skipped: {}", problems.join("; ")));
                }
                self.files.selected = pasted;
            }
            FAct::Trash => {
                let mut moved = 0;
                for name in &chosen {
                    match self.trash(&fs::join(&cwd, name)) {
                        Ok(_) => moved += 1,
                        Err(problem) => self.notice = format!("“{name}” {problem}"),
                    }
                }
                if moved > 0 {
                    self.notice = format!("Moved {moved} {} to the Trash", plural(moved));
                }
                self.files.selected.clear();
            }
            FAct::Restore => {
                let mut restored = vec![];
                let mut problems = vec![];
                for name in &chosen {
                    let origin = self
                        .trash_info
                        .get(name)
                        .cloned()
                        .unwrap_or_else(|| fs::join(HOME, name));
                    if self.fs.exists(&origin) {
                        problems.push(format!(
                            "Could not restore “{name}”: {origin} already exists."
                        ));
                        continue;
                    }
                    if self.fs.mkdir_p(fs::parent(&origin)).is_err() {
                        problems.push(format!("Could not restore “{name}”: its folder is gone."));
                        continue;
                    }
                    self.fs.move_tree(&fs::join(TRASH, name), &origin);
                    self.trash_info.remove(name);
                    restored.push(origin);
                }
                if !restored.is_empty() {
                    problems.insert(0, format!("Restored to {}", restored.join(", ")));
                }
                self.notice = problems.join(" ");
                self.files.selected.clear();
            }
            FAct::EmptyTrash => {
                for key in self.fs.descendants(TRASH) {
                    self.fs.0.remove(&key);
                }
                self.trash_info.clear();
                self.files.selected.clear();
                self.notice = "Trash emptied".into();
            }
            FAct::Open => self.open_entry(&chosen[0]),
        }
        Ok(())
    }
    /// The text field that typing without an id goes to.
    fn field(&self) -> Option<Field> {
        match self.top()? {
            App::Terminal => Some(Field::Term),
            App::Files => self.files.dialog.as_ref().map(|_| Field::Dialog),
            App::Editor => Some(if self.editor.on_path {
                Field::EditorPath
            } else {
                Field::EditorDoc
            }),
            App::Settings => None,
        }
    }
    fn buffer(&mut self, field: Field) -> &mut String {
        match field {
            Field::Term => &mut self.term.input,
            Field::EditorPath => &mut self.editor.path,
            Field::EditorDoc => &mut self.editor.text,
            Field::Dialog => &mut self.files.dialog.get_or_insert_with(Default::default).text,
        }
    }
    fn touched(&mut self, field: Field) {
        if matches!(field, Field::EditorPath | Field::EditorDoc) {
            self.editor.dirty = true;
        }
    }
    fn insert(&mut self, field: Field, text: &str, replace: bool) -> Result<(), ChallengeError> {
        let (limit, what) = match field {
            Field::EditorDoc => (MAX_DOC, "文档"),
            Field::Term => (1000, "命令行"),
            _ => (255, "输入框"),
        };
        let buffer = self.buffer(field);
        let kept = if replace { 0 } else { buffer.chars().count() };
        if kept + text.chars().count() > limit {
            return refuse(format!("{what}最多容纳 {limit} 个字符"));
        }
        if replace {
            buffer.clear();
        }
        buffer.push_str(text);
        self.touched(field);
        Ok(())
    }
    fn enter(&mut self) {
        let line = std::mem::take(&mut self.term.input);
        self.term.lines.push(format!("{}{line}", self.prompt()));
        self.work = 0;
        let run = self.run_line(&line, true, 0);
        // Long lines wrap at the window's width, as on a real terminal.
        for shown in run.shown.lines() {
            let chars: Vec<char> = shown.chars().collect();
            if chars.is_empty() {
                self.term.lines.push(String::new());
            }
            for row in chars.chunks(shell::COLUMNS * 2) {
                self.term.lines.push(row.iter().collect());
            }
        }
        let extra = self.term.lines.len().saturating_sub(SCROLLBACK);
        self.term.lines.drain(..extra);
    }
    fn type_into(
        &mut self,
        field: Field,
        text: &str,
        replace: bool,
    ) -> Result<String, ChallengeError> {
        let count = text.chars().count();
        match field {
            Field::Term => {
                let mut parts: Vec<&str> = text.split('\n').collect();
                let rest = parts.pop().unwrap_or("");
                let ran = parts.len();
                for part in parts {
                    self.insert(field, part.trim_end_matches('\r'), false)?;
                    self.enter();
                }
                self.insert(field, rest, false)?;
                Ok(if ran > 0 {
                    format!("已在终端执行 {ran} 条命令")
                } else {
                    format!("已在终端输入 {count} 个字符（按 enter 执行）")
                })
            }
            Field::EditorDoc => {
                self.insert(field, text, replace)?;
                Ok(format!("已在文档中输入 {count} 个字符（尚未保存）"))
            }
            Field::Dialog | Field::EditorPath => {
                let (body, submit) = match text.strip_suffix('\n') {
                    Some(body) => (body, true),
                    None => (text, false),
                };
                if body.contains('\n') {
                    return refuse("单行输入框不能包含换行");
                }
                self.insert(field, body, replace)?;
                if submit && field == Field::Dialog {
                    self.confirm_dialog();
                } else if submit {
                    self.save();
                }
                Ok(format!("已输入 {} 个字符", body.chars().count()))
            }
        }
    }
    fn key(&mut self, keys: &str, selected: bool) -> Result<String, ChallengeError> {
        let Some(app) = self.top() else {
            return refuse("没有打开的窗口可以接收按键");
        };
        self.files.menu = None;
        let unsupported = || refuse(format!("{} 窗口不响应按键 {keys}", app.name()));
        let Some(field) = self.field() else {
            // Files without a dialog, or Settings.
            if app != App::Files {
                return unsupported();
            }
            match keys {
                "enter" => self.files_act(FAct::Open)?,
                "escape" => self.files.selected.clear(),
                "delete" => self.files_act(FAct::Trash)?,
                "f2" => self.files_act(FAct::Rename)?,
                "ctrl+c" => self.files_act(FAct::Copy)?,
                "ctrl+x" => self.files_act(FAct::Cut)?,
                "ctrl+v" => self.files_act(FAct::Paste)?,
                "ctrl+a" => {
                    self.files.selected = self.listing().into_iter().map(|row| row.0).collect();
                }
                _ => return unsupported(),
            }
            return Ok(format!("已按下 {keys}"));
        };
        if field == Field::Term {
            match keys {
                "enter" => self.enter(),
                "backspace" => {
                    self.term.input.pop();
                }
                "ctrl+c" => {
                    let line = std::mem::take(&mut self.term.input);
                    self.term.lines.push(format!("{}{line}^C", self.prompt()));
                }
                "ctrl+l" => self.term.lines.clear(),
                "ctrl+v" | "ctrl+shift+v" => match self.clipboard.clone() {
                    Clip::Text(text) => self.insert(field, &text.replace('\n', " "), false)?,
                    _ => return refuse("剪贴板里没有文本"),
                },
                _ => return unsupported(),
            }
            return Ok(format!("已按下 {keys}"));
        }
        match keys {
            "ctrl+a" => self.sel_all = true,
            "backspace" | "delete" => {
                if selected {
                    self.buffer(field).clear();
                } else if keys == "backspace" {
                    self.buffer(field).pop();
                } else {
                    return refuse("光标在文本末尾，delete 没有可删除的内容");
                }
                self.touched(field);
            }
            "ctrl+c" | "ctrl+x" => {
                if !selected {
                    return refuse("没有选中的文本（先按 ctrl+a 全选）");
                }
                self.clipboard = Clip::Text(self.buffer(field).clone());
                if keys == "ctrl+x" {
                    self.buffer(field).clear();
                    self.touched(field);
                } else {
                    // Copying keeps the selection, so typing next still replaces it.
                    self.sel_all = true;
                }
            }
            "ctrl+v" => match self.clipboard.clone() {
                Clip::Text(text) if field == Field::EditorDoc => {
                    self.insert(field, &text, selected)?
                }
                Clip::Text(text) => self.insert(field, &text.replace('\n', " "), selected)?,
                _ => return refuse("剪贴板里没有文本"),
            },
            "enter" => match field {
                Field::Dialog => self.confirm_dialog(),
                Field::EditorPath => self.save(),
                _ => self.insert(field, "\n", selected)?,
            },
            "escape" if field == Field::Dialog => self.files.dialog = None,
            "ctrl+s" if field != Field::Dialog => self.save(),
            _ => return unsupported(),
        }
        Ok(format!("已按下 {keys}"))
    }
    fn pointer(&mut self, kind: &str, hit: Hit) -> Result<String, ChallengeError> {
        let label = format!("{} '{}'", hit.role, hit.name);
        if hit.disabled {
            return refuse(format!("{label} 当前不可用"));
        }
        let allowed = match kind {
            "click" => match &hit.bind {
                Bind::None => false,
                Bind::Setting(index) => matches!(CONTROLS[*index].kind, Kind::Switch(..)),
                _ => true,
            },
            "double_click" => matches!(hit.bind, Bind::Entry(_) | Bind::Dock(_)),
            _ => matches!(hit.bind, Bind::Entry(_) | Bind::List),
        };
        if !allowed {
            return refuse(match (kind, &hit.bind) {
                ("click", Bind::Setting(index)) => match CONTROLS[*index].kind {
                    Kind::Combo(_) => format!("{label} 是下拉框，请用 select 动作选择选项"),
                    _ => format!("{label} 是滑块，请用 set 动作设定数值"),
                },
                ("click", _) => format!("{label} 不可点击"),
                ("double_click", _) => format!("{label} 不支持双击"),
                _ => format!("{label} 没有右键菜单"),
            });
        }
        self.files.menu = None;
        if let Some(app) = hit.app {
            if !matches!(hit.bind, Bind::Close(_)) {
                self.raise(app);
            }
            let in_dialog = matches!(
                hit.bind,
                Bind::DialogText | Bind::DialogOk | Bind::DialogCancel
            );
            if app == App::Files && !in_dialog {
                self.files.dialog = None;
            }
        }
        match hit.bind {
            Bind::None => {}
            Bind::Dock(app) => self.raise(app),
            Bind::Close(app) => self.close(app),
            Bind::Go(path) => self.go(path),
            Bind::Up => self.go(fs::parent(&self.files.cwd).to_owned()),
            Bind::Entry(name) => match kind {
                "click" => self.files.selected = vec![name],
                "double_click" => {
                    self.files.selected = vec![name.clone()];
                    self.open_entry(&name);
                }
                _ => {
                    if !self.files.selected.contains(&name) {
                        self.files.selected = vec![name];
                    }
                    self.files.menu = Some(Menu::Item);
                }
            },
            Bind::List => {
                self.files.selected.clear();
                if kind == "right_click" {
                    self.files.menu = Some(Menu::Background);
                }
            }
            Bind::Act(act) => self.files_act(act)?,
            Bind::DialogText | Bind::Term => {}
            Bind::DialogOk => self.confirm_dialog(),
            Bind::DialogCancel => self.files.dialog = None,
            Bind::EditorPath => self.editor.on_path = true,
            Bind::EditorDoc => self.editor.on_path = false,
            Bind::EditorSave => self.save(),
            Bind::EditorNew => self.new_document(String::new()),
            Bind::Panel(panel) => self.panel = panel,
            Bind::Setting(index) => {
                let control = &CONTROLS[index];
                if let Kind::Switch(on, off) = control.kind {
                    let current = self.settings.get(control.key).cloned().unwrap_or_default();
                    let next = if settings::switched_on(control, &current) {
                        off
                    } else {
                        on
                    };
                    self.settings
                        .insert(control.key.to_owned(), next.to_owned());
                }
            }
            Bind::Favorite(id) => {
                let mut pinned = settings::list_items(
                    self.settings
                        .get(settings::FAVORITES)
                        .map_or("", String::as_str),
                );
                if pinned.contains(&id) {
                    pinned.retain(|p| *p != id);
                } else {
                    pinned.push(id);
                }
                self.settings.insert(
                    settings::FAVORITES.to_owned(),
                    settings::format_list(&pinned),
                );
            }
        }
        Ok(format!(
            "已{} {label}",
            match kind {
                "click" => "点击",
                "double_click" => "双击",
                _ => "右键点击",
            }
        ))
    }
    /// Keep window state consistent with the file system after an action.
    fn tidy(&mut self) {
        while !self.fs.is_dir(&self.files.cwd) {
            self.files.cwd = fs::parent(&self.files.cwd).to_owned();
            self.files.selected.clear();
        }
        let cwd = self.files.cwd.clone();
        let disk = &self.fs;
        self.files
            .selected
            .retain(|name| disk.exists(&fs::join(&cwd, name)));
        self.trash_info
            .retain(|name, _| disk.exists(&fs::join(TRASH, name)));
    }
    /// Apply one task action. Errors leave no trace: the caller works on a copy.
    pub(super) fn act(&mut self, name: &str, args: &Value) -> Result<String, ChallengeError> {
        let screen = render(self);
        let selected = std::mem::take(&mut self.sel_all);
        let focused = self.field();
        self.notice.clear();
        let target = |args: &Value| -> Result<(u64, Hit), ChallengeError> {
            let Some(id) = args["id"].as_u64() else {
                return refuse("缺少整数参数 id");
            };
            match u32::try_from(id).ok().and_then(|id| screen.hit(id)) {
                Some(hit) => Ok((id, hit)),
                None => refuse(format!("屏幕上没有 id 为 {id} 的元素")),
            }
        };
        let message = match name {
            "click" | "double_click" | "right_click" => {
                let (id, hit) = target(args)?;
                self.last_action = format!("{name} [{id}] {} '{}'", hit.role, hit.name);
                self.pointer(name, hit)?
            }
            "type" => {
                let typed = text(args, "text", 2000)?;
                if typed.is_empty() {
                    return refuse("text 不能为空");
                }
                let field = if args.get("id").is_some_and(|id| !id.is_null()) {
                    let (_, hit) = target(args)?;
                    let field = match hit.bind {
                        Bind::DialogText => Field::Dialog,
                        Bind::Term => Field::Term,
                        Bind::EditorPath => Field::EditorPath,
                        Bind::EditorDoc => Field::EditorDoc,
                        _ => return refuse(format!("{} '{}' 不能输入文字", hit.role, hit.name)),
                    };
                    if let Some(app) = hit.app {
                        self.raise(app);
                    }
                    match field {
                        Field::EditorPath => self.editor.on_path = true,
                        Field::EditorDoc => self.editor.on_path = false,
                        _ => {}
                    }
                    field
                } else {
                    match focused {
                        Some(field) => field,
                        None => return refuse("当前没有聚焦的输入框，请用 id 指定要输入的元素"),
                    }
                };
                self.files.menu = None;
                let preview: String = typed.chars().take(60).collect();
                self.last_action = format!(
                    "type {:?}{}",
                    preview,
                    if typed.chars().count() > 60 {
                        "…"
                    } else {
                        ""
                    }
                );
                self.type_into(field, typed, selected && focused == Some(field))?
            }
            "key" => {
                let keys = text(args, "keys", 40)?
                    .trim()
                    .to_lowercase()
                    .replace(' ', "");
                let keys = match keys.as_str() {
                    "return" | "kp_enter" => "enter",
                    "esc" => "escape",
                    "del" => "delete",
                    "ctrl+shift+c" => "ctrl+c",
                    other => other,
                }
                .to_owned();
                self.last_action = format!("key {keys}");
                self.key(&keys, selected)?
            }
            "select" => {
                let (id, hit) = target(args)?;
                let option = text(args, "option", 200)?.trim();
                let Bind::Setting(index) = hit.bind else {
                    return refuse(format!("{} '{}' 不是下拉框", hit.role, hit.name));
                };
                let control = &CONTROLS[index];
                let Kind::Combo(options) = control.kind else {
                    return refuse(format!("{} '{}' 不是下拉框", hit.role, hit.name));
                };
                let Some((label, value)) =
                    options.iter().find(|o| o.0.eq_ignore_ascii_case(option))
                else {
                    return refuse(format!("'{}' 没有选项 {option}", hit.name));
                };
                self.settings
                    .insert(control.key.to_owned(), (*value).to_owned());
                self.raise(App::Settings);
                self.last_action = format!("select [{id}] '{label}'");
                format!("已将 '{}' 设为 {label}", hit.name)
            }
            "set" => {
                let (id, hit) = target(args)?;
                let raw = match &args["value"] {
                    Value::String(s) => s.trim().trim_end_matches('%').to_owned(),
                    Value::Number(number) => number.to_string(),
                    _ => return refuse("缺少参数 value"),
                };
                let Bind::Setting(index) = hit.bind else {
                    return refuse(format!("{} '{}' 不是滑块", hit.role, hit.name));
                };
                let control = &CONTROLS[index];
                let Kind::Slider(min, max) = control.kind else {
                    return refuse(format!("{} '{}' 不是滑块", hit.role, hit.name));
                };
                let Some(value) = raw.parse::<f64>().ok().filter(|v| v.is_finite()) else {
                    return refuse("value 必须是数字");
                };
                let value = value.round() as i64;
                if value < min || value > max {
                    return refuse(format!("'{}' 的取值范围是 {min}–{max}", hit.name));
                }
                self.settings
                    .insert(control.key.to_owned(), format!("{value}%"));
                self.raise(App::Settings);
                self.last_action = format!("set [{id}] {value}");
                format!("已将 '{}' 设为 {value}", hit.name)
            }
            "DONE" | "FAIL" => {
                return refuse("DONE / FAIL 是最终答案，请作为答案提交而不是作为动作执行")
            }
            other => return refuse(format!("未知动作 {other}")),
        };
        self.tidy();
        Ok(message)
    }
}
