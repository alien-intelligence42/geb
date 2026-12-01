//! The virtual file system of the simulated desktop: absolute paths mapped to
//! directories and text files with Unix mode bits.
use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;

pub(super) const HOME: &str = "/home/user";
pub(super) const TRASH: &str = "/home/user/.local/share/Trash/files";

fn is_false(b: &bool) -> bool {
    !*b
}
#[derive(Clone, Serialize, Deserialize, Default)]
pub(super) struct Entry {
    #[serde(default, skip_serializing_if = "is_false")]
    pub dir: bool,
    pub mode: u32,
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub content: String,
    /// Reported size for stand-ins of binary files (images, executables).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub size: Option<u64>,
}
impl Entry {
    pub fn file(content: impl Into<String>) -> Self {
        Self {
            dir: false,
            mode: 0o644,
            content: content.into(),
            size: None,
        }
    }
    pub fn folder() -> Self {
        Self {
            dir: true,
            mode: 0o755,
            content: String::new(),
            size: None,
        }
    }
    pub fn size(&self) -> u64 {
        if self.dir {
            4096
        } else {
            self.size.unwrap_or(self.content.len() as u64)
        }
    }
}
#[derive(Clone, Serialize, Deserialize, Default)]
#[serde(transparent)]
pub(super) struct Fs(pub BTreeMap<String, Entry>);

/// Normalise `path` against `cwd`: absolute, no `.`/`..`, no trailing slash.
pub(super) fn resolve(cwd: &str, path: &str) -> String {
    let full = if path.starts_with('/') {
        path.to_owned()
    } else {
        format!("{cwd}/{path}")
    };
    let mut parts: Vec<&str> = vec![];
    for part in full.split('/') {
        match part {
            "" | "." => {}
            ".." => {
                parts.pop();
            }
            name => parts.push(name),
        }
    }
    format!("/{}", parts.join("/"))
}
/// `~` and `~/x` to the home directory; everything else unchanged.
pub(super) fn expand_home(path: &str) -> String {
    match path.strip_prefix('~') {
        Some("") => HOME.to_owned(),
        Some(rest) if rest.starts_with('/') => format!("{HOME}{rest}"),
        _ => path.to_owned(),
    }
}
pub(super) fn parent(path: &str) -> &str {
    match path.rfind('/') {
        Some(0) | None => "/",
        Some(at) => &path[..at],
    }
}
pub(super) fn base(path: &str) -> &str {
    path.rsplit('/').next().unwrap_or(path)
}
pub(super) fn join(dir: &str, name: &str) -> String {
    if dir == "/" {
        format!("/{name}")
    } else {
        format!("{dir}/{name}")
    }
}
/// The desktop user owns the home directory and /tmp; the rest is root's.
pub(super) fn writable(path: &str) -> bool {
    [HOME, "/tmp"]
        .iter()
        .any(|root| path == *root || path.starts_with(&format!("{root}/")))
}
/// True when `path` is `root` or lies below it.
pub(super) fn within(path: &str, root: &str) -> bool {
    path == root || root == "/" || path.starts_with(&format!("{root}/"))
}
impl Fs {
    pub fn get(&self, path: &str) -> Option<&Entry> {
        self.0.get(path)
    }
    pub fn exists(&self, path: &str) -> bool {
        self.0.contains_key(path)
    }
    pub fn is_dir(&self, path: &str) -> bool {
        self.0.get(path).is_some_and(|e| e.dir)
    }
    pub fn is_file(&self, path: &str) -> bool {
        self.0.get(path).is_some_and(|e| !e.dir)
    }
    fn prefix(dir: &str) -> String {
        if dir == "/" {
            "/".to_owned()
        } else {
            format!("{dir}/")
        }
    }
    /// Direct children of a directory, sorted by name.
    pub fn children(&self, dir: &str) -> Vec<(&str, &Entry)> {
        let prefix = Self::prefix(dir);
        self.0
            .range(prefix.clone()..)
            .take_while(|(k, _)| k.starts_with(&prefix))
            .filter_map(|(k, e)| {
                let rest = &k[prefix.len()..];
                (!rest.is_empty() && !rest.contains('/')).then_some((rest, e))
            })
            .collect()
    }
    /// Every path strictly below `path`.
    pub fn descendants(&self, path: &str) -> Vec<String> {
        let prefix = Self::prefix(path);
        self.0
            .range(prefix.clone()..)
            .take_while(|(k, _)| k.starts_with(&prefix))
            .filter(|(k, _)| k.len() > prefix.len())
            .map(|(k, _)| k.clone())
            .collect()
    }
    /// Create a directory and any missing ancestors.
    pub fn mkdir_p(&mut self, path: &str) -> Result<(), &'static str> {
        let mut at = String::new();
        for part in path.split('/').filter(|p| !p.is_empty()) {
            at.push('/');
            at.push_str(part);
            match self.0.get(&at) {
                Some(e) if !e.dir => return Err("Not a directory"),
                Some(_) => {}
                None => {
                    self.0.insert(at.clone(), Entry::folder());
                }
            }
        }
        Ok(())
    }
    /// Create or overwrite a file, keeping the mode of an existing one.
    pub fn write(&mut self, path: &str, content: String) {
        match self.0.get_mut(path) {
            Some(e) => {
                e.content = content;
                e.size = None;
            }
            None => {
                self.0.insert(path.to_owned(), Entry::file(content));
            }
        }
    }
    pub fn remove(&mut self, path: &str) {
        for key in self.descendants(path) {
            self.0.remove(&key);
        }
        self.0.remove(path);
    }
    pub fn copy_tree(&mut self, from: &str, to: &str) {
        let mut keys = vec![from.to_owned()];
        keys.extend(self.descendants(from));
        for key in keys {
            if let Some(entry) = self.0.get(&key).cloned() {
                self.0.insert(format!("{to}{}", &key[from.len()..]), entry);
            }
        }
    }
    pub fn move_tree(&mut self, from: &str, to: &str) {
        self.copy_tree(from, to);
        self.remove(from);
    }
}
