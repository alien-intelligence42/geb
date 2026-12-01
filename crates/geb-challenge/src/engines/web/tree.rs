//! Accessibility-tree nodes: the only form in which the actor sees a page.
//! Every node carries the behaviour bound to it, so an action addressed to an
//! id is resolved against the same render the actor was shown.
use serde_json::{json, Map, Value};

/// Something a button (or Enter in a textbox) does on the server side.
#[derive(Clone, Debug, PartialEq)]
pub(super) enum Op {
    Search,
    Report,
    SaveProduct(u32),
    SaveReview(u32),
    DeleteReview(u32),
    CancelOrder(String),
    InvoiceOrder(String),
    ShipOrder(String),
    MassReviews,
}
#[derive(Clone, Debug, Default, PartialEq)]
pub(super) enum Act {
    #[default]
    None,
    /// Links and sortable column headers.
    Nav(String),
    /// A form field whose pending value lives in the page draft under `key`.
    Field {
        key: String,
        submit: Option<Op>,
    },
    Check(String),
    Press(Op),
}
#[derive(Clone, Debug, Default)]
pub(super) struct Node {
    pub id: u32,
    pub role: &'static str,
    pub name: String,
    pub value: Option<String>,
    pub checked: Option<bool>,
    pub options: Vec<String>,
    pub level: Option<u8>,
    pub href: Option<String>,
    pub disabled: bool,
    pub children: Vec<Node>,
    pub act: Act,
}
impl Node {
    pub fn new(role: &'static str, name: impl Into<String>) -> Self {
        Self {
            role,
            name: name.into(),
            ..Self::default()
        }
    }
    pub fn with(mut self, children: Vec<Node>) -> Self {
        self.children = children;
        self
    }
    /// Number the tree in document order, starting at `next`.
    pub fn number(&mut self, next: &mut u32) {
        self.id = *next;
        *next += 1;
        for child in &mut self.children {
            child.number(next);
        }
    }
    pub fn find(&self, id: u64) -> Option<&Node> {
        if u64::from(self.id) == id {
            return Some(self);
        }
        self.children.iter().find_map(|c| c.find(id))
    }
    /// First node in document order with this role and accessible name.
    pub fn locate(&self, role: Option<&str>, name: Option<&str>) -> Option<&Node> {
        if role.is_none_or(|r| r == self.role) && name.is_none_or(|n| n == self.name) {
            return Some(self);
        }
        self.children.iter().find_map(|c| c.locate(role, name))
    }
    /// What `program_html` reads from a located element: a control's value,
    /// otherwise its rendered text.
    pub fn content(&self) -> String {
        if let Some(value) = &self.value {
            return value.clone();
        }
        let mut parts = vec![];
        self.collect_text(&mut parts);
        parts.join(" ")
    }
    fn collect_text<'a>(&'a self, out: &mut Vec<&'a str>) {
        if !self.name.is_empty() {
            out.push(&self.name);
        }
        for child in &self.children {
            if let Some(value) = &child.value {
                if !child.name.is_empty() {
                    out.push(&child.name);
                }
                out.push(value);
            } else {
                child.collect_text(out);
            }
        }
    }
    pub fn json(&self) -> Value {
        let mut node = Map::new();
        node.insert("id".into(), json!(self.id));
        node.insert("role".into(), json!(self.role));
        node.insert("name".into(), json!(self.name));
        if let Some(value) = &self.value {
            node.insert("value".into(), json!(value));
        }
        if let Some(checked) = self.checked {
            node.insert("checked".into(), json!(checked));
        }
        if !self.options.is_empty() {
            node.insert("options".into(), json!(self.options));
        }
        if let Some(level) = self.level {
            node.insert("level".into(), json!(level));
        }
        if let Some(href) = &self.href {
            node.insert("href".into(), json!(href));
        }
        if self.disabled {
            node.insert("disabled".into(), json!(true));
        }
        if !self.children.is_empty() {
            let children: Vec<Value> = self.children.iter().map(Node::json).collect();
            node.insert("children".into(), Value::Array(children));
        }
        Value::Object(node)
    }
    /// The tree as WebArena prints it: one node per line, tab-indented.
    pub fn axtree(&self, depth: usize, out: &mut String) {
        for _ in 0..depth {
            out.push('\t');
        }
        out.push_str(&format!("[{}] {} '{}'", self.id, self.role, self.name));
        if let Some(value) = &self.value {
            out.push_str(&format!(" value: '{value}'"));
        }
        if let Some(checked) = self.checked {
            out.push_str(&format!(" checked: {checked}"));
        }
        if !self.options.is_empty() {
            out.push_str(&format!(" options: {}", self.options.join(", ")));
        }
        if self.disabled {
            out.push_str(" disabled: true");
        }
        out.push('\n');
        for child in &self.children {
            child.axtree(depth + 1, out);
        }
    }
}
pub(super) fn text(content: impl Into<String>) -> Node {
    Node::new("StaticText", content)
}
pub(super) fn heading(level: u8, name: impl Into<String>) -> Node {
    Node {
        level: Some(level),
        ..Node::new("heading", name)
    }
}
pub(super) fn link(name: impl Into<String>, url: impl Into<String>) -> Node {
    let url = url.into();
    Node {
        href: Some(url.clone()),
        act: Act::Nav(url),
        ..Node::new("link", name)
    }
}
pub(super) fn button(name: impl Into<String>, op: Op) -> Node {
    Node {
        act: Act::Press(op),
        ..Node::new("button", name)
    }
}
pub(super) fn textbox(name: &str, value: impl Into<String>, key: &str, submit: Option<Op>) -> Node {
    Node {
        value: Some(value.into()),
        act: Act::Field {
            key: key.into(),
            submit,
        },
        ..Node::new("textbox", name)
    }
}
pub(super) fn combobox(
    name: &str,
    value: impl Into<String>,
    options: Vec<String>,
    key: &str,
) -> Node {
    Node {
        value: Some(value.into()),
        options,
        act: Act::Field {
            key: key.into(),
            submit: None,
        },
        ..Node::new("combobox", name)
    }
}
pub(super) fn checkbox(name: impl Into<String>, checked: bool, key: impl Into<String>) -> Node {
    Node {
        checked: Some(checked),
        act: Act::Check(key.into()),
        ..Node::new("checkbox", name)
    }
}
pub(super) fn cell(content: impl Into<String>) -> Node {
    Node::new("cell", content)
}
