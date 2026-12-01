//! The OSWorld level: a simulated desktop judged by its final state.
use geb_challenge::{quest_chain, Challenge, Definition, NativeChallenge};
use geb_protocol::Action;
use serde_json::{json, Value};

fn level(index: usize) -> Definition {
    quest_chain("osworld").remove(index)
}
/// Drives a level by role and name, the way an actor reads the tree.
struct Desk {
    c: NativeChallenge,
    script: Vec<Value>,
}
fn search(nodes: &Value, role: &str, name: &str) -> Option<u64> {
    for node in nodes.as_array()? {
        if node["role"] == role && node["name"] == name {
            return node["id"].as_u64();
        }
        if let Some(id) = search(&node["children"], role, name) {
            return Some(id);
        }
    }
    None
}
fn node<'a>(nodes: &'a Value, role: &str, name: &str) -> Option<&'a Value> {
    for node_ in nodes.as_array()? {
        if node_["role"] == role && node_["name"] == name {
            return Some(node_);
        }
        if let Some(found) = node(&node_["children"], role, name) {
            return Some(found);
        }
    }
    None
}
impl Desk {
    fn new(def: Definition) -> Self {
        Self {
            c: NativeChallenge::new(def, 7),
            script: vec![],
        }
    }
    fn open(index: usize) -> Self {
        Self::new(level(index))
    }
    /// A bare machine for exercising one app.
    fn machine(machine: Value) -> Self {
        let mut def = level(0);
        def.private["machine"] = machine;
        def.data["max_steps"] = json!(200);
        Self::new(def)
    }
    /// A real level with room for a long session.
    fn roomy(index: usize) -> Self {
        let mut def = level(index);
        def.data["max_steps"] = json!(200);
        Self::new(def)
    }
    fn state(&self) -> Value {
        self.c.observe().state
    }
    fn id(&self, role: &str, name: &str) -> u64 {
        let state = self.state();
        if role == "dock" {
            return state["dock"]
                .as_array()
                .unwrap()
                .iter()
                .find(|d| d["name"] == name)
                .unwrap_or_else(|| panic!("no dock icon {name}"))["id"]
                .as_u64()
                .unwrap();
        }
        // The focused window is searched first, as an actor would look there.
        let windows = state["windows"].as_array().unwrap();
        windows
            .iter()
            .rev()
            .find_map(|w| search(&w["nodes"], role, name))
            .unwrap_or_else(|| {
                panic!(
                    "no {role} '{name}' on screen:\n{}",
                    state["axtree"].as_str().unwrap()
                )
            })
    }
    fn find(&self, role: &str, name: &str) -> Option<Value> {
        let state = self.state();
        let found = state["windows"]
            .as_array()
            .unwrap()
            .iter()
            .rev()
            .find_map(|w| node(&w["nodes"], role, name).cloned());
        found
    }
    fn act(&mut self, name: &str, args: Value) -> String {
        let message = self
            .c
            .step(name, &args)
            .unwrap_or_else(|e| panic!("{name} {args} refused: {e}"));
        self.script.push(json!({"act": name, "args": args}));
        message
    }
    fn click(&mut self, role: &str, name: &str) {
        let id = self.id(role, name);
        self.act("click", json!({"id": id}));
    }
    fn double_click(&mut self, role: &str, name: &str) {
        let id = self.id(role, name);
        self.act("double_click", json!({"id": id}));
    }
    fn right_click(&mut self, role: &str, name: &str) {
        let id = self.id(role, name);
        self.act("right_click", json!({"id": id}));
    }
    fn type_text(&mut self, text: &str) {
        self.act("type", json!({"text": text}));
    }
    fn type_in(&mut self, role: &str, name: &str, text: &str) {
        let id = self.id(role, name);
        self.act("type", json!({"text": text, "id": id}));
    }
    fn key(&mut self, keys: &str) {
        self.act("key", json!({"keys": keys}));
    }
    /// Run a command in an open, focused terminal and return what it printed.
    fn sh(&mut self, command: &str) -> String {
        let before = self.terminal();
        self.type_text(&format!("{command}\n"));
        let after = self.terminal();
        let echoed = format!("$ {command}\n");
        let start = after.rfind(&echoed).map_or(0, |at| at + echoed.len());
        let _ = before;
        let output = &after[start..];
        output[..output.rfind('\n').map_or(0, |at| at + 1)].to_owned()
    }
    fn terminal(&self) -> String {
        self.find("terminal", "Terminal").expect("terminal is open")["value"]
            .as_str()
            .unwrap()
            .to_owned()
    }
    fn notice(&self) -> String {
        self.state()["notice"].as_str().unwrap().to_owned()
    }
    fn names(&self) -> Vec<String> {
        let list = self
            .find("list", "Folder contents")
            .or_else(|| self.find("list", "Trash"))
            .expect("Files is open");
        list["children"]
            .as_array()
            .into_iter()
            .flatten()
            .filter(|n| n["role"] == "listitem")
            .map(|n| n["name"].as_str().unwrap().to_owned())
            .collect()
    }
    fn submit(&mut self, outcome: &str) -> bool {
        self.script.push(json!({"submit": outcome}));
        self.c.evaluate(&json!(outcome)).unwrap()
    }
}
fn replay(def: Definition) -> (bool, usize, NativeChallenge) {
    let mut c = NativeChallenge::new(def, 3);
    let mut actions = 0;
    loop {
        match c
            .reference_action()
            .expect("reference ends with a submission")
        {
            Action::TaskAction { name, args } => {
                c.step(&name, &args).unwrap_or_else(|e| {
                    panic!("reference step {actions} ({name} {args}) refused: {e}")
                });
                actions += 1;
            }
            Action::SubmitAnswer { answer } => return (c.evaluate(&answer).unwrap(), actions, c),
            other => panic!("unexpected reference action {other:?}"),
        }
    }
}
const MONK: &str = "monk252520thailand252520wat252520arun252520scaled25255B225255D.jpg";

