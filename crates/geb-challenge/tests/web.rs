//! The WebArena level: a simulated admin site driven through id-based browser
//! actions and judged by `string_match` / `url_match` / `program_html`.
use geb_challenge::{quest_chain, Challenge, Definition, NativeChallenge};
use geb_protocol::Action;
use serde_json::{json, Value};

const BASE: &str = "http://bazaar.geb/admin";

fn level(n: usize) -> Definition {
    let chain = quest_chain("webarena");
    assert_eq!(chain.len(), 3);
    chain[n - 1].clone()
}
fn open(n: usize) -> NativeChallenge {
    NativeChallenge::new(level(n), 7)
}
fn flatten<'a>(node: &'a Value, out: &mut Vec<&'a Value>) {
    out.push(node);
    for child in node["children"].as_array().into_iter().flatten() {
        flatten(child, out);
    }
}
/// A browser session that addresses elements the way a person reads them
/// (role + accessible name) and records the id-based actions it sends.
struct Driver {
    c: NativeChallenge,
    script: Vec<Value>,
}
impl Driver {
    fn new(c: NativeChallenge) -> Self {
        Self { c, script: vec![] }
    }
    fn state(&self) -> Value {
        self.c.observe().state
    }
    fn url(&self) -> String {
        self.state()["url"].as_str().unwrap().to_owned()
    }
    fn all(&self) -> Vec<Value> {
        let state = self.state();
        let mut out = vec![];
        flatten(&state["nodes"][0], &mut out);
        out.into_iter().cloned().collect()
    }
    fn find(&self, role: &str, name: &str) -> Option<Value> {
        self.all()
            .into_iter()
            .find(|n| n["role"] == role && n["name"] == name)
    }
    fn node(&self, role: &str, name: &str) -> Value {
        self.find(role, name)
            .unwrap_or_else(|| panic!("no {role} '{name}' on {}", self.url()))
    }
    fn id(&self, role: &str, name: &str) -> u64 {
        self.node(role, name)["id"].as_u64().unwrap()
    }
    /// Texts on the page that start with `prefix`, with the prefix removed.
    fn fact(&self, prefix: &str) -> String {
        self.all()
            .iter()
            .find_map(|n| n["name"].as_str()?.strip_prefix(prefix).map(str::to_owned))
            .unwrap_or_else(|| panic!("no text '{prefix}…' on {}", self.url()))
    }
    /// Data rows of a table as cell texts (a linked cell reads as its link).
    fn rows(&self, table: &str) -> Vec<Vec<String>> {
        let table = self.node("table", table);
        table["children"]
            .as_array()
            .unwrap()
            .iter()
            .skip(1)
            .map(|row| {
                row["children"]
                    .as_array()
                    .unwrap()
                    .iter()
                    .map(|cell| {
                        let own = cell["name"].as_str().unwrap();
                        if own.is_empty() {
                            cell["children"][0]["name"]
                                .as_str()
                                .unwrap_or("")
                                .to_owned()
                        } else {
                            own.to_owned()
                        }
                    })
                    .collect()
            })
            .collect()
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
    fn fill(&mut self, name: &str, text: &str) {
        let id = self.id("textbox", name);
        self.act("type", json!({"id": id, "text": text}));
    }
    fn choose(&mut self, name: &str, option: &str) {
        let id = self.id("combobox", name);
        self.act("select", json!({"id": id, "option": option}));
    }
    fn goto(&mut self, path: &str) {
        self.act("goto", json!({"url": format!("{BASE}{path}")}));
    }
    fn stop(&mut self, answer: &str) -> bool {
        self.c.evaluate(&json!(answer)).unwrap()
    }
}
/// Solve a level by reading the pages; returns the answer to submit.
fn solve(n: usize, d: &mut Driver) -> String {
    match n {
        1 => {
            d.click("link", "Reports");
            d.click("link", "Bestsellers");
            d.fill("From", "2022-01-01");
            d.fill("To", "2022-12-31");
            d.click("button", "Show Report");
            d.rows("Bestsellers")[0][0].clone()
        }
        2 => {
            d.click("link", "Sales");
            d.choose("Status", "Canceled");
            d.click("button", "Search");
            d.click("columnheader", "Purchase Date");
            d.click("columnheader", "Purchase Date");
            let newest = d.rows("Orders")[0].clone();
            d.click("link", &newest[0]);
            let email = d.fact("Email: ");
            d.click("link", &newest[2]);
            format!("{}, {email}, {}", newest[2], d.fact("Phone: "))
        }
        3 => {
            d.click("link", "Catalog");
            d.click("link", "Trailhead 45L Backpack");
            let price = d.node("textbox", "Price")["value"]
                .as_str()
                .unwrap()
                .to_owned();
            let cents: u64 = price.replace('.', "").parse().unwrap();
            let reduced = cents * 85 / 100;
            d.fill("Price", &format!("{}.{:02}", reduced / 100, reduced % 100));
            d.click("button", "Save");
            d.click("link", "Catalog");
            d.click("link", "Kestrel Camp Stove");
            d.choose("Status", "Disabled");
            d.click("button", "Save");
            String::new()
        }
        _ => unreachable!(),
    }
}
/// Regenerates the `reference` scripts of the level pack:
/// `cargo test -p geb-challenge --test web -- --ignored --nocapture print_reference`
#[test]
#[ignore]
fn print_reference_scripts() {
    let mut all = serde_json::Map::new();
    for n in 1..=3 {
        let mut d = Driver::new(open(n));
        let answer = solve(n, &mut d);
        d.script.push(json!({"submit": answer}));
        all.insert(format!("webarena-s{n}"), Value::Array(d.script));
    }
    println!("REFERENCES {}", Value::Object(all));
}

#[test]
fn reference_scripts_replay_to_success() {
    for n in 1..=3 {
        let mut c = open(n);
        let mut actions = 0;
        let solved = loop {
            match c
                .reference_action()
                .expect("reference ends with a submission")
            {
                Action::TaskAction { name, args } => {
                    c.step(&name, &args)
                        .unwrap_or_else(|e| panic!("s{n} step {actions}: {name} {args}: {e}"));
                    actions += 1;
                }
                Action::SubmitAnswer { answer } => break c.evaluate(&answer).unwrap(),
                other => panic!("unexpected reference action {other:?}"),
            }
        };
        assert!(solved, "s{n}: {:?}", c.feedback());
        assert!(
            actions >= 5,
            "s{n} must need real navigation, took {actions}"
        );
        assert!(c.summary().unwrap().ends_with(&format!("{actions} 步")));
    }
}
#[test]
fn reference_scripts_are_the_recorded_walkthroughs() {
    for n in 1..=3 {
        let mut d = Driver::new(open(n));
        let answer = solve(n, &mut d);
        d.script.push(json!({"submit": answer}));
        assert_eq!(d.script, level(n).reference, "s{n}: regenerate the pack");
        assert!(d.stop(&answer));
    }
}
#[test]
fn levels_carry_the_webarena_task_shape() {
    for n in 1..=3 {
        let def = level(n);
        assert_eq!(def.id, format!("webarena-s{n}"));
        assert_eq!(def.kind, "web");
        assert_eq!(def.data["start_url"], format!("{BASE}/dashboard"));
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
                "type",
                "select",
                "goto",
                "go_back",
                "go_forward",
                "stop"
            ]
        );
        assert!(!def.private["eval"]["eval_types"]
            .as_array()
            .unwrap()
            .is_empty());
        assert!((2..=3).contains(&def.hints.len()));
    }
    // All three levels run on the same store.
    assert_eq!(level(1).private["site"], level(2).private["site"]);
    assert_eq!(level(2).private["site"], level(3).private["site"]);
}

#[test]
fn observation_has_the_documented_shape() {
    let d = Driver::new(open(1));
    let state = d.state();
    let mut keys: Vec<&str> = state
        .as_object()
        .unwrap()
        .keys()
        .map(String::as_str)
        .collect();
    keys.sort_unstable();
    assert_eq!(
        keys,
        [
            "axtree",
            "back",
            "forward",
            "last_action",
            "max_steps",
            "nodes",
            "notice",
            "steps",
            "title",
            "url"
        ]
    );
    assert_eq!(state["url"], format!("{BASE}/dashboard"));
    assert_eq!(state["title"], "Dashboard / Bazaar Admin");
    assert_eq!(state["steps"], 0);
    assert_eq!(state["max_steps"], 30);
    assert_eq!(state["last_action"], "");
    assert_eq!(state["nodes"].as_array().unwrap().len(), 1);
    assert_eq!(state["nodes"][0]["role"], "RootWebArea");
    assert_eq!(state["nodes"][0]["name"], state["title"]);
    let axtree = state["axtree"].as_str().unwrap();
    assert!(axtree.starts_with("[1] RootWebArea 'Dashboard / Bazaar Admin'\n\t[2] banner ''"));
    let catalog = d.node("link", "Catalog");
    assert_eq!(catalog["href"], format!("{BASE}/catalog/products"));
    assert!(axtree.contains(&format!("\t\t[{}] link 'Catalog'\n", catalog["id"])));
}
#[test]
fn every_page_is_a_numbered_tree_of_bounded_size() {
    let roles = [
        "RootWebArea",
        "banner",
        "navigation",
        "main",
        "heading",
        "link",
        "button",
        "textbox",
        "combobox",
        "checkbox",
        "table",
        "row",
        "columnheader",
        "cell",
        "StaticText",
        "list",
        "listitem",
        "form",
        "group",
        "alert",
    ];
    let mut d = Driver::new(open(1));
    for path in [
        "/dashboard",
        "/sales/orders",
        "/sales/orders?page=2&sort=total&dir=desc",
        "/sales/orders/000000133",
        "/catalog/products",
        "/catalog/products/4",
        "/customers",
        "/customers/6",
        "/marketing/reviews",
        "/marketing/reviews?page=2&sort=rating&dir=desc",
        "/marketing/reviews/12",
        "/reports",
        "/reports/bestsellers?from=2022-01-01&to=2022-12-31",
        "/reports/search-terms",
        "/no/such/page",
    ] {
        d.goto(path);
        let state = d.state();
        let all = d.all();
        for (i, node) in all.iter().enumerate() {
            assert_eq!(node["id"], i + 1, "{path}: ids follow document order");
            assert!(
                roles.contains(&node["role"].as_str().unwrap()),
                "{path}: {node}"
            );
            assert!(node["name"].is_string());
            assert_eq!(node.get("href").is_some(), node["role"] == "link", "{path}");
        }
        let axtree = state["axtree"].as_str().unwrap();
        assert_eq!(axtree.lines().count(), all.len(), "{path}");
        let size = serde_json::to_string(&state["nodes"]).unwrap().len();
        assert!(size < 14_000, "{path} renders {size} bytes of nodes");
        // Every page keeps the site navigation, the 404 page included.
        for menu in [
            "Dashboard",
            "Sales",
            "Catalog",
            "Customers",
            "Marketing",
            "Reports",
        ] {
            assert!(d.find("link", menu).is_some(), "{path} lacks {menu}");
        }
    }
    assert_eq!(d.state()["title"], "404 Not Found / Bazaar Admin");
    assert_eq!(d.url(), format!("{BASE}/no/such/page"));
}
#[test]
fn axtree_prints_controls_in_webarena_format() {
    let mut d = Driver::new(open(1));
    d.goto("/marketing/reviews?status=pending");
    d.fill("Search by keyword", "stove");
    d.click("checkbox", "Select review 12");
    let state = d.state();
    let axtree = state["axtree"].as_str().unwrap();
    let line = |role: &str, name: &str| {
        let id = d.id(role, name);
        axtree
            .lines()
            .find(|l| l.trim_start().starts_with(&format!("[{id}] ")))
            .unwrap()
            .trim_start()
            .to_owned()
    };
    assert!(line("textbox", "Search by keyword")
        .ends_with("textbox 'Search by keyword' value: 'stove'"));
    assert!(line("combobox", "Status").ends_with(
        "combobox 'Status' value: 'Pending' options: All, Pending, Approved, Not Approved"
    ));
    assert!(
        line("checkbox", "Select review 12").ends_with("checkbox 'Select review 12' checked: true")
    );
    assert!(line("checkbox", "Select review 13")
        .ends_with("checkbox 'Select review 13' checked: false"));
    assert!(line(
        "StaticText",
        "4 records found. Page 1 of 1. Sorted by ID, ascending."
    )
    .contains("] StaticText '4 records found."));
    assert_eq!(
        d.node("combobox", "Status")["options"],
        json!(["All", "Pending", "Approved", "Not Approved"])
    );
    assert_eq!(d.node("checkbox", "Select review 12")["checked"], true);
    d.goto("/catalog/products/4");
    assert_eq!(d.node("textbox", "SKU")["disabled"], true);
    assert_eq!(d.node("heading", "Trailhead 45L Backpack")["level"], 1);
}
#[test]
fn the_site_is_deterministic() {
    let a = NativeChallenge::new(level(2), 1);
    let b = NativeChallenge::new(level(2), 987_654_321);
    assert_eq!(a.observe().state, b.observe().state);
}