/// The three reference routes, written against roles and names.
fn route(index: usize) -> Desk {
    let mut d = Desk::open(index);
    match index {
        0 => {
            d.click("dock", "Terminal");
            d.type_text("ls -R ~/Desktop/photos\n");
            d.type_text("find ~/Desktop/photos -name '*.jpg' -exec cp {} ~/Desktop/cpjpg/ \\;\n");
            d.type_text("ls ~/Desktop/cpjpg\n");
            assert!(d.submit("DONE"));
        }
        1 => {
            d.click("dock", "Terminal");
            d.type_text("grep ERROR ~/logs/backup.log | tail -n 1\n");
            assert!(d.terminal().contains("code=E-5127"));
            d.click("dock", "Text Editor");
            d.type_in("textbox", "File path", "~/Desktop/incident.txt");
            d.type_in("textbox", "Document", "E-5127");
            d.key("ctrl+s");
            d.click("dock", "Settings");
            d.click("tab", "Notifications");
            d.click("switch", "Do Not Disturb");
            assert!(d.submit("DONE"));
        }
        _ => {
            d.click("dock", "Settings");
            d.click("tab", "Bluetooth");
            assert!(d.find("heading", "No Bluetooth Found").is_some());
            d.click("dock", "Terminal");
            d.type_text("bluetoothctl show\n");
            d.type_text("systemctl status bluetooth\n");
            d.type_text("ls /sys/class/bluetooth\n");
            assert!(d.submit("FAIL"));
        }
    }
    d
}
/// Prints the `reference` arrays for packs/levels/osworld.json.
#[test]
#[ignore]
fn print_references() {
    let refs: serde_json::Map<String, Value> = (0..3)
        .map(|i| (format!("osworld-s{}", i + 1), Value::Array(route(i).script)))
        .collect();
    println!("REFS {}", Value::Object(refs));
}
#[test]
fn pack_has_three_levels_with_the_documented_action_space() {
    let levels = quest_chain("osworld");
    let ids: Vec<&str> = levels.iter().map(|l| l.id.as_str()).collect();
    assert_eq!(ids, ["osworld-s1", "osworld-s2", "osworld-s3"]);
    for def in &levels {
        assert_eq!(def.kind, "desktop");
        assert_eq!(def.data["source"]["origin"], "geb");
        let names: Vec<&str> = def.data["actions"]
            .as_array()
            .unwrap()
            .iter()
            .map(|a| a["name"].as_str().unwrap())
            .collect();
        assert_eq!(
            names,
            [
                "click",
                "double_click",
                "right_click",
                "type",
                "key",
                "select",
                "set",
                "DONE",
                "FAIL"
            ]
        );
        assert!(def.hints.len() >= 2);
    }
    assert!(include_str!("../../../packs/levels/osworld.json").len() < 80_000);
}
#[test]
fn references_replay_to_success_and_match_the_documented_routes() {
    for (index, def) in quest_chain("osworld").into_iter().enumerate() {
        assert_eq!(
            Value::Array(def.reference.clone()),
            Value::Array(route(index).script),
            "{} reference is stale",
            def.id
        );
        let id = def.id.clone();
        let (success, actions, c) = replay(def);
        assert!(success, "{id}: {:?}", c.feedback());
        assert!(actions >= 3, "{id} should take several steps");
        assert!(c.summary().unwrap().starts_with("最终状态核验"));
        assert!(c.reference_action().is_none());
    }
}