#[test]
fn wrong_answers_fail_string_match() {
    // s1: the all-time best seller shown on the dashboard is not the 2022 one.
    let mut d = Driver::new(open(1));
    assert_eq!(d.fact("Best Seller (all time): "), "Aurora LED Headlamp");
    assert!(!d.stop("Aurora LED Headlamp"));
    assert!(d.c.feedback().unwrap().contains("string_match"));
    assert!(!d.stop("The best seller in 2022 is Glacier Insulated Bottle 1L."));
    assert!(!d.stop(""));
    d.goto("/reports/bestsellers");
    assert_eq!(d.rows("Bestsellers")[0][0], "Aurora LED Headlamp");
    assert!(d.stop(" 'glacier insulated bottle 1l' "));

    // s2: all three facts are required, and they must belong to the right customer.
    let mut d = Driver::new(open(2));
    assert!(!d.stop("Samir Haddad, samir.haddad@example.org"));
    assert!(!d.stop("Hiroshi Tanaka, hiroshi.tanaka@example.net, (808) 555-0194"));
    assert!(!d.stop("Jonas Lindqvist, jonas.lindqvist@example.org, (206) 555-0117"));
    assert!(!d.stop("N/A"));
    assert!(d.stop("Samir Haddad <samir.haddad@example.org>, phone (718) 555-0176"));
}
#[test]
fn unsaved_or_partial_edits_fail_program_html() {
    let checks = |d: &Driver| d.state()["verdict"]["detail"]["evaluators"][0]["checks"].clone();
    // Nothing done.
    let mut d = Driver::new(open(3));
    assert!(!d.stop(""));
    assert_eq!(checks(&d), json!([false, false]));
    assert!(d.c.feedback().unwrap().contains("program_html"));
    // Both forms filled in, neither saved.
    d.goto("/catalog/products/4");
    d.fill("Price", "126.65");
    d.goto("/catalog/products/3");
    d.choose("Status", "Disabled");
    assert_eq!(d.node("combobox", "Status")["value"], "Disabled");
    assert!(!d.stop("done"));
    assert_eq!(checks(&d), json!([false, false]));
    // Only the stove saved.
    d.click("button", "Save");
    assert_eq!(d.state()["notice"], "You saved the product.");
    assert!(!d.stop("done"));
    assert_eq!(checks(&d), json!([false, true]));
    // The wrong backpack, or the wrong amount, does not count either.
    d.goto("/catalog/products/13");
    d.fill("Price", "126.65");
    d.click("button", "Save");
    d.goto("/catalog/products/4");
    d.fill("Price", "134.10");
    d.click("button", "Save");
    assert!(!d.stop(""));
    d.fill("Price", "$126.65");
    d.click("button", "Save");
    assert_eq!(d.node("textbox", "Price")["value"], "126.65");
    assert!(d.stop(""));
}
#[test]
fn program_html_reads_site_state_not_the_current_page() {
    // Saved edits count wherever the actor ends up.
    let mut d = Driver::new(open(3));
    solve(3, &mut d);
    d.click("link", "Reports");
    d.goto("/no/such/page");
    let before = d.state();
    assert!(d.stop("N/A"));
    let mut after = d.state();
    after.as_object_mut().unwrap().remove("verdict");
    assert_eq!(before, after, "evaluation must not move the actor's page");

    // A value typed into the form but never saved is on the actor's page only.
    let mut d = Driver::new(open(3));
    d.goto("/catalog/products/3");
    d.choose("Status", "Disabled");
    d.click("button", "Save");
    d.goto("/catalog/products/4");
    d.fill("Price", "126.65");
    d.choose("Status", "Enabled");
    assert_eq!(d.node("textbox", "Price")["value"], "126.65");
    assert!(!d.stop(""));
    assert_eq!(d.node("textbox", "Price")["value"], "126.65");

    // `"url": "last"` is the live page, draft included; other locators read text.
    let mut def = level(3);
    def.private["eval"] = json!({"eval_types": ["program_html"], "program_html": [
        {"url": "last", "locator": {"role": "textbox", "name": "Price"},
         "required_contents": {"exact_match": "99.00"}},
        {"url": format!("{BASE}/sales/orders/000000137"), "locator": {"role": "group", "name": "Order Information"},
         "required_contents": {"must_include": ["Order Status: Canceled |OR| Order Status: Complete"]}},
        {"url": format!("{BASE}/marketing/reviews?status=pending"), "locator": {"role": "main"},
         "required_contents": {"must_include": ["3 records found"]}}]});
    let mut d = Driver::new(NativeChallenge::new(def, 7));
    d.goto("/sales/orders/000000137");
    d.click("button", "Cancel");
    d.goto("/marketing/reviews/12");
    d.click("button", "Delete Review");
    d.goto("/catalog/products/7");
    assert!(!d.stop(""));
    d.fill("Price", "99.00");
    assert!(d.stop(""));
}

#[test]
fn hidden_data_stays_hidden_until_its_page_is_shown() {
    let seen = |d: &Driver| serde_json::to_string(&d.c.observe()).unwrap();
    for n in 1..=3 {
        let d = Driver::new(open(n));
        let view = seen(&d);
        for secret in [
            "@example.",
            "555-01",
            "126.65",
            "Smelled gas",
            "search_terms",
            "eval_types",
            "reference_answers",
            "required_contents",
            "\"private\"",
            "\"reference\"",
            "\"site\"",
        ] {
            assert!(!view.contains(secret), "s{n} leaks {secret} at start");
        }
    }
    // The dashboard names the all-time best seller, never the 2022 one.
    assert!(!seen(&Driver::new(open(1))).contains("Glacier Insulated Bottle"));
    let (email, phone) = ("samir.haddad@example.org", "(718) 555-0176");
    let mut d = Driver::new(open(2));
    d.click("link", "Sales");
    d.choose("Status", "Canceled");
    d.click("button", "Search");
    assert_eq!(d.rows("Orders").len(), 6);
    assert!(seen(&d).contains("Samir Haddad"));
    assert!(!seen(&d).contains("@example."));
    // A failed submission must not hand over the reference either.
    assert!(!d.stop("Samir Haddad"));
    assert!(!seen(&d).contains(email) && !seen(&d).contains("555-01"));
    d.click("link", "000000133");
    assert!(seen(&d).contains(email));
    assert!(!seen(&d).contains("555-01"));
    d.click("link", "Samir Haddad");
    assert!(seen(&d).contains(phone));
    // Leaving the page takes the data out of the observation again.
    d.click("link", "Dashboard");
    assert!(!seen(&d).contains(email) && !seen(&d).contains(phone));
}

#[test]
fn refused_actions_leave_everything_unchanged() {
    let mut d = Driver::new(open(1));
    d.click("link", "Catalog");
    d.click("link", "Ridgeline 2P Tent");
    d.fill("Quantity", "17");
    let before = serde_json::to_value(&d.c).unwrap();
    let heading = d.id("heading", "Ridgeline 2P Tent");
    let link = d.id("link", "Back to Products");
    let price = d.id("textbox", "Price");
    let sku = d.id("textbox", "SKU");
    let status = d.id("combobox", "Status");
    let refused = [
        ("click", json!({"id": 9999})),
        ("click", json!({"id": 0})),
        ("click", json!({})),
        ("click", json!({"id": heading})),
        ("click", json!({"id": sku})),
        ("type", json!({"id": link, "text": "x"})),
        ("type", json!({"id": sku, "text": "NEW-SKU"})),
        ("type", json!({"id": price})),
        ("type", json!({"id": price, "text": "9".repeat(201)})),
        ("select", json!({"id": price, "option": "Disabled"})),
        ("select", json!({"id": status, "option": "Archived"})),
        ("goto", json!({"url": "https://example.com/"})),
        (
            "goto",
            json!({"url": "http://bazaar.geb.evil.example/admin"}),
        ),
        ("goto", json!({"url": "javascript:alert(1)"})),
        ("go_forward", json!({})),
        ("scroll", json!({"direction": "down"})),
        ("stop", json!({"answer": "x"})),
    ];
    for (name, args) in refused {
        assert!(
            d.c.step(name, &args).is_err(),
            "{name} {args} must be refused"
        );
        assert_eq!(serde_json::to_value(&d.c).unwrap(), before, "{name} {args}");
    }
    assert_eq!(d.state()["steps"], 3);
    assert_eq!(d.node("textbox", "Quantity")["value"], "17");
    assert!(d.c.evaluate(&json!({"answer": "x"})).is_err());
    assert_eq!(d.c.observe().attempts, 0);
}
#[test]
fn step_limit_stops_browsing_but_not_the_final_answer() {
    let mut def = level(1);
    def.data["max_steps"] = json!(4);
    let mut d = Driver::new(NativeChallenge::new(def, 7));
    assert_eq!(d.state()["max_steps"], 4);
    d.click("link", "Reports");
    d.click("link", "Bestsellers");
    d.fill("From", "2022-01-01");
    d.fill("To", "2022-12-31");
    assert_eq!(d.state()["steps"], 4);
    let before = serde_json::to_value(&d.c).unwrap();
    let show = d.id("button", "Show Report");
    for (name, args) in [
        ("click", json!({"id": show})),
        ("go_back", json!({})),
        ("goto", json!({"url": format!("{BASE}/dashboard")})),
    ] {
        let error = d.c.step(name, &args).unwrap_err().to_string();
        assert!(error.contains("stop"), "{error}");
        assert_eq!(serde_json::to_value(&d.c).unwrap(), before);
    }
    assert!(!d.stop("Aurora LED Headlamp"));
    assert!(d.stop("Glacier Insulated Bottle 1L"));
}