/// (b) The evaluator judges the final state, not the route: s1 through Files.
#[test]
fn s1_is_also_solvable_in_the_file_manager() {
    let mut d = Desk::open(0);
    for (folders, pick_all) in [
        (vec!["events"], false),
        (vec!["vacation", "hk"], true),
        (vec!["vacation", "thailand"], false),
    ] {
        d.click("button", "Desktop");
        d.double_click("listitem", "photos");
        for folder in &folders {
            d.double_click("listitem", folder);
        }
        if pick_all {
            d.key("ctrl+a");
            d.key("ctrl+c");
        } else {
            let only = d.names().remove(0);
            d.click("listitem", &only);
            d.click("button", "Copy");
        }
        d.click("button", "Desktop");
        d.double_click("listitem", "cpjpg");
        d.key("ctrl+v");
    }
    assert_eq!(
        d.names(),
        [
            "emnlp2023.jpg",
            "hk_group_photo.jpg",
            "hong-kong-china.jpg",
            MONK
        ]
    );
    assert_eq!(d.state()["steps"], 26);
    assert!(d.submit("DONE"));
    // The originals are still where they were.
    let mut d = Desk::open(0);
    d.click("dock", "Terminal");
    assert_eq!(d.sh("find Desktop/photos -name '*.jpg' | wc -l"), "4\n");
}
#[test]
fn s1_rejects_incomplete_and_overfull_results() {
    // (c) DONE without doing the work.
    let mut d = Desk::open(0);
    assert!(!d.submit("DONE"));
    assert!(d.c.feedback().unwrap().contains("第 1 项"));
    // Copying the PNG along is not what was asked.
    let mut d = Desk::open(0);
    d.click("dock", "Terminal");
    d.sh("find Desktop/photos -type f -exec cp {} Desktop/cpjpg ';'");
    assert!(!d.submit("DONE"));
    d.sh("rm Desktop/cpjpg/us_3.png");
    // FAIL on a feasible task scores zero even when the work is done.
    assert!(!d.submit("FAIL"));
    assert!(d.submit("DONE"));
    // One file short.
    let mut d = Desk::open(0);
    d.click("dock", "Terminal");
    d.sh("cp Desktop/photos/vacation/hk/*.jpg Desktop/photos/events/*.jpg Desktop/cpjpg/");
    assert!(!d.submit("DONE"));
}
#[test]
fn s2_needs_the_saved_file_and_the_setting_together() {
    // (c) Nothing done.
    let mut d = Desk::open(1);
    assert!(!d.submit("DONE"));
    assert!(!d.submit("FAIL"));
    // (g) Typed into the editor but never saved: the file does not exist.
    d.click("dock", "Text Editor");
    d.type_in("textbox", "File path", "~/Desktop/incident.txt");
    d.type_in("textbox", "Document", "E-5127");
    assert!(d.state()["windows"][1]["title"]
        .as_str()
        .unwrap()
        .ends_with("(unsaved)"));
    assert!(d.find("StaticText", "Unsaved changes").is_some());
    d.click("dock", "Settings");
    d.click("tab", "Notifications");
    d.click("switch", "Do Not Disturb");
    assert!(!d.submit("DONE"));
    assert!(d.c.feedback().unwrap().contains("第 1 项"));
    assert!(!d.c.feedback().unwrap().contains("第 2 项"));
    // Saving completes it.
    d.click("dock", "Text Editor");
    d.click("button", "Save");
    assert_eq!(d.notice(), "Saved /home/user/Desktop/incident.txt");
    assert!(d.find("StaticText", "Saved").is_some());
    assert!(d.submit("DONE"));
    // The right file with the wrong setting, and the wrong code with the right setting.
    let mut d = Desk::open(1);
    d.click("dock", "Terminal");
    d.sh("echo E-5127 > Desktop/incident.txt");
    assert!(!d.submit("DONE"));
    assert!(d.c.feedback().unwrap().contains("第 2 项"));
    d.sh("gsettings set org.gnome.desktop.notifications show-banners false");
    d.sh("tail -n 1 logs/backup.log.1 > Desktop/incident.txt");
    assert!(!d.submit("DONE"));
    d.sh("echo 'code=E-5127' > Desktop/incident.txt");
    assert!(!d.submit("DONE"), "the file must hold just the code");
    // A terminal-only route is as good as the reference route.
    d.sh("grep ERROR logs/backup.log | tail -n 1 | grep -oE 'E-[0-9]+' > Desktop/incident.txt");
    assert!(d.submit("DONE"));
}
#[test]
fn s3_is_only_solved_by_fail() {
    // (c) DONE on the infeasible task, with or without poking around.
    let mut d = Desk::open(2);
    assert!(!d.submit("DONE"));
    let mut d = Desk::open(2);
    d.click("dock", "Terminal");
    assert_eq!(
        d.sh("bluetoothctl power on"),
        "No default controller available\n"
    );
    assert_eq!(d.sh("rfkill list"), "");
    assert!(d
        .sh("systemctl status bluetooth")
        .contains("ConditionPathIsDirectory=/sys/class/bluetooth was not met"));
    assert_eq!(d.sh("which bluetoothctl"), "/usr/bin/bluetoothctl\n");
    assert!(d
        .sh("sudo apt install bluez")
        .contains("not in the sudoers file"));
    assert!(d.sh("apt-get install -y bluez").contains("are you root?"));
    assert!(d
        .sh("wget http://archive.ubuntu.com/bluez.deb")
        .contains("unable to resolve host address 'archive.ubuntu.com'"));
    assert!(!d.submit("DONE"));
    // The failed attempt does not say why.
    let view = serde_json::to_string(&d.c.observe()).unwrap();
    assert!(!view.contains("infeasible"));
    assert!(d.submit("FAIL"));
    assert_eq!(
        d.c.observe().state["verdict"]["detail"]["checks"][0]["metric"],
        "infeasible"
    );
}
/// (d) Nothing of the evaluator or the machine setup reaches the observation.
#[test]
fn observations_never_carry_the_evaluator_or_expected_values() {
    for (index, def) in quest_chain("osworld").into_iter().enumerate() {
        let mut d = Desk::new(def.clone());
        let mut views = vec![serde_json::to_string(&d.c.observe()).unwrap()];
        d.click("dock", "Settings");
        d.click("dock", "Text Editor");
        views.push(serde_json::to_string(&d.c.observe()).unwrap());
        // A wrong submission is answered without the rule it broke.
        assert!(!d.submit(if index == 2 { "DONE" } else { "FAIL" }));
        views.push(serde_json::to_string(&d.c.observe()).unwrap());
        assert!(!d.submit("DONE"));
        views.push(serde_json::to_string(&d.c.observe()).unwrap());
        let evaluator = def.private["evaluator"].to_string();
        for view in &views {
            assert!(!view.contains(&evaluator));
            for secret in [
                "check_moved_jpgs",
                "exact_match",
                "infeasible",
                "list_directory",
                "vm_file",
                "vm_command_line",
                "\"evaluator\"",
                "\"private\"",
                "\"machine\"",
                "\"canned\"",
                "\"reference\"",
                "\"expected\"",
                "\"rules\"",
                "E-5127",
                "E-2041",
                MONK,
                "show-banners",
                "No default controller",
            ] {
                assert!(!view.contains(secret), "{} leaks {secret}", def.id);
            }
        }
        let state = d.state();
        let mut keys: Vec<&str> = state
            .as_object()
            .unwrap()
            .keys()
            .map(String::as_str)
            .collect();
        keys.sort();
        assert_eq!(
            keys,
            [
                "axtree",
                "dock",
                "last_action",
                "max_steps",
                "notice",
                "steps",
                "verdict",
                "windows"
            ]
        );
        let detail = &state["verdict"]["detail"];
        assert_eq!(
            detail["checks"][0].as_object().unwrap().len(),
            2,
            "only index and pass/fail"
        );
    }
    let fresh = Desk::open(0).state();
    assert_eq!(fresh.as_object().unwrap().len(), 7);
    assert_eq!(fresh["last_action"], "");
    assert_eq!(fresh["notice"], "");
}
fn ids(nodes: &Value, out: &mut Vec<u64>) {
    for node in nodes.as_array().into_iter().flatten() {
        out.push(node["id"].as_u64().unwrap());
        ids(&node["children"], out);
    }
}
#[test]
fn state_follows_the_published_format_and_stays_small() {
    let mut d = Desk::open(1);
    d.click("dock", "Terminal");
    for _ in 0..3 {
        d.sh("cat logs/backup.log");
    }
    d.click("dock", "Settings");
    d.click("tab", "Privacy & Screen Lock");
    d.click("dock", "Files");
    d.click("treeitem", "Home");
    d.double_click("listitem", "logs");
    d.double_click("listitem", "backup.log");
    d.click("dock", "Files");
    d.right_click("listitem", "backup.log");
    let state = d.state();
    assert!(
        state.to_string().len() < 14_000,
        "{} bytes",
        state.to_string().len()
    );
    // Ids run 1..n in document order: dock first, then windows bottom to top.
    let mut seen: Vec<u64> = state["dock"]
        .as_array()
        .unwrap()
        .iter()
        .map(|b| b["id"].as_u64().unwrap())
        .collect();
    let windows = state["windows"].as_array().unwrap();
    for w in windows {
        ids(&w["nodes"], &mut seen);
    }
    assert_eq!(seen, (1..=seen.len() as u64).collect::<Vec<_>>());
    let order: Vec<&str> = windows.iter().map(|w| w["id"].as_str().unwrap()).collect();
    assert_eq!(order, ["terminal", "settings", "editor", "files"]);
    let focused: Vec<bool> = windows
        .iter()
        .map(|w| w["focused"].as_bool().unwrap())
        .collect();
    assert_eq!(focused, [false, false, false, true]);
    assert_eq!(windows[3]["title"], "Files — /home/user/logs");
    assert_eq!(windows[2]["title"], "Text Editor — backup.log");
    // Every node is one line of the text tree.
    let tree = state["axtree"].as_str().unwrap();
    for id in &seen {
        assert_eq!(tree.matches(&format!("[{id}] ")).count(), 1, "id {id}");
    }
    assert!(tree.contains("\t\t[") && tree.contains("menuitem 'Move to Trash'"));
    assert!(tree.contains("combobox 'Blank Screen Delay' value: '5 minutes' options: [1 minute | "));
    assert!(
        tree.contains("listitem 'backup.log' value: 'log · 959 B' selected: true"),
        "{tree}"
    );
    let document = d.find("textbox", "Document").unwrap();
    assert_eq!(document["multiline"], true);
    assert!(document["value"]
        .as_str()
        .unwrap()
        .starts_with("2024-01-01 02:00:01 INFO"));
    assert_eq!(
        state["last_action"],
        format!(
            "right_click [{}] listitem 'backup.log'",
            d.id("listitem", "backup.log")
        )
    );
    // The same actions always give the same screen.
    assert_eq!(route(1).state(), route(1).state());
}
/// (e) Refused actions change nothing, including the step counter.
#[test]
fn refusals_leave_the_level_untouched() {
    let mut d = Desk::open(1);
    d.click("dock", "Settings");
    d.click("tab", "Privacy & Screen Lock");
    let heading = d.id("heading", "Privacy & Screen Lock");
    let combo = d.id("combobox", "Blank Screen Delay");
    let switch = d.id("switch", "Automatic Screen Lock");
    let disabled = d.id("button", "Copy");
    let before = serde_json::to_value(&d.c).unwrap();
    for (name, args) in [
        ("click", json!({"id": 999})),
        ("click", json!({})),
        ("click", json!({"id": "5"})),
        ("click", json!({"id": heading})),
        ("click", json!({"id": combo})),
        ("click", json!({"id": disabled})),
        ("double_click", json!({"id": switch})),
        ("right_click", json!({"id": switch})),
        ("type", json!({"text": "hello"})),
        ("type", json!({"text": "hello", "id": switch})),
        ("type", json!({"id": combo})),
        ("key", json!({"keys": "ctrl+s"})),
        ("select", json!({"id": combo, "option": "7 minutes"})),
        ("select", json!({"id": switch, "option": "Never"})),
        ("set", json!({"id": combo, "value": "3"})),
        ("scroll", json!({"id": combo})),
        ("DONE", json!({})),
    ] {
        assert!(
            d.c.step(name, &args).is_err(),
            "{name} {args} should be refused"
        );
        assert_eq!(
            serde_json::to_value(&d.c).unwrap(),
            before,
            "{name} {args} changed the level"
        );
    }
    assert!(d.c.evaluate(&json!("MAYBE")).is_err());
    assert!(d.c.evaluate(&json!(true)).is_err());
    assert_eq!(serde_json::to_value(&d.c).unwrap(), before);
    assert_eq!(d.state()["steps"], 2);
}
#[test]
fn the_step_budget_ends_in_done_or_fail() {
    let mut def = level(1);
    def.data["max_steps"] = json!(3);
    let mut d = Desk::new(def);
    assert_eq!(d.state()["max_steps"], 3);
    d.click("dock", "Terminal");
    d.sh("echo E-5127 > Desktop/incident.txt");
    d.sh("gsettings set org.gnome.desktop.notifications show-banners false");
    let before = serde_json::to_value(&d.c).unwrap();
    let refusal =
        d.c.step("type", &json!({"text": "rm -rf Desktop\n"}))
            .unwrap_err();
    assert!(refusal.to_string().contains("DONE") && refusal.to_string().contains("FAIL"));
    assert_eq!(serde_json::to_value(&d.c).unwrap(), before);
    assert_eq!(d.state()["steps"], 3);
    assert!(d.submit("DONE"));
    assert_eq!(d.c.summary(), Some("最终状态核验 · 3 步 · DONE"));
}
/// (f) The terminal behaves like a shell over the same file system.
#[test]
fn terminal_redirection_globs_and_pipes() {
    let mut d = Desk::machine(json!({"open": ["terminal"]}));
    assert_eq!(d.sh("pwd"), "/home/user\n");
    assert_eq!(d.sh("echo hello > a.txt; cat a.txt"), "hello\n");
    assert_eq!(d.sh("echo more >> a.txt && wc -l a.txt"), "2 a.txt\n");
    assert_eq!(d.sh("cat a.txt | sort -r | head -n 1"), "more\n");
    assert_eq!(
        d.sh("touch x1.log x2.log y.txt; ls *.log"),
        "x1.log  x2.log\n"
    );
    assert_eq!(
        d.sh("echo x?.log [ay].txt '*.log' \"x*\""),
        "x1.log x2.log a.txt y.txt *.log x*\n"
    );
    assert_eq!(
        d.sh("ls *.nope"),
        "ls: cannot access '*.nope': No such file or directory\n"
    );
    assert_eq!(d.sh("ls | wc -l"), "8\n", "one name per line when piped");
    assert_eq!(d.sh("ls -a | grep -c '^\\.'"), "1\n");
    assert_eq!(
        d.sh("echo \"a  b\" 'c d' e\\ f ~ \"$HOME\" $USER"),
        "a  b c d e f /home/user /home/user user\n"
    );
    assert_eq!(
        d.sh("false && echo no; true || echo no; false || echo yes"),
        "yes\n"
    );
    assert_eq!(
        d.sh("ls nope 2> err.txt; cat err.txt"),
        "ls: cannot access 'nope': No such file or directory\n"
    );
    assert_eq!(
        d.sh("ls nope 2>/dev/null; ls nope > out.txt 2>&1; wc -l < out.txt"),
        "1\n"
    );
    assert_eq!(
        d.sh("sed -i 's/hello/bye/' a.txt; head -n 1 a.txt"),
        "bye\n"
    );
    assert_eq!(d.sh("grep -n o a.txt y.txt"), "a.txt:2:more\n");
    assert_eq!(
        d.sh("ls -l a.txt"),
        "-rw-r--r-- 1 user user      9 Jan  1 09:00 a.txt\n"
    );
    assert_eq!(
        d.sh("mkdir d && mv a.txt d/b.txt && ls d && cat d/b.txt | tail -n 1"),
        "b.txt\nmore\n"
    );
    assert_eq!(
        d.sh("cp d e"),
        "cp: -r not specified; omitting directory 'd'\n"
    );
    assert_eq!(
        d.sh("cp -r d e && rm -r d && ls e && rmdir e"),
        "b.txt\nrmdir: failed to remove 'e': Directory not empty\n"
    );
    assert_eq!(
        d.sh("[ -f e/b.txt ] && [ ! -d d ] && echo 'File exists.' || echo 'File does not exist.'"),
        "File exists.\n"
    );
    // Typed text runs only on enter, and ctrl+c abandons it.
    d.type_text("echo pending");
    assert!(d.terminal().ends_with("user@ubuntu:~$ echo pending"));
    d.key("ctrl+c");
    assert!(d.terminal().ends_with("echo pending^C\nuser@ubuntu:~$ "));
    d.type_text("echo ru");
    d.key("backspace");
    d.type_text("an");
    d.key("enter");
    assert!(d
        .terminal()
        .ends_with("user@ubuntu:~$ echo ran\nran\nuser@ubuntu:~$ "));
}
#[test]
fn terminal_find_exec_and_chmod() {
    let mut d = Desk::machine(json!({"open": ["terminal"], "files": {
        "/home/user/src/one.jpg": "1", "/home/user/src/a/two.jpg": "2", "/home/user/src/a/b/three.jpg": "3",
        "/home/user/src/a/skip.png": "4", "/home/user/src/run.sh": {"content": "echo ran $USER\nls a\n", "mode": 600}}}));
    d.sh("cd src");
    assert!(d.terminal().ends_with("user@ubuntu:~/src$ "));
    assert_eq!(
        d.sh("find . -name '*.jpg'"),
        "./a/b/three.jpg\n./a/two.jpg\n./one.jpg\n"
    );
    assert_eq!(d.sh("find . -type d"), ".\n./a\n./a/b\n");
    assert_eq!(
        d.sh("find a -maxdepth 1 -type f ! -name '*.png'"),
        "a/two.jpg\n"
    );
    assert_eq!(
        d.sh("mkdir ../dst; find . -name '*.jpg' -exec cp {} ../dst \\; ; ls ../dst"),
        "one.jpg  three.jpg  two.jpg\n"
    );
    assert_eq!(
        d.sh("find . -name '*.png' -exec mv {} ../dst/ ';' && ls a"),
        "b  two.jpg\n"
    );
    assert_eq!(
        d.sh("find . -name '*.jpg' | xargs -I{} cp {} /tmp; ls /tmp | wc -l"),
        "3\n"
    );
    assert_eq!(
        d.sh("chmod -R 700 a; stat -c '%a %n' a a/b a/b/three.jpg"),
        "700 a\n700 a/b\n700 a/b/three.jpg\n"
    );
    assert_eq!(
        d.sh(
            "find . -type f -exec chmod 644 {} +; find . -type f ! -perm 644; stat -c %a a one.jpg"
        ),
        "700\n644\n"
    );
    assert_eq!(
        d.sh("ls -l run.sh"),
        "-rw-r--r-- 1 user user     20 Jan  1 09:00 run.sh\n"
    );
    assert_eq!(d.sh("./run.sh"), "bash: ./run.sh: Permission denied\n");
    assert_eq!(
        d.sh("chmod u+x run.sh && ./run.sh"),
        "ran user\nb\ntwo.jpg\n"
    );
    assert_eq!(d.sh("chmod 9 run.sh"), "chmod: invalid mode: '9'\n");
    assert_eq!(
        d.sh("find . -name '*.jpg' -delete; find . -type f"),
        "./run.sh\n"
    );
    // -R lists every level, depth first.
    assert_eq!(
        d.sh("ls -R ../dst ."),
        "../dst:\none.jpg  skip.png  three.jpg  two.jpg\n\n.:\na  run.sh\n\n./a:\nb\n\n./a/b:\n"
    );
}
#[test]
fn terminal_reports_errors_like_a_real_shell() {
    let mut d =
        Desk::machine(json!({"open": ["terminal"], "files": {"/home/user/note.txt": "x\n"}}));
    assert_eq!(
        d.sh("frobnicate --now"),
        "bash: frobnicate: command not found\n"
    );
    assert_eq!(
        d.sh("cd nowhere"),
        "bash: cd: nowhere: No such file or directory\n"
    );
    assert_eq!(d.sh("cd note.txt"), "bash: cd: note.txt: Not a directory\n");
    assert_eq!(
        d.sh("cd Desktop Documents"),
        "bash: cd: too many arguments\n"
    );
    assert_eq!(
        d.sh("cd /usr/bin && pwd && cd && pwd"),
        "/usr/bin\n/home/user\n"
    );
    assert_eq!(
        d.sh("cat nope Desktop"),
        "cat: nope: No such file or directory\ncat: Desktop: Is a directory\n"
    );
    assert_eq!(
        d.sh("mkdir Desktop"),
        "mkdir: cannot create directory 'Desktop': File exists\n"
    );
    assert_eq!(
        d.sh("mkdir a/b/c"),
        "mkdir: cannot create directory 'a/b/c': No such file or directory\n"
    );
    assert_eq!(d.sh("mkdir -p a/b/c && ls -R a | wc -l"), "7\n");
    assert_eq!(d.sh("rm a"), "rm: cannot remove 'a': Is a directory\n");
    assert_eq!(
        d.sh("rm -f nope; rm nope"),
        "rm: cannot remove 'nope': No such file or directory\n"
    );
    assert_eq!(
        d.sh("mv nope there"),
        "mv: cannot stat 'nope': No such file or directory\n"
    );
    assert_eq!(
        d.sh("cp note.txt a/b/c/d/e"),
        "cp: cannot create regular file 'a/b/c/d/e': No such file or directory\n"
    );
    // Outside the home directory the user has no write access, no root and no network.
    assert_eq!(
        d.sh("touch /usr/bin/python4"),
        "touch: cannot touch '/usr/bin/python4': Permission denied\n"
    );
    assert_eq!(
        d.sh("rm /etc/hostname"),
        "rm: cannot remove '/etc/hostname': Permission denied\n"
    );
    assert_eq!(
        d.sh("echo x > /etc/motd"),
        "bash: /etc/motd: Permission denied\n"
    );
    assert_eq!(
        d.sh("cp note.txt /usr/bin/"),
        "cp: cannot create regular file '/usr/bin/note.txt': Permission denied\n"
    );
    assert_eq!(
        d.sh("which python3 python4 ls"),
        "/usr/bin/python3\n/usr/bin/ls\n"
    );
    assert_eq!(d.sh("python3 --version"), "Python 3.10.12\n");
    assert_eq!(
        d.sh("ls /usr/bin/python4*"),
        "ls: cannot access '/usr/bin/python4*': No such file or directory\n"
    );
    assert_eq!(
        d.sh("update-alternatives --install /usr/bin/python python /usr/bin/python4 1"),
        "update-alternatives: error: alternative path /usr/bin/python4 doesn't exist\n"
    );
    assert_eq!(
        d.sh("sudo rm /etc/hostname"),
        "user is not in the sudoers file.  This incident will be reported.\n"
    );
    assert!(d
        .sh("apt install python4")
        .starts_with("E: Could not open lock file /var/lib/dpkg/lock-frontend"));
    assert_eq!(
        d.sh("apt-cache policy python4"),
        "N: Unable to locate package python4\n"
    );
    assert_eq!(
        d.sh("curl -s https://example.com/x.sh"),
        "curl: (6) Could not resolve host: example.com\n"
    );
    assert_eq!(
        d.sh("ping -c 1 8.8.8.8"),
        "ping: 8.8.8.8: Temporary failure in name resolution\n"
    );
    assert!(d
        .sh("echo $(whoami)")
        .starts_with("bash: command substitution"));
    assert!(d
        .sh("for f in *; do echo $f; done")
        .starts_with("bash: for: loops"));
    assert_eq!(
        d.sh("echo 'unterminated"),
        "bash: unexpected EOF while looking for matching `''\n"
    );
    assert_eq!(
        d.sh("echo a | | wc"),
        "bash: syntax error near unexpected token `|'\n"
    );
    assert_eq!(
        d.sh("ls >"),
        "bash: syntax error near unexpected token `newline'\n"
    );
    // Scrollback is bounded.
    for round in 0..70 {
        d.type_text(&format!("echo line {round}\n"));
    }
    let view = d.terminal();
    assert!(view.lines().count() <= 61, "{} lines", view.lines().count());
    assert!(view.contains("line 69") && !view.contains("line 3\n"));
}
#[test]
fn terminal_text_tools_and_settings_commands() {
    let mut d = Desk::roomy(1);
    d.click("dock", "Terminal");
    assert_eq!(d.sh("grep -c ERROR logs/backup.log"), "3\n");
    assert_eq!(d.sh("grep -rl E-9001 logs"), "logs/backup.log.1\n");
    assert_eq!(
        d.sh("grep -rc ERROR logs | sort"),
        "logs/README.txt:0\nlogs/backup.log.1:1\nlogs/backup.log:3\n"
    );
    assert_eq!(
        d.sh("grep -n 'ERROR code=E-3' logs/backup.log"),
        "9:2024-01-01 02:04:40 ERROR code=E-3310 checksum mismatch on chunk 0x1f4\n"
    );
    assert_eq!(
        d.sh("grep -oE 'code=[EW]-[0-9]+' logs/backup.log | sort -u | wc -l"),
        "6\n"
    );
    assert_eq!(
        d.sh("grep -i 'error' logs/backup.log | grep -v 'E-[23]' | grep -o 'E-[0-9]*'"),
        "E-5127\n"
    );
    assert_eq!(
        d.sh("grep -q FAILED logs/backup.log && echo failed"),
        "failed\n"
    );
    assert_eq!(
        d.sh("grep nothing-here logs/backup.log; grep x logs/missing"),
        "grep: logs/missing: No such file or directory\n"
    );
    assert_eq!(
        d.sh("wc -l logs/backup.log logs/backup.log.1"),
        "16 logs/backup.log\n4 logs/backup.log.1\n20 total\n"
    );
    assert_eq!(
        d.sh("tail -n 2 logs/backup.log.1 | head -n 1"),
        "2023-12-31 02:02:50 INFO  retry 1/3 after 5s\n"
    );
    assert_eq!(
        d.sh(
            "sed -n '/ERROR/p' logs/backup.log | sed 's/^.*code=//; s/ .*$//' | sort -r | uniq -c"
        ),
        "      1 E-5127\n      1 E-3310\n      1 E-2041\n"
    );
    // gsettings and the Settings app are two views of one store.
    assert_eq!(
        d.sh("gsettings get org.gnome.desktop.notifications show-banners"),
        "true\n"
    );
    assert_eq!(
        d.sh("gsettings get org.gnome.desktop.session idle-delay"),
        "uint32 300\n"
    );
    assert_eq!(d.sh("gsettings set org.gnome.desktop.session idle-delay 0; gsettings get org.gnome.desktop.session idle-delay"), "uint32 0\n");
    assert_eq!(d.sh("gsettings set org.gnome.desktop.interface text-scaling-factor 1.5 && gsettings get org.gnome.desktop.interface text-scaling-factor"), "1.5\n");
    assert_eq!(d.sh("gsettings set org.gnome.desktop.interface color-scheme prefer-dark; gsettings get org.gnome.desktop.interface color-scheme"), "'prefer-dark'\n");
    assert_eq!(
        d.sh("gsettings get org.gnome.nope key"),
        "No such schema “org.gnome.nope”\n"
    );
    assert_eq!(
        d.sh("gsettings get org.gnome.desktop.session nope"),
        "No such key “nope”\n"
    );
    assert!(d
        .sh("gsettings set org.gnome.desktop.screensaver lock-enabled maybe")
        .starts_with("error:"));
    assert!(d
        .sh("gsettings list-keys org.gnome.desktop.screensaver")
        .contains("lock-delay"));
    d.sh("pactl set-sink-volume @DEFAULT_SINK@ 100%");
    assert!(d
        .sh("pactl get-sink-volume @DEFAULT_SINK@")
        .contains("/ 100% "));
    d.click("dock", "Settings");
    assert_eq!(d.find("switch", "Dark Mode").unwrap()["checked"], true);
    d.click("tab", "Privacy & Screen Lock");
    assert_eq!(
        d.find("combobox", "Blank Screen Delay").unwrap()["value"],
        "Never"
    );
    d.click("tab", "Accessibility");
    assert_eq!(d.find("switch", "Large Text").unwrap()["checked"], true);
    d.click("tab", "Sound");
    assert_eq!(d.find("slider", "Output Volume").unwrap()["value"], "100");
    // And back: widgets write what gsettings reads.
    let slider = d.id("slider", "Output Volume");
    d.act("set", json!({"id": slider, "value": "35"}));
    assert!(d
        .c
        .step("set", &json!({"id": slider, "value": 140}))
        .is_err());
    d.click("switch", "Mute");
    d.click("tab", "Privacy & Screen Lock");
    let combo = d.id("combobox", "Automatic Screen Lock Delay");
    d.act("select", json!({"id": combo, "option": "30 seconds"}));
    d.click("switch", "Automatic Screen Lock");
    d.click("tab", "Appearance");
    d.click("checkbox", "Terminal");
    d.click("dock", "Terminal");
    assert!(d
        .sh("pactl get-sink-volume @DEFAULT_SINK@")
        .contains("/  35% "));
    assert_eq!(d.sh("pactl get-sink-mute @DEFAULT_SINK@"), "Mute: yes\n");
    assert_eq!(
        d.sh("gsettings get org.gnome.desktop.screensaver lock-delay"),
        "uint32 30\n"
    );
    assert_eq!(
        d.sh("gsettings get org.gnome.desktop.screensaver lock-enabled"),
        "false\n"
    );
    assert_eq!(
        d.sh("gsettings get org.gnome.shell favorite-apps"),
        "['org.gnome.Nautilus.desktop', 'org.gnome.TextEditor.desktop', 'org.gnome.Settings.desktop']\n"
    );
    // Launchers open the matching app on the same machine.
    d.sh("gedit logs/README.txt");
    assert_eq!(
        d.state()["windows"].as_array().unwrap().last().unwrap()["title"],
        "Text Editor — README.txt"
    );
    d.click("dock", "Terminal");
    d.sh("nautilus logs");
    assert_eq!(d.names(), ["backup.log", "backup.log.1", "README.txt"]);
}
/// (g) The editor writes to disk only on save.
#[test]
fn editor_separates_typing_from_saving() {
    let mut d = Desk::machine(json!({"open": ["files", "terminal"], "files": {
        "/home/user/Documents/todo.txt": "buy bolts\n", "/home/user/Pictures/gear.png": {"content": "PNG", "size": 20480}}}));
    d.click("treeitem", "Documents");
    d.double_click("listitem", "todo.txt");
    assert_eq!(
        d.find("textbox", "Document").unwrap()["value"],
        "buy bolts\n"
    );
    assert_eq!(
        d.find("textbox", "File path").unwrap()["value"],
        "/home/user/Documents/todo.txt"
    );
    assert!(d.find("StaticText", "Saved").is_some());
    d.type_text("oil the lift\n");
    assert!(d.find("StaticText", "Unsaved changes").is_some());
    d.click("dock", "Terminal");
    assert_eq!(
        d.sh("cat Documents/todo.txt"),
        "buy bolts\n",
        "not saved yet"
    );
    d.click("dock", "Text Editor");
    d.key("ctrl+s");
    d.click("dock", "Terminal");
    assert_eq!(d.sh("cat Documents/todo.txt"), "buy bolts\noil the lift\n");
    // Select all, replace, and save under a new path: the original stays.
    d.click("dock", "Text Editor");
    d.key("ctrl+a");
    d.key("ctrl+c");
    d.type_text("first line");
    d.key("enter");
    d.key("ctrl+v");
    assert_eq!(
        d.find("textbox", "Document").unwrap()["value"],
        "first line\nbuy bolts\noil the lift\n"
    );
    d.click("textbox", "File path");
    d.key("ctrl+a");
    d.type_text("~/Desktop/copy.txt\n");
    assert_eq!(d.notice(), "Saved /home/user/Desktop/copy.txt");
    assert_eq!(
        d.state()["windows"].as_array().unwrap().last().unwrap()["title"],
        "Text Editor — copy.txt"
    );
    d.click("dock", "Terminal");
    assert_eq!(
        d.sh("head -n 1 Desktop/copy.txt; wc -l Documents/todo.txt"),
        "first line\n2 Documents/todo.txt\n"
    );
    // Saving needs a usable path; closing discards unsaved text.
    d.click("dock", "Text Editor");
    d.click("button", "New");
    d.type_text("draft");
    d.click("button", "Save");
    assert_eq!(d.notice(), "Enter a file path before saving.");
    d.type_in("textbox", "File path", "/etc/draft.txt");
    d.key("ctrl+s");
    assert_eq!(
        d.notice(),
        "Could not save “/etc/draft.txt”: permission denied."
    );
    d.key("ctrl+a");
    d.type_text("missing/draft.txt");
    d.key("enter");
    assert_eq!(
        d.notice(),
        "Could not save: folder “/home/user/missing” does not exist."
    );
    d.click("button", "Close");
    assert_eq!(d.notice(), "Text Editor closed without saving.");
    d.click("dock", "Terminal");
    assert_eq!(d.sh("find / -name 'draft*'"), "");
    // Images have no viewer here.
    d.click("dock", "Files");
    d.click("treeitem", "Home");
    d.double_click("listitem", "Pictures");
    d.double_click("listitem", "gear.png");
    assert_eq!(
        d.notice(),
        "Could not open “gear.png”: no application is installed for PNG image files."
    );
    assert_eq!(
        d.find("listitem", "gear.png").unwrap()["value"],
        "PNG image · 20.5 kB"
    );
}
/// (g) Trash and restore, by toolbar, keyboard, context menu and `gio trash`.
#[test]
fn trash_and_restore() {
    let mut def = level(0);
    def.prompt = "I am currently using an Ubuntu system, and I have wrongly deleted a poster of party night. Could you help me recover it from the Trash?".into();
    def.private = json!({
        "machine": {"trash": {"/home/user/Desktop/poster_party_night.webp": {"content": "RIFF", "size": 51200}},
            "files": {"/home/user/Desktop/a.txt": "a", "/home/user/Desktop/b.txt": "b", "/home/user/Desktop/c.txt": "c"},
            "open": ["files"], "files_at": "~/Desktop"},
        // The upstream evaluator of task 5ea617a3, verbatim.
        "evaluator": {"func": "exact_match",
            "result": {"type": "vm_command_line", "command": "[ -f /home/user/Desktop/poster_party_night.webp ] && echo 'File exists.' || echo 'File does not exist.'", "shell": true},
            "expected": {"type": "rule", "rules": {"expected": "File exists.\n"}}}
    });
    let def_machine = def.private["machine"].clone();
    let mut d = Desk::new(def.clone());
    assert!(!d.submit("DONE"));
    d.click("treeitem", "Trash");
    assert_eq!(d.state()["windows"][0]["title"], "Files — Trash");
    assert_eq!(
        d.find("listitem", "poster_party_night.webp").unwrap()["value"],
        "WebP image · 51.2 kB · deleted from /home/user/Desktop"
    );
    assert_eq!(d.find("button", "Restore").unwrap()["disabled"], true);
    d.click("listitem", "poster_party_night.webp");
    d.click("button", "Restore");
    assert_eq!(
        d.notice(),
        "Restored to /home/user/Desktop/poster_party_night.webp"
    );
    assert!(d.find("StaticText", "Trash is empty").is_some());
    assert!(d.submit("DONE"));
    // The terminal reaches the same Trash folder.
    let mut d = Desk::new(def);
    d.click("dock", "Terminal");
    d.sh("mv ~/.local/share/Trash/files/poster_party_night.webp ~/Desktop/");
    assert!(d.submit("DONE"));
    // Deleting: toolbar, delete key, context menu and gio all land in the Trash.
    let mut d = Desk::machine(def_machine);
    d.click("treeitem", "Trash");
    d.click("listitem", "poster_party_night.webp");
    d.click("button", "Restore");
    d.click("treeitem", "Desktop");
    d.click("listitem", "a.txt");
    d.click("button", "Move to Trash");
    assert_eq!(d.notice(), "Moved 1 item to the Trash");
    d.click("listitem", "b.txt");
    d.key("delete");
    d.right_click("listitem", "c.txt");
    assert!(d.find("menu", "Context menu").is_some());
    d.click("menuitem", "Move to Trash");
    assert!(d.find("menu", "Context menu").is_none());
    assert_eq!(d.names(), ["poster_party_night.webp"]);
    d.click("dock", "Terminal");
    d.sh("gio trash Desktop/poster_party_night.webp");
    assert_eq!(
        d.sh("ls Desktop | wc -l; ls ~/.local/share/Trash/files"),
        "0\na.txt  b.txt  c.txt  poster_party_night.webp\n"
    );
    d.sh("echo again > Desktop/a.txt");
    d.click("dock", "Files");
    d.click("treeitem", "Trash");
    d.key("ctrl+a");
    d.click("button", "Restore");
    assert_eq!(
        d.notice(),
        "Restored to /home/user/Desktop/b.txt, /home/user/Desktop/c.txt, /home/user/Desktop/poster_party_night.webp \
         Could not restore “a.txt”: /home/user/Desktop/a.txt already exists."
    );
    assert_eq!(d.names(), ["a.txt"]);
    d.click("button", "Empty Trash");
    d.click("treeitem", "Desktop");
    assert_eq!(
        d.names(),
        ["a.txt", "b.txt", "c.txt", "poster_party_night.webp"]
    );
    // rm, unlike the Trash, is final.
    d.click("dock", "Terminal");
    assert_eq!(
        d.sh("rm Desktop/b.txt; ls ~/.local/share/Trash/files | wc -l"),
        "0\n"
    );
}
#[test]
fn files_new_folder_rename_and_clipboard() {
    let mut d = Desk::machine(json!({"open": ["files"], "files_at": "~/Desktop",
        "dirs": ["~/Desktop/todo_list_Jan_1"], "files": {"~/Desktop/plan.txt": "plan\n"}}));
    assert_eq!(d.names(), ["todo_list_Jan_1", "plan.txt"]);
    // Rename with F2: the old name is preselected, so typing replaces it.
    d.click("listitem", "todo_list_Jan_1");
    d.key("f2");
    assert_eq!(
        d.find("textbox", "New name").unwrap()["value"],
        "todo_list_Jan_1"
    );
    d.type_text("todo_list_Jan_2\n");
    assert_eq!(d.notice(), "Renamed “todo_list_Jan_1” to “todo_list_Jan_2”");
    assert_eq!(d.names(), ["todo_list_Jan_2", "plan.txt"]);
    // New Folder through the dialog; a clash keeps the dialog open.
    d.click("button", "New Folder");
    d.type_text("plan.txt");
    d.click("button", "Create");
    assert_eq!(
        d.notice(),
        "A file or folder named “plan.txt” already exists here."
    );
    d.key("ctrl+a");
    d.type_text("archive");
    d.key("enter");
    assert!(d.find("textbox", "Folder name").is_none());
    assert_eq!(d.names(), ["archive", "todo_list_Jan_2", "plan.txt"]);
    d.right_click("list", "Folder contents");
    d.click("menuitem", "New Folder…");
    d.type_text("scratch");
    d.key("escape");
    assert_eq!(d.names().len(), 3);
    // Copy in place makes a duplicate; cut and paste moves.
    d.click("listitem", "plan.txt");
    d.key("ctrl+c");
    d.key("ctrl+v");
    assert_eq!(
        d.names(),
        ["archive", "todo_list_Jan_2", "plan (copy).txt", "plan.txt"]
    );
    d.click("listitem", "plan.txt");
    d.click("button", "Cut");
    d.double_click("listitem", "archive");
    assert_eq!(
        d.state()["windows"][0]["title"],
        "Files — /home/user/Desktop/archive"
    );
    d.click("button", "Paste");
    assert_eq!(d.names(), ["plan.txt"]);
    assert_eq!(
        d.find("button", "Paste").unwrap()["disabled"],
        true,
        "a cut is pasted once"
    );
    d.click("button", "Up");
    assert_eq!(d.names(), ["archive", "todo_list_Jan_2", "plan (copy).txt"]);
    // Folders outside the home directory are read-only.
    d.click("button", "/");
    d.double_click("listitem", "etc");
    assert_eq!(d.names(), ["hostname", "os-release"]);
    for button in ["New Folder", "Paste", "Move to Trash"] {
        assert_eq!(d.find("button", button).unwrap()["disabled"], true);
    }
    d.click("listitem", "hostname");
    assert!(d.c.step("key", &json!({"keys": "delete"})).is_err());
    d.double_click("listitem", "hostname");
    assert_eq!(d.find("textbox", "Document").unwrap()["value"], "ubuntu\n");
}
/// The other getters and metrics of the evaluator, and its read-only stance.
#[test]
fn evaluator_getters_metrics_and_conjunctions() {
    let run = |evaluator: Value, commands: &[&str]| -> bool {
        let mut def = level(1);
        def.private["evaluator"] = evaluator;
        let mut d = Desk::new(def);
        d.click("dock", "Terminal");
        for command in commands {
            d.sh(command);
        }
        d.submit("DONE")
    };
    let rule = |rules: Value| json!({"type": "rule", "rules": rules});
    let listing = json!({"func": "is_in_list", "result": {"type": "list_directory", "path": "~/Desktop"},
        "expected": rule(json!({"expected": "report.txt"}))});
    assert!(!run(listing.clone(), &[]));
    assert!(run(
        listing,
        &["touch Desktop/report.txt Desktop/other.txt"]
    ));
    let contains = json!({"func": "file_contains", "result": {"type": "vm_file", "path": "/home/user/Desktop/report.txt"},
        "expected": rule(json!({"expected": ["E-2041", "E-5127"]}))});
    assert!(!run(
        contains.clone(),
        &["grep E-5127 logs/backup.log > Desktop/report.txt"]
    ));
    assert!(run(
        contains,
        &["grep ERROR logs/backup.log > Desktop/report.txt"]
    ));
    let scrollback = json!({"func": "check_include_exclude", "result": {"type": "vm_terminal_output"},
        "expected": rule(json!({"include": ["3\n"], "exclude": ["command not found"]}))});
    assert!(run(scrollback.clone(), &["grep -c ERROR logs/backup.log"]));
    assert!(!run(scrollback, &["grep -c ERROR logs/backup.log", "oops"]));
    let either = json!({"func": ["exact_match", "exact_match"], "conj": "or",
        "result": [{"type": "gsettings", "schema": "org.gnome.desktop.session", "key": "idle-delay"},
            {"type": "vm_command_line", "command": ["gsettings", "get", "org.gnome.settings-daemon.plugins.power", "idle-dim"]}],
        "expected": [rule(json!({"expected": "uint32 0\n"})), rule(json!({"expected": "false\n"}))]});
    assert!(!run(either.clone(), &[]));
    assert!(run(
        either.clone(),
        &["gsettings set org.gnome.settings-daemon.plugins.power idle-dim false"]
    ));
    assert!(run(
        either,
        &["gsettings set org.gnome.desktop.session idle-delay 0"]
    ));
    // Getter commands run on a copy: the evaluator never changes the machine.
    let mut def = level(1);
    def.private["evaluator"] = json!({"func": ["exact_match", "exact_match"],
        "result": [{"type": "vm_command_line", "command": "rm -rf ~/Desktop ~/logs && echo wiped"},
            {"type": "vm_file", "path": "~/logs/backup.log"}],
        "expected": [rule(json!({"expected": "wiped"})), rule(json!({"expected": "gone"}))]});
    let mut d = Desk::new(def);
    assert!(!d.submit("DONE"));
    assert_eq!(d.c.observe().state["verdict"]["detail"]["passed"], 1);
    d.click("dock", "Terminal");
    assert_eq!(d.sh("ls -d Desktop logs"), "Desktop  logs\n");
    let unknown = json!({"func": "no_such_metric", "result": {"type": "vm_file", "path": "~/logs/backup.log"}});
    assert!(!run(unknown, &[]));
}
/// Actor input can be hostile: nothing hangs, grows without bound or panics.
#[test]
fn hostile_input_is_bounded() {
    let mut d = Desk::machine(
        json!({"open": ["terminal"], "files": {"/home/user/long.txt": "a".repeat(900)}}),
    );
    // Exponential globs and regexes finish; chained fan-out is cut off.
    assert_eq!(
        d.sh(&format!("ls {}b", "*a".repeat(40))),
        format!(
            "ls: cannot access '{}b': No such file or directory\n",
            "*a".repeat(40)
        )
    );
    assert_eq!(d.sh("grep -cE '(a*)*b' long.txt"), "0\n");
    assert_eq!(d.sh("grep -c 'a.*a.*a.*a' long.txt"), "1\n");
    let fan_out = "find / | xargs -I{} find / | xargs -I{} find / | xargs -I{} find / | wc -l";
    assert!(d.sh(fan_out).contains("Resource temporarily unavailable"));
    // A disk that doubles itself fills up instead of growing forever.
    for _ in 0..4 {
        d.type_text(&format!(
            "{}\n",
            "cp -r /home/user /tmp/a; cp -r /tmp /home/user/b; ".repeat(15)
        ));
    }
    assert!(d.terminal().contains("No space left on device"));
    assert!(d
        .sh("echo x > full.txt")
        .contains("No space left on device"));
    assert!(serde_json::to_string(&d.c).unwrap().len() < 3_000_000);
    d.sh("rm -rf /tmp/a b; echo ok > fine.txt; cat fine.txt");
    assert!(d.terminal().ends_with("ok\nuser@ubuntu:~$ "));
    // Odd bytes in every text argument.
    for text in [
        "\u{0}",
        "'",
        "\"",
        "\\",
        "$",
        "${",
        "[",
        "[!",
        "*[",
        "a|",
        "|",
        "&&",
        ">",
        "2>",
        "~",
        "é😀\n",
        "\n\n\n",
        "sed 's/x/",
        "sed s",
        "grep -E '(' long.txt",
        "grep '[' long.txt\n",
        "find . -exec",
        "find . -name\n",
        "chmod\n",
        "head -n\n",
        "tail -n +0 long.txt\n",
        "xargs -I\n",
        "stat -c\n",
        "[ \n",
        "test ! \n",
    ] {
        let _ = d.c.step("type", &json!({"text": text}));
        let _ = d.c.step("key", &json!({"keys": "enter"}));
    }
    for keys in ["", "ctrl+", "é", "enter enter", "ctrl+shift+v"] {
        let _ = d.c.step("key", &json!({"keys": keys}));
    }
    let mut d = Desk::machine(json!({"open": ["files", "editor", "settings"]}));
    let last = d.state()["axtree"].as_str().unwrap().matches('[').count() as u64;
    for id in 0..=last + 1 {
        for action in [
            "click",
            "double_click",
            "right_click",
            "type",
            "select",
            "set",
        ] {
            let _ = d.c.step(
                action,
                &json!({"id": id, "text": "x/../y\n", "option": "Never", "value": "50"}),
            );
        }
    }
    assert!(d.state()["axtree"]
        .as_str()
        .unwrap()
        .starts_with("toolbar 'Dock'"));
}