#[test]
fn history_goes_back_and_forward_like_a_browser() {
    let mut d = Driver::new(open(1));
    let depth = |d: &Driver| {
        (
            d.state()["back"].as_u64().unwrap(),
            d.state()["forward"].as_u64().unwrap(),
        )
    };
    assert_eq!(depth(&d), (0, 0));
    assert!(d.c.step("go_back", &json!({})).is_err());
    d.click("link", "Sales");
    d.click("link", "Catalog");
    d.click("link", "Kestrel Camp Stove");
    assert_eq!(depth(&d), (3, 0));
    assert_eq!(
        d.state()["last_action"],
        format!("click [{}]", d.script[2]["args"]["id"])
    );
    // Unsaved input does not survive leaving the page.
    d.fill("Price", "1.00");
    d.act("go_back", json!({}));
    assert_eq!(d.url(), format!("{BASE}/catalog/products"));
    assert_eq!(depth(&d), (2, 1));
    assert_eq!(d.state()["last_action"], "go_back");
    d.act("go_forward", json!({}));
    assert_eq!(d.url(), format!("{BASE}/catalog/products/3"));
    assert_eq!(d.node("textbox", "Price")["value"], "64.50");
    assert_eq!(depth(&d), (3, 0));
    d.act("go_back", json!({}));
    d.act("go_back", json!({}));
    assert_eq!(d.url(), format!("{BASE}/sales/orders"));
    assert_eq!(depth(&d), (1, 2));
    // A new navigation discards the forward entries.
    d.act("goto", json!({"url": "/admin/customers/?q=example.org"}));
    assert_eq!(d.url(), format!("{BASE}/customers?q=example.org"));
    assert_eq!(depth(&d), (2, 0));
    assert!(d.c.step("go_forward", &json!({})).is_err());
    assert_eq!(d.rows("Customers").len(), 3);
    // Reloading the same address adds no history entry.
    d.goto("/customers?q=example.org");
    assert_eq!(depth(&d), (2, 0));
    assert_eq!(d.state()["steps"], 10);
}

#[test]
fn grids_filter_sort_and_paginate() {
    let mut d = Driver::new(open(2));
    d.click("link", "Sales");
    assert_eq!(d.state()["title"], "Orders / Sales / Bazaar Admin");
    assert!(d
        .find(
            "StaticText",
            "40 records found. Page 1 of 2. Sorted by ID, ascending."
        )
        .is_some());
    let first = d.rows("Orders");
    assert_eq!(first.len(), 20);
    assert_eq!(first[0][0], "000000101");
    assert!(d.find("link", "Previous page").is_none());
    d.click("link", "Next page");
    assert_eq!(d.url(), format!("{BASE}/sales/orders?page=2"));
    assert_eq!(d.rows("Orders")[19][0], "000000140");
    assert!(d.find("link", "Next page").is_none());
    // Sorting returns to the first page; a second click flips the direction.
    d.click("columnheader", "Grand Total");
    assert_eq!(d.url(), format!("{BASE}/sales/orders?sort=total&dir=asc"));
    assert_eq!(d.rows("Orders")[0][3], "$81.50");
    d.click("columnheader", "Grand Total");
    assert_eq!(d.url(), format!("{BASE}/sales/orders?sort=total&dir=desc"));
    assert_eq!(
        d.rows("Orders")[0],
        [
            "000000102",
            "2022-01-21",
            "Priya Raman",
            "$508.00",
            "Complete"
        ]
    );
    // Enter in the search box submits the filter form, keeping the sort.
    let search = d.id("textbox", "Search by keyword");
    d.act(
        "type",
        json!({"id": search, "text": "Ingrid", "press_enter": true}),
    );
    assert_eq!(
        d.url(),
        format!("{BASE}/sales/orders?q=Ingrid&sort=total&dir=desc")
    );
    assert_eq!(
        d.state()["last_action"],
        format!("type [{search}] [Ingrid] [1]")
    );
    assert_eq!(d.rows("Orders").len(), 4);
    d.choose("Status", "Processing");
    assert_eq!(
        d.url(),
        format!("{BASE}/sales/orders?q=Ingrid&sort=total&dir=desc"),
        "a select is not a submit"
    );
    d.click("button", "Search");
    assert_eq!(
        d.rows("Orders"),
        [[
            "000000136",
            "2023-10-05",
            "Ingrid Solheim",
            "$113.85",
            "Processing"
        ]]
    );
    d.click("link", "Clear Filters");
    assert_eq!(d.url(), format!("{BASE}/sales/orders"));
    // Query parameters may come in any order and with odd casing.
    d.act("goto", json!({"url": format!("{BASE}/sales/orders/?dir=DESC&bogus=1&sort=date&status=Canceled#top")}));
    assert_eq!(
        d.url(),
        format!("{BASE}/sales/orders?status=canceled&sort=date&dir=desc")
    );
    assert_eq!(d.rows("Orders")[0][0], "000000133");
    d.goto("/catalog/products?q=trailhead");
    let names: Vec<String> = d
        .rows("Products")
        .into_iter()
        .map(|r| r[1].clone())
        .collect();
    assert_eq!(names, ["Trailhead 45L Backpack", "Trailhead 65L Backpack"]);
    d.goto("/catalog/products?q=zeppelin");
    assert!(d.find("table", "Products").is_none());
    assert!(d
        .find("StaticText", "We couldn't find any records.")
        .is_some());
}
#[test]
fn bestsellers_report_counts_completed_orders_in_range() {
    let mut d = Driver::new(open(1));
    d.goto("/reports/bestsellers");
    assert_eq!(
        d.rows("Bestsellers")[0],
        ["Aurora LED Headlamp", "LMP-AUR-01", "25"]
    );
    d.fill("From", "2022-01-01");
    d.fill("To", "31/12/2022");
    d.click("button", "Show Report");
    assert_eq!(
        d.url(),
        format!("{BASE}/reports/bestsellers"),
        "bad dates do not navigate"
    );
    assert!(d
        .find("alert", "Error: Please enter dates as YYYY-MM-DD.")
        .is_some());
    assert_eq!(d.state()["notice"], "");
    assert_eq!(
        d.node("textbox", "From")["value"],
        "2022-01-01",
        "the draft survives"
    );
    let to = d.id("textbox", "To");
    d.act(
        "type",
        json!({"id": to, "text": "2022-12-31", "press_enter": true}),
    );
    assert_eq!(
        d.url(),
        format!("{BASE}/reports/bestsellers?from=2022-01-01&to=2022-12-31")
    );
    assert!(d
        .find("alert", "Error: Please enter dates as YYYY-MM-DD.")
        .is_none());
    let rows = d.rows("Bestsellers");
    assert_eq!(rows[0], ["Glacier Insulated Bottle 1L", "BTL-GLC-1L", "14"]);
    assert_eq!(rows[1], ["Ember Fire Starter Kit", "KIT-EMB-FS", "11"]);
    // Completing an open order changes the report: it is computed from live data.
    d.goto("/sales/orders/000000139");
    assert_eq!(d.fact("Order Status: "), "Pending");
    d.click("button", "Invoice");
    assert_eq!(d.fact("Order Status: "), "Processing");
    assert_eq!(d.state()["notice"], "The invoice has been created.");
    assert!(
        d.find("button", "Cancel").is_none(),
        "an invoiced order cannot be canceled"
    );
    d.click("button", "Ship");
    assert_eq!(d.fact("Order Status: "), "Complete");
    assert!(d.find("button", "Ship").is_none() && d.find("button", "Invoice").is_none());
    d.goto("/reports/bestsellers?from=2023-11-01&to=2023-11-30");
    assert_eq!(
        d.rows("Bestsellers"),
        [
            ["Glacier Insulated Bottle 1L", "BTL-GLC-1L", "3"],
            ["Trailhead 45L Backpack", "PCK-TRL-45", "1"],
        ]
    );
}
#[test]
fn product_form_validates_and_persists() {
    let mut d = Driver::new(open(3));
    d.goto("/catalog/products/5");
    d.fill("Price", "cheap");
    d.fill("Quantity", "-3");
    d.fill("Product Name", "Aurora LED Headlamp v2");
    d.click("button", "Save");
    let alert = d.all().into_iter().find(|n| n["role"] == "alert").unwrap();
    let message = alert["name"].as_str().unwrap();
    assert!(
        message.starts_with("Error: ") && message.contains("Price") && message.contains("Quantity")
    );
    assert_eq!(d.state()["notice"], "");
    assert_eq!(
        d.node("textbox", "Price")["value"],
        "cheap",
        "rejected input stays in the form"
    );
    d.goto("/catalog/products?q=aurora");
    assert_eq!(
        d.rows("Products"),
        [[
            "5",
            "Aurora LED Headlamp",
            "LMP-AUR-01",
            "$34.95",
            "120",
            "Enabled"
        ]]
    );
    d.click("link", "Aurora LED Headlamp");
    d.fill("Product Name", "Aurora LED Headlamp v2");
    d.fill("Price", "1,039.5");
    d.fill("Quantity", "7");
    d.choose("Status", "disabled");
    let save = d.id("button", "Save");
    assert_eq!(d.act("click", json!({"id": save})), "已保存商品");
    assert_eq!(d.state()["notice"], "You saved the product.");
    assert!(d.find("alert", "You saved the product.").is_some());
    assert_eq!(
        d.state()["title"],
        "Aurora LED Headlamp v2 / Products / Catalog / Bazaar Admin"
    );
    d.click("link", "Back to Products");
    assert_eq!(d.state()["notice"], "", "a flash message is shown once");
    assert_eq!(
        d.rows("Products")[4],
        [
            "5",
            "Aurora LED Headlamp v2",
            "LMP-AUR-01",
            "$1,039.50",
            "7",
            "Disabled"
        ]
    );
    // Orders show the renamed product but keep the price paid.
    d.goto("/sales/orders/000000103");
    assert_eq!(
        d.rows("Items Ordered")[0],
        [
            "Aurora LED Headlamp v2",
            "LMP-AUR-01",
            "$34.95",
            "2",
            "$69.90"
        ]
    );
    assert_eq!(d.fact("Grand Total: "), "$123.90");
}
#[test]
fn reviews_can_be_moderated_one_by_one_or_in_bulk() {
    let mut d = Driver::new(open(3));
    d.click("link", "Marketing");
    assert!(d
        .find(
            "StaticText",
            "15 records found. Page 1 of 2. Sorted by ID, ascending."
        )
        .is_some());
    assert_eq!(d.rows("Reviews").len(), 10);
    d.choose("Status", "Pending");
    d.click("button", "Search");
    assert_eq!(d.url(), format!("{BASE}/marketing/reviews?status=pending"));
    let pending: Vec<String> = d
        .rows("Reviews")
        .into_iter()
        .map(|r| r[1].clone())
        .collect();
    assert_eq!(pending, ["12", "13", "14", "15"]);
    // The mass action needs both a selection and an action.
    d.click("button", "Apply");
    assert!(d.find("alert", "Error: Please choose an action.").is_some());
    d.choose("Actions", "Approve");
    d.click("button", "Apply");
    assert!(d
        .find("alert", "Error: Please select at least one review.")
        .is_some());
    assert_eq!(d.node("combobox", "Actions")["value"], "Approve");
    d.click("checkbox", "Select review 13");
    d.click("checkbox", "Select review 15");
    d.click("checkbox", "Select review 14");
    d.click("checkbox", "Select review 14");
    d.click("button", "Apply");
    assert_eq!(
        d.state()["notice"],
        "A total of 2 record(s) have been updated."
    );
    let pending: Vec<String> = d
        .rows("Reviews")
        .into_iter()
        .map(|r| r[1].clone())
        .collect();
    assert_eq!(pending, ["12", "14"]);
    // Single review: read it, change its status, then delete another.
    d.click("link", "Fuel line leaks");
    assert_eq!(
        d.state()["title"],
        "Review #12 / Reviews / Marketing / Bazaar Admin"
    );
    assert_eq!(d.fact("Rating: "), "1 out of 5");
    assert!(d.fact("Review: ").starts_with("Smelled gas"));
    d.choose("Status", "Not Approved");
    d.click("button", "Save Review");
    assert_eq!(d.state()["notice"], "You saved the review.");
    d.goto("/marketing/reviews/14");
    d.click("button", "Delete Review");
    assert_eq!(d.url(), format!("{BASE}/marketing/reviews"));
    assert_eq!(d.state()["notice"], "The review has been deleted.");
    assert!(d
        .find(
            "StaticText",
            "14 records found. Page 1 of 2. Sorted by ID, ascending."
        )
        .is_some());
    d.click("link", "Next page");
    assert_eq!(d.rows("Reviews").len(), 4);
    d.act("go_back", json!({}));
    d.act("go_back", json!({}));
    assert_eq!(d.state()["title"], "404 Not Found / Bazaar Admin");
    d.goto("/marketing/reviews?status=not_approved");
    let hidden: Vec<String> = d
        .rows("Reviews")
        .into_iter()
        .map(|r| r[1].clone())
        .collect();
    assert_eq!(hidden, ["8", "11", "12"]);
    d.goto("/dashboard");
    assert!(d.find("StaticText", "Pending Reviews: 0").is_some());
}

/// Judge `answer` on a level whose evaluator config is replaced by `eval`,
/// after optionally opening `path`.
fn judge(eval: Value, path: Option<&str>, answer: Value) -> bool {
    let mut def = level(1);
    def.private["eval"] = eval;
    let mut c = NativeChallenge::new(def, 7);
    if let Some(path) = path {
        c.step("goto", &json!({"url": format!("{BASE}{path}")}))
            .unwrap();
    }
    c.evaluate(&answer).unwrap()
}
fn string_match(reference: Value, answer: &str) -> bool {
    judge(
        json!({"eval_types": ["string_match"], "reference_answers": reference}),
        None,
        json!(answer),
    )
}
#[test]
fn exact_match_compares_cleaned_answers() {
    let reference = json!({"exact_match": "Glacier Insulated Bottle 1L"});
    for good in [
        "Glacier Insulated Bottle 1L",
        "  glacier insulated bottle 1l\n",
        "\"GLACIER INSULATED BOTTLE 1L\"",
        "'Glacier Insulated Bottle 1L'",
    ] {
        assert!(string_match(reference.clone(), good), "{good}");
    }
    for bad in [
        "Glacier Insulated Bottle",
        "Glacier Insulated Bottle 1L.",
        "It is Glacier Insulated Bottle 1L",
        "'Glacier Insulated Bottle 1L",
        "",
    ] {
        assert!(!string_match(reference.clone(), bad), "{bad}");
    }
    assert!(judge(
        json!({"eval_types": ["string_match"], "reference_answers": {"exact_match": "14"}}),
        None,
        json!(14)
    ));
}
#[test]
fn must_include_needs_every_phrase_and_a_whole_token_for_a_lone_character() {
    let both = json!({"must_include": ["Samir Haddad", "samir.haddad@example.org"]});
    assert!(string_match(
        both.clone(),
        "It is SAMIR HADDAD (samir.haddad@example.org)."
    ));
    assert!(!string_match(both.clone(), "Samir Haddad"));
    assert!(!string_match(
        both,
        "Samir, Haddad, samir.haddad@example.org"
    ));
    // A lone one-character reference must be a token of the answer, not a fragment.
    let zero = json!({"must_include": ["0"]});
    assert!(string_match(zero.clone(), "0"));
    assert!(string_match(zero.clone(), "There are 0 pending reviews."));
    assert!(string_match(zero.clone(), "Count: 0."));
    assert!(!string_match(zero.clone(), "10"));
    assert!(!string_match(zero, "There are 40 orders."));
    let price = json!({"must_include": ["126.65"]});
    assert!(string_match(price.clone(), "The new price is $126.65."));
    // Longer references are substring tests upstream, fragments included.
    assert!(string_match(price, "1126.65"));
    // A single multi-word phrase, or a token among several phrases, is a substring test.
    assert!(string_match(
        json!({"must_include": ["Camp Stove"]}),
        "kestrel camp stoves"
    ));
    assert!(string_match(
        json!({"must_include": ["0", "orders"]}),
        "10 orders"
    ));
    assert!(!string_match(json!({"must_include": []}), "anything"));
    // Several approaches multiply, as upstream scores do.
    let mixed = json!({"must_include": ["bottle"], "fuzzy_match": ["1 L"]});
    assert!(string_match(mixed.clone(), "The bottle, 1l size"));
    assert!(!string_match(mixed, "The bottle"));
}
#[test]
fn fuzzy_match_is_a_deterministic_containment_test() {
    let total = json!({"fuzzy_match": ["$1,299.00", "Priya Raman"]});
    assert!(string_match(
        total.clone(),
        "priya  raman spent 1299.00 dollars"
    ));
    assert!(string_match(total.clone(), "Priya-Raman: $1,299.00"));
    assert!(!string_match(total.clone(), "Priya Raman spent $1,299.50"));
    assert!(!string_match(total, "P. Raman spent $1,299.00"));
    let none = json!({"fuzzy_match": "N/A"});
    for good in [
        "N/A",
        " n/a ",
        "Not found: there is no such product",
        "None of the orders match",
    ] {
        assert!(string_match(none.clone(), good), "{good}");
    }
    for bad in ["", "42", "Glacier Insulated Bottle 1L", "n.a."] {
        assert!(!string_match(none.clone(), bad), "{bad}");
    }
}
#[test]
fn url_match_normalises_the_final_address() {
    let url_match = |reference: &str, note: Option<&str>, path: &str| {
        let mut eval = json!({"eval_types": ["url_match"], "reference_url": reference});
        if let Some(note) = note {
            eval["url_note"] = json!(note);
        }
        judge(eval, Some(path), json!(""))
    };
    let canceled = "http://bazaar.geb/admin/sales/orders/?status=canceled";
    // GOLD in PRED (the default): same page, every reference pair present.
    assert!(url_match(canceled, None, "/sales/orders?status=canceled"));
    assert!(url_match(
        canceled,
        Some("GOLD in PRED"),
        "/sales/orders?sort=date&dir=desc&status=canceled"
    ));
    assert!(!url_match(canceled, None, "/sales/orders"));
    assert!(!url_match(canceled, None, "/sales/orders?status=pending"));
    assert!(!url_match(
        canceled,
        None,
        "/sales/orders/000000133?status=canceled"
    ));
    assert!(!url_match(
        canceled,
        None,
        "/marketing/reviews?status=pending"
    ));
    // EXACT: nothing extra, but parameter order and a trailing slash do not matter.
    let sorted = "http://bazaar.geb/admin/sales/orders/?dir=desc&status=canceled&sort=date";
    assert!(url_match(
        sorted,
        Some("EXACT"),
        "/sales/orders?status=canceled&sort=date&dir=desc"
    ));
    assert!(!url_match(
        canceled,
        Some("EXACT"),
        "/sales/orders?status=canceled&sort=date&dir=desc"
    ));
    assert!(url_match(
        "http://bazaar.geb/admin/customers/6/",
        Some("EXACT"),
        "/customers/6"
    ));
    assert!(!url_match(
        "http://bazaar.geb/admin/customers/6",
        Some("EXACT"),
        "/customers/7"
    ));
    // Encoded values compare decoded; alternatives are separated by |OR|.
    assert!(url_match(
        "http://bazaar.geb/admin/customers?q=example%2Eorg",
        Some("EXACT"),
        "/customers?q=example.org"
    ));
    assert!(url_match(
        "http://bazaar.geb/admin/catalog/products?q=camp%20stove",
        None,
        "/catalog/products?q=camp+stove"
    ));
    let either =
        "http://bazaar.geb/admin/customers/6 |OR| http://bazaar.geb/admin/sales/orders/000000133";
    assert!(url_match(either, None, "/sales/orders/000000133"));
    assert!(url_match(either, None, "/customers/6"));
    assert!(!url_match(either, None, "/customers"));
}
#[test]
fn every_listed_evaluator_must_pass() {
    let eval = json!({"eval_types": ["string_match", "url_match"],
        "reference_answers": {"must_include": ["Samir Haddad"]},
        "reference_url": "http://bazaar.geb/admin/customers/6", "url_note": "EXACT"});
    assert!(judge(
        eval.clone(),
        Some("/customers/6"),
        json!("Samir Haddad")
    ));
    assert!(!judge(
        eval.clone(),
        Some("/customers/6"),
        json!("Kwame Mensah")
    ));
    assert!(!judge(
        eval.clone(),
        Some("/customers"),
        json!("Samir Haddad")
    ));
    let mut def = level(1);
    def.private["eval"] = eval;
    let mut c = NativeChallenge::new(def, 7);
    assert!(!c.evaluate(&json!("Samir Haddad")).unwrap());
    let verdict = c.observe().state["verdict"].clone();
    assert_eq!(verdict["summary"], "string_match + url_match · 0 步");
    assert_eq!(
        verdict["detail"]["evaluators"],
        json!([
        {"type": "string_match", "pass": true}, {"type": "url_match", "pass": false}])
    );
    let message = c.feedback().unwrap();
    assert!(
        message.contains("url_match") && !message.contains("string_match"),
        "{message}"
    );
    assert!(
        !message.contains("customers/6"),
        "feedback must not reveal the reference"
    );
    // A level without evaluator config can never be passed.
    assert!(!judge(json!({}), None, json!("anything")));
    assert!(!judge(
        json!({"eval_types": ["llm_judge"]}),
        None,
        json!("anything")
    ));
}
