//! The terminal's shell: a bash subset over the virtual file system. Unknown
//! commands, missing files and forbidden operations answer the way a real
//! shell does, so the actor can gather honest evidence about the machine.
use super::fs::{self, Entry, HOME};
use super::regex::Regex;
use super::{settings, App, Machine};

pub(super) const HOST: &str = "ubuntu";
/// Width of the terminal window in characters.
pub(super) const COLUMNS: usize = 100;
/// Commands one action may start, however they are chained.
const WORK: u32 = 4000;
/// Bytes one command may write to its output.
const OUTPUT: usize = 256 * 1024;
/// File-system size after which writes fail with "No space left on device".
const QUOTA_ENTRIES: usize = 2000;
const QUOTA_BYTES: usize = 1024 * 1024;
/// Programs installed in /usr/bin (what `which` finds).
pub(super) const BINARIES: &[&str] = &[
    "apt",
    "apt-cache",
    "apt-get",
    "basename",
    "bash",
    "cat",
    "chmod",
    "clear",
    "cp",
    "curl",
    "date",
    "dirname",
    "dpkg",
    "find",
    "gedit",
    "gio",
    "gnome-control-center",
    "grep",
    "gsettings",
    "head",
    "hostname",
    "id",
    "ln",
    "ls",
    "mkdir",
    "mv",
    "nautilus",
    "pactl",
    "ping",
    "python3",
    "python3.10",
    "rm",
    "rmdir",
    "sed",
    "sh",
    "sort",
    "ssh",
    "stat",
    "su",
    "sudo",
    "tail",
    "tee",
    "touch",
    "uname",
    "uniq",
    "update-alternatives",
    "wc",
    "wget",
    "which",
    "whoami",
    "xargs",
    "xdg-open",
];
const HELP: &str = "GNU bash, version 5.1.16 (simulated subset)\n\
Shell: cd pwd echo test [ true false exit help clear, with && || ; | > >> < 2> 2>&1, globs * ? [..], ~ and quotes.\n\
Files: ls cat touch mkdir rmdir cp mv rm ln chmod stat find grep sed wc head tail sort uniq tee xargs basename dirname gio\n\
System: gsettings pactl which whoami hostname uname id date apt dpkg update-alternatives python3\n\
Apps: gedit FILE, nautilus [DIR], gnome-control-center, xdg-open PATH\n\
Not available: variables, loops, command substitution, background jobs, network access, root.\n";

#[derive(Default)]
pub(super) struct Out {
    pub out: String,
    pub err: String,
    pub code: i32,
}
impl Out {
    fn line(&mut self, text: impl AsRef<str>) {
        self.out.push_str(text.as_ref());
        self.out.push('\n');
    }
    fn error(&mut self, text: impl AsRef<str>) {
        self.err.push_str(text.as_ref());
        self.err.push('\n');
        self.code = 1;
    }
    fn absorb(&mut self, other: Out) {
        self.out.push_str(&other.out);
        self.err.push_str(&other.err);
        if other.code != 0 {
            self.code = other.code;
        }
    }
}
fn ok(out: impl Into<String>) -> Out {
    Out {
        out: out.into(),
        ..Out::default()
    }
}
fn fail(message: impl AsRef<str>) -> Out {
    let mut o = Out::default();
    o.error(message);
    o
}
/// What one command line did: captured stdout, terminal text, exit status.
#[derive(Default)]
pub(super) struct Run {
    pub stdout: String,
    pub shown: String,
    pub code: i32,
}

/// A word as characters paired with "was quoted" (quoted characters never glob).
type Word = Vec<(char, bool)>;
enum Tok {
    Word(Word),
    Op(&'static str),
}
#[derive(Default)]
struct Cmd {
    words: Vec<Word>,
    input: Option<Word>,
    out: Option<(Word, bool)>,
    err: Option<(Word, bool)>,
    merge: bool,
    to_err: bool,
}
fn plain(word: &Word) -> String {
    word.iter().map(|c| c.0).collect()
}
fn variable(cs: &[char], at: usize, word: &mut Word, cwd: &str) -> Result<usize, String> {
    let mut i = at + 1;
    if cs.get(i) == Some(&'(') {
        return Err("command substitution $(…) is not supported in this shell".into());
    }
    let braced = cs.get(i) == Some(&'{');
    if braced {
        i += 1;
    }
    let start = i;
    while i < cs.len() && (cs[i].is_ascii_alphanumeric() || cs[i] == '_') {
        i += 1;
    }
    let name: String = cs[start..i].iter().collect();
    if braced && cs.get(i) == Some(&'}') {
        i += 1;
    }
    if name.is_empty() {
        if cs.get(i) == Some(&'?') {
            word.push(('0', true));
            return Ok(i + 1);
        }
        word.push(('$', true));
        return Ok(i);
    }
    let value = match name.as_str() {
        "HOME" => HOME,
        "USER" | "LOGNAME" => "user",
        "PWD" => cwd,
        "SHELL" => "/bin/bash",
        "HOSTNAME" => HOST,
        "PATH" => "/usr/local/bin:/usr/bin:/bin",
        _ => "",
    };
    word.extend(value.chars().map(|c| (c, true)));
    Ok(i)
}
fn lex(line: &str, cwd: &str) -> Result<Vec<Tok>, String> {
    let cs: Vec<char> = line.chars().collect();
    let mut toks = vec![];
    let mut word: Word = vec![];
    let mut open = false;
    let mut i = 0;
    macro_rules! flush {
        () => {
            if open {
                toks.push(Tok::Word(std::mem::take(&mut word)));
                open = false;
            }
        };
    }
    while i < cs.len() {
        let c = cs[i];
        let next = cs.get(i + 1).copied();
        match c {
            ' ' | '\t' | '\n' | '\r' => {
                flush!();
                i += 1;
            }
            '\'' => {
                open = true;
                i += 1;
                while i < cs.len() && cs[i] != '\'' {
                    word.push((cs[i], true));
                    i += 1;
                }
                if i >= cs.len() {
                    return Err("unexpected EOF while looking for matching `''".into());
                }
                i += 1;
            }
            '"' => {
                open = true;
                i += 1;
                loop {
                    match cs.get(i) {
                        None => return Err("unexpected EOF while looking for matching `\"'".into()),
                        Some('"') => {
                            i += 1;
                            break;
                        }
                        Some('\\') if matches!(cs.get(i + 1), Some('"' | '\\' | '$' | '`')) => {
                            word.push((cs[i + 1], true));
                            i += 2;
                        }
                        Some('$') => i = variable(&cs, i, &mut word, cwd)?,
                        Some('`') => {
                            return Err("command substitution is not supported in this shell".into())
                        }
                        Some(ch) => {
                            word.push((*ch, true));
                            i += 1;
                        }
                    }
                }
            }
            '\\' => {
                if let Some(escaped) = next {
                    open = true;
                    word.push((escaped, true));
                }
                i += 2;
            }
            '$' => {
                open = true;
                i = variable(&cs, i, &mut word, cwd)?;
            }
            '`' => return Err("command substitution is not supported in this shell".into()),
            '(' | ')' => {
                return Err(format!(
                    "syntax error near unexpected token `{c}' (subshells are not supported)"
                ))
            }
            '#' if !open => break,
            '~' if !open
                && next.is_none_or(|n| n == '/' || n.is_whitespace() || ";|&<>".contains(n)) =>
            {
                open = true;
                word.extend(HOME.chars().map(|h| (h, true)));
                i += 1;
            }
            ';' => {
                flush!();
                toks.push(Tok::Op(";"));
                i += 1;
            }
            '|' => {
                flush!();
                if next == Some('|') {
                    toks.push(Tok::Op("||"));
                    i += 2;
                } else {
                    toks.push(Tok::Op("|"));
                    i += 1;
                }
            }
            '&' => {
                flush!();
                match next {
                    Some('&') => toks.push(Tok::Op("&&")),
                    Some('>') => toks.push(Tok::Op("&>")),
                    _ => return Err("background jobs (&) are not supported in this shell".into()),
                }
                i += 2;
            }
            '>' => {
                let fd2 = open && word.len() == 1 && word[0] == ('2', false);
                if fd2 {
                    word.clear();
                    open = false;
                } else {
                    flush!();
                }
                let append = next == Some('>');
                i += if append { 2 } else { 1 };
                let dup = cs.get(i) == Some(&'&');
                let fd = cs.get(i + 1).copied();
                if dup && fd2 && fd == Some('1') {
                    toks.push(Tok::Op("2>&1"));
                    i += 2;
                } else if dup && !fd2 && fd == Some('2') {
                    toks.push(Tok::Op(">&2"));
                    i += 2;
                } else {
                    toks.push(Tok::Op(match (fd2, append) {
                        (false, false) => ">",
                        (false, true) => ">>",
                        (true, false) => "2>",
                        (true, true) => "2>>",
                    }));
                }
            }
            '<' => {
                flush!();
                toks.push(Tok::Op("<"));
                i += 1;
            }
            other => {
                open = true;
                word.push((other, false));
                i += 1;
            }
        }
    }
    if open {
        toks.push(Tok::Word(word));
    }
    Ok(toks)
}
/// Pipelines with the connector (`;`, `&&`, `||`) that precedes each.
fn parse(toks: Vec<Tok>) -> Result<Vec<(&'static str, Vec<Cmd>)>, String> {
    let unexpected = |op: &str| format!("syntax error near unexpected token `{op}'");
    let mut list = vec![];
    let mut connector = ";";
    let mut pipeline: Vec<Cmd> = vec![];
    let mut cmd = Cmd::default();
    let mut started = false;
    let mut toks = toks.into_iter();
    while let Some(tok) = toks.next() {
        match tok {
            Tok::Word(word) => {
                if !started {
                    let first = plain(&word);
                    if word.iter().all(|c| !c.1)
                        && matches!(
                            first.as_str(),
                            "for"
                                | "while"
                                | "until"
                                | "if"
                                | "case"
                                | "function"
                                | "do"
                                | "done"
                                | "then"
                                | "fi"
                        )
                    {
                        return Err(format!(
                            "{first}: loops and conditionals are not supported in this shell"
                        ));
                    }
                }
                started = true;
                cmd.words.push(word);
            }
            Tok::Op(op @ ("|" | ";" | "&&" | "||")) => {
                if !started {
                    // Only a repeated `;` after a finished command is tolerated.
                    if op != ";" || !pipeline.is_empty() || list.is_empty() || connector != ";" {
                        return Err(unexpected(op));
                    }
                    continue;
                }
                pipeline.push(std::mem::take(&mut cmd));
                started = false;
                if op != "|" {
                    list.push((connector, std::mem::take(&mut pipeline)));
                    connector = op;
                }
            }
            Tok::Op("2>&1") => {
                cmd.merge = true;
                started = true;
            }
            Tok::Op(">&2") => {
                cmd.to_err = true;
                started = true;
            }
            Tok::Op(op) => {
                let Some(Tok::Word(target)) = toks.next() else {
                    return Err(unexpected("newline"));
                };
                started = true;
                match op {
                    "<" => cmd.input = Some(target),
                    ">" => cmd.out = Some((target, false)),
                    ">>" => cmd.out = Some((target, true)),
                    "2>" => cmd.err = Some((target, false)),
                    "2>>" => cmd.err = Some((target, true)),
                    _ => {
                        cmd.out = Some((target, false));
                        cmd.merge = true;
                    }
                }
            }
        }
    }
    if started {
        pipeline.push(cmd);
    } else if !pipeline.is_empty() || connector != ";" {
        return Err(unexpected("newline"));
    }
    if !pipeline.is_empty() {
        list.push((connector, pipeline));
    }
    Ok(list)
}
enum Glob {
    Star,
    Any,
    Set(Vec<(char, char)>, bool),
    Lit(char),
}
fn compile_glob(pattern: &[(char, bool)]) -> Vec<Glob> {
    let mut out = vec![];
    let mut i = 0;
    while i < pattern.len() {
        let (c, quoted) = pattern[i];
        i += 1;
        match c {
            _ if quoted => out.push(Glob::Lit(c)),
            '*' => {
                if !matches!(out.last(), Some(Glob::Star)) {
                    out.push(Glob::Star);
                }
            }
            '?' => out.push(Glob::Any),
            '[' => {
                // A set needs at least one member before its closing bracket.
                let Some(close) = (i + 1..pattern.len()).find(|j| pattern[*j] == (']', false))
                else {
                    out.push(Glob::Lit('['));
                    continue;
                };
                let negated = matches!(pattern[i].0, '!' | '^');
                let mut j = if negated { i + 1 } else { i };
                let mut ranges = vec![];
                while j < close {
                    if j + 2 < close && pattern[j + 1].0 == '-' {
                        ranges.push((pattern[j].0, pattern[j + 2].0));
                        j += 3;
                    } else {
                        ranges.push((pattern[j].0, pattern[j].0));
                        j += 1;
                    }
                }
                out.push(Glob::Set(ranges, negated));
                i = close + 1;
            }
            other => out.push(Glob::Lit(other)),
        }
    }
    out
}
/// Shell-style wildcard match of one path component, in time linear in
/// pattern times name (only the last `*` is ever retried).
pub(super) fn wild(pattern: &[(char, bool)], name: &[char]) -> bool {
    let glob = compile_glob(pattern);
    let (mut p, mut n) = (0, 0);
    let mut retry: Option<(usize, usize)> = None;
    while n < name.len() {
        let step = match glob.get(p) {
            Some(Glob::Star) => {
                retry = Some((p, n));
                p += 1;
                continue;
            }
            Some(Glob::Any) => true,
            Some(Glob::Lit(c)) => *c == name[n],
            Some(Glob::Set(ranges, negated)) => {
                ranges.iter().any(|(lo, hi)| (*lo..=*hi).contains(&name[n])) != *negated
            }
            None => false,
        };
        if step {
            p += 1;
            n += 1;
        } else if let Some((star, from)) = retry {
            p = star + 1;
            n = from + 1;
            retry = Some((star, from + 1));
        } else {
            return false;
        }
    }
    glob[p..].iter().all(|g| matches!(g, Glob::Star))
}
pub(super) fn wild_str(pattern: &str, name: &str, ignore_case: bool) -> bool {
    let fold = |s: &str| -> Vec<char> {
        if ignore_case {
            s.to_lowercase().chars().collect()
        } else {
            s.chars().collect()
        }
    };
    let pattern: Word = fold(pattern).into_iter().map(|c| (c, false)).collect();
    wild(&pattern, &fold(name))
}
/// Option clusters (`-rf`) separated from operands.
fn options(args: &[String], allowed: &str, cmd: &str) -> Result<(String, Vec<String>), Out> {
    let mut flags = String::new();
    let mut rest = vec![];
    let mut done = false;
    for arg in args {
        if done || !arg.starts_with('-') || arg.len() == 1 {
            rest.push(arg.clone());
        } else if arg == "--" {
            done = true;
        } else if let Some(long) = arg.strip_prefix("--") {
            flags.push(match long {
                "recursive" => 'r',
                "force" => 'f',
                "all" => 'a',
                "parents" => 'p',
                "verbose" => 'v',
                _ => return Err(fail(format!("{cmd}: unrecognized option '{arg}'"))),
            });
        } else {
            for c in arg[1..].chars() {
                if !allowed.contains(c) {
                    return Err(fail(format!(
                        "{cmd}: invalid option -- '{c}'\nTry '{cmd} --help' for more information."
                    )));
                }
                flags.push(c);
            }
        }
    }
    Ok((flags, rest))
}
fn permissions(entry: &Entry) -> String {
    let mut text = String::from(if entry.dir { "d" } else { "-" });
    for shift in [6, 3, 0] {
        let bits = (entry.mode >> shift) & 7;
        text.push(if bits & 4 != 0 { 'r' } else { '-' });
        text.push(if bits & 2 != 0 { 'w' } else { '-' });
        text.push(if bits & 1 != 0 { 'x' } else { '-' });
    }
    text
}
fn owner(path: &str) -> &'static str {
    if fs::writable(path) {
        "user"
    } else {
        "root"
    }
}
fn ls_rows(rows: &[(String, &Entry)], long: bool, tty: bool, owner: &str) -> String {
    if rows.is_empty() {
        return String::new();
    }
    if long {
        return rows
            .iter()
            .map(|(name, e)| {
                format!(
                    "{} {} {owner} {owner} {:>6} Jan  1 09:00 {name}\n",
                    permissions(e),
                    if e.dir { 2 } else { 1 },
                    e.size()
                )
            })
            .collect();
    }
    if !tty {
        return rows.iter().map(|(name, _)| format!("{name}\n")).collect();
    }
    // On a terminal, names flow into rows of the window's width.
    let mut text = String::new();
    let mut width = 0;
    for (name, _) in rows {
        let len = name.chars().count();
        if width > 0 && width + 2 + len > COLUMNS {
            text.push('\n');
            width = 0;
        }
        if width > 0 {
            text.push_str("  ");
            width += 2;
        }
        text.push_str(name);
        width += len;
    }
    text + "\n"
}
/// New mode for `chmod`, from an octal or symbolic specification.
fn chmod_mode(spec: &str, current: u32, dir: bool) -> Option<u32> {
    if !spec.is_empty() && spec.len() <= 4 && spec.chars().all(|c| ('0'..='7').contains(&c)) {
        return u32::from_str_radix(spec, 8).ok();
    }
    let mut mode = current;
    for clause in spec.split(',') {
        let at = clause.find(['+', '-', '='])?;
        let (who, rest) = clause.split_at(at);
        let op = rest.chars().next()?;
        let mut bits = 0;
        for p in rest[1..].chars() {
            bits |= match p {
                'r' => 4,
                'w' => 2,
                'x' => 1,
                'X' if dir || current & 0o111 != 0 => 1,
                'X' => 0,
                _ => return None,
            };
        }
        let who = if who.is_empty() { "a" } else { who };
        let mut mask = 0;
        let mut value = 0;
        for w in who.chars() {
            let shifts: &[u32] = match w {
                'u' => &[6],
                'g' => &[3],
                'o' => &[0],
                'a' => &[6, 3, 0],
                _ => return None,
            };
            for s in shifts {
                mask |= 7 << s;
                value |= bits << s;
            }
        }
        mode = match op {
            '+' => mode | value,
            '-' => mode & !value,
            _ => (mode & !mask) | value,
        };
    }
    Some(mode)
}
fn host_of(args: &[String]) -> String {
    // The operand that looks like a host or URL; option values such as `-c 1` do not.
    let operands: Vec<&str> = args
        .iter()
        .map(String::as_str)
        .filter(|a| !a.starts_with('-'))
        .collect();
    let target = operands
        .iter()
        .find(|a| a.contains(['.', ':', '@']))
        .or(operands.last())
        .copied()
        .unwrap_or("");
    let target = target.split("://").last().unwrap_or(target);
    let target = target.rsplit('@').next().unwrap_or(target);
    target.split(['/', ':']).next().unwrap_or(target).to_owned()
}
fn count_arg(args: &[String]) -> Result<(Option<String>, Vec<String>), String> {
    let mut count = None;
    let mut files = vec![];
    let mut i = 0;
    while i < args.len() {
        let a = &args[i];
        if a == "-n" {
            i += 1;
            count = Some(
                args.get(i)
                    .ok_or("option requires an argument -- 'n'")?
                    .clone(),
            );
        } else if let Some(n) = a.strip_prefix("-n") {
            count = Some(n.to_owned());
        } else if a.len() > 1 && a.starts_with('-') && a[1..].chars().all(|c| c.is_ascii_digit()) {
            count = Some(a[1..].to_owned());
        } else if a.len() > 1 && a.starts_with('-') {
            return Err(format!("invalid option -- '{}'", &a[1..]));
        } else {
            files.push(a.clone());
        }
        i += 1;
    }
    Ok((count, files))
}

impl Machine {
    pub(super) fn abs(&self, path: &str) -> String {
        fs::resolve(&self.term.cwd, path)
    }
    pub(super) fn prompt(&self) -> String {
        let cwd = &self.term.cwd;
        let shown = match cwd.strip_prefix(HOME) {
            Some(rest) if rest.is_empty() || rest.starts_with('/') => format!("~{rest}"),
            _ => cwd.clone(),
        };
        format!("user@{HOST}:{shown}$ ")
    }
    fn expand(&self, word: &Word) -> Vec<String> {
        let text = plain(word);
        if !word
            .iter()
            .any(|(c, quoted)| !quoted && matches!(c, '*' | '?' | '['))
        {
            return vec![text];
        }
        let absolute = text.starts_with('/');
        let mut found: Vec<String> = vec![String::new()];
        for segment in word.split(|c| c.0 == '/').filter(|s| !s.is_empty()) {
            let wildcard = segment
                .iter()
                .any(|(c, quoted)| !quoted && matches!(c, '*' | '?' | '['));
            let mut next = vec![];
            for stem in &found {
                let prefix = match (stem.is_empty(), absolute) {
                    (true, true) => "/".to_owned(),
                    (true, false) => String::new(),
                    _ => format!("{stem}/"),
                };
                if !wildcard {
                    next.push(format!("{prefix}{}", plain(&segment.to_vec())));
                    continue;
                }
                let dir = self.abs(if prefix.is_empty() { "." } else { &prefix });
                for (name, _) in self.fs.children(&dir) {
                    if name.starts_with('.') && segment[0].0 != '.' {
                        continue;
                    }
                    let chars: Vec<char> = name.chars().collect();
                    if wild(segment, &chars) {
                        next.push(format!("{prefix}{name}"));
                    }
                }
            }
            found = next;
        }
        found.retain(|path| self.fs.exists(&self.abs(path)));
        if found.is_empty() {
            vec![text]
        } else {
            found
        }
    }
    fn redirect_problem(&self, shown: &str) -> Option<String> {
        let path = self.abs(shown);
        if path == "/dev/null" {
            return None;
        }
        Some(if self.full() {
            format!("bash: {shown}: No space left on device\n")
        } else if self.fs.is_dir(&path) {
            format!("bash: {shown}: Is a directory\n")
        } else if !self.fs.is_dir(fs::parent(&path)) {
            format!("bash: {shown}: No such file or directory\n")
        } else if !fs::writable(&path) {
            format!("bash: {shown}: Permission denied\n")
        } else {
            return None;
        })
    }
    fn redirect_write(&mut self, shown: &str, data: &str, append: bool) {
        let path = self.abs(shown);
        if path == "/dev/null" {
            return;
        }
        let mut content = match self.fs.get(&path) {
            Some(e) if append => e.content.clone(),
            _ => String::new(),
        };
        content.push_str(data);
        self.fs.write(&path, content);
    }
    /// Run one command line. `tty` is false when stdout is captured.
    pub(super) fn run_line(&mut self, line: &str, tty: bool, depth: u8) -> Run {
        let mut run = Run::default();
        let list = match lex(line, &self.term.cwd).and_then(parse) {
            Ok(list) => list,
            Err(problem) => {
                run.shown = format!("bash: {problem}\n");
                run.code = 2;
                return run;
            }
        };
        for (connector, pipeline) in list {
            match connector {
                "&&" if run.code != 0 => continue,
                "||" if run.code == 0 => continue,
                _ => {}
            }
            let mut stdin: Option<String> = None;
            let last = pipeline.len() - 1;
            for (i, cmd) in pipeline.iter().enumerate() {
                let argv: Vec<String> = cmd.words.iter().flat_map(|w| self.expand(w)).collect();
                let mut problem = [&cmd.out, &cmd.err]
                    .into_iter()
                    .flatten()
                    .find_map(|(target, _)| self.redirect_problem(&plain(target)));
                if let Some(source) = &cmd.input {
                    let shown = plain(source);
                    match self.fs.get(&self.abs(&shown)) {
                        Some(e) if !e.dir => stdin = Some(e.content.clone()),
                        _ => problem = Some(format!("bash: {shown}: No such file or directory\n")),
                    }
                }
                let blocked = problem.is_some();
                let mut o = match problem {
                    Some(err) => Out {
                        err,
                        code: 1,
                        ..Out::default()
                    },
                    None => {
                        let to_screen = tty && i == last && cmd.out.is_none();
                        self.exec(&argv, stdin.as_deref(), to_screen, depth)
                    }
                };
                let err = std::mem::take(&mut o.err);
                if cmd.merge {
                    o.out.push_str(&err);
                } else if let Some((target, append)) = &cmd.err {
                    self.redirect_write(&plain(target), &err, *append);
                } else {
                    run.shown.push_str(&err);
                }
                if cmd.to_err {
                    run.shown.push_str(&std::mem::take(&mut o.out));
                }
                run.code = o.code;
                if let Some((target, append)) = &cmd.out {
                    if !blocked {
                        self.redirect_write(&plain(target), &o.out, *append);
                    }
                    stdin = Some(String::new());
                } else if i == last {
                    run.shown.push_str(&o.out);
                    run.stdout.push_str(&o.out);
                } else {
                    stdin = Some(o.out);
                }
            }
        }
        run
    }
    fn canned_reply(&self, argv: &[String]) -> Option<Out> {
        self.canned
            .iter()
            .filter(|(key, _)| {
                let words: Vec<&str> = key.split_whitespace().collect();
                !words.is_empty()
                    && words.len() <= argv.len()
                    && words.iter().zip(argv).all(|(w, a)| w == a)
            })
            .max_by_key(|(key, _)| key.split_whitespace().count())
            .map(|(_, canned)| Out {
                out: canned.out.clone(),
                err: String::new(),
                code: canned.code,
            })
    }
    /// The disk is full: the machine is small on purpose, so no chain of
    /// copies can grow it without bound.
    pub(super) fn full(&self) -> bool {
        self.fs.0.len() > QUOTA_ENTRIES
            || self.fs.0.values().map(|e| e.content.len()).sum::<usize>() > QUOTA_BYTES
    }
    /// Run one command, within the per-action work and output limits.
    pub(super) fn exec(
        &mut self,
        argv: &[String],
        stdin: Option<&str>,
        tty: bool,
        depth: u8,
    ) -> Out {
        self.work += 1;
        if self.work > WORK {
            return Out {
                err: "bash: fork: retry: Resource temporarily unavailable\n".into(),
                code: 254,
                ..Out::default()
            };
        }
        let mut out = self.dispatch(argv, stdin, tty, depth);
        if out.out.len() > OUTPUT {
            let mut cut = OUTPUT;
            while !out.out.is_char_boundary(cut) {
                cut -= 1;
            }
            out.out.truncate(cut);
            out.err
                .push_str("bash: output truncated: pipe buffer limit reached\n");
        }
        out
    }
    fn dispatch(&mut self, argv: &[String], stdin: Option<&str>, tty: bool, depth: u8) -> Out {
        let Some(name) = argv.first() else {
            return Out::default();
        };
        let args = &argv[1..];
        if let Some(out) = self.canned_reply(argv) {
            return out;
        }
        if matches!(name.as_str(), "cp" | "mkdir" | "touch" | "tee") && self.full() {
            return fail(format!("{name}: cannot write: No space left on device"));
        }
        match name.as_str() {
            "pwd" => ok(format!("{}\n", self.term.cwd)),
            "cd" => self.cd(args),
            "ls" => self.ls(args, tty),
            "cat" => self.cat(args, stdin),
            "echo" => echo(args),
            "mkdir" => self.mkdir(args),
            "rmdir" => self.rmdir(args),
            "touch" => self.touch(args),
            "cp" => self.transfer("cp", args),
            "mv" => self.transfer("mv", args),
            "rm" => self.rm(args),
            "ln" => self.ln(args),
            "chmod" => self.chmod(args),
            "stat" => self.stat(args),
            "find" => self.find(args, depth),
            "grep" | "egrep" | "fgrep" => self.grep(name, args, stdin),
            "sed" => self.sed(args, stdin),
            "wc" => self.wc(args, stdin),
            "head" | "tail" => self.head_tail(name, args, stdin),
            "sort" => self.sort(args, stdin),
            "uniq" => self.uniq(args, stdin),
            "tee" => self.tee(args, stdin),
            "xargs" => self.xargs(args, stdin, depth),
            "test" | "[" => self.test(name, args),
            "true" | ":" => Out::default(),
            "false" => Out {
                code: 1,
                ..Out::default()
            },
            "basename" | "dirname" => match args.first() {
                None => fail(format!("{name}: missing operand")),
                Some(path) => {
                    let trimmed = path.trim_end_matches('/');
                    ok(format!(
                        "{}\n",
                        match (name.as_str(), trimmed.rfind('/')) {
                            ("basename", _) => fs::base(trimmed),
                            (_, None) => ".",
                            (_, Some(0)) => "/",
                            (_, Some(at)) => &trimmed[..at],
                        }
                    ))
                }
            },
            "which" => {
                let mut o = Out::default();
                for program in args {
                    let path = format!("/usr/bin/{program}");
                    match self.fs.get(&path) {
                        Some(e) if !e.dir && e.mode & 0o111 != 0 => o.line(path),
                        _ => o.code = 1,
                    }
                }
                o
            }
            "gsettings" => {
                let (out, err, code) = settings::gsettings(&mut self.settings, args);
                Out { out, err, code }
            }
            "pactl" => self.pactl(args),
            "whoami" => ok("user\n"),
            "hostname" => ok(format!("{HOST}\n")),
            "id" => ok("uid=1000(user) gid=1000(user) groups=1000(user)\n"),
            "date" => ok("Mon Jan  1 09:00:00 UTC 2024\n"),
            "uname" => ok(match args.first().map(String::as_str) {
                Some("-a") => {
                    format!("Linux {HOST} 5.15.0-91-generic #101-Ubuntu SMP x86_64 GNU/Linux\n")
                }
                Some("-r") => "5.15.0-91-generic\n".into(),
                Some("-m") => "x86_64\n".into(),
                _ => "Linux\n".into(),
            }),
            "help" => ok(HELP),
            "clear" => {
                self.term.lines.clear();
                Out::default()
            }
            "exit" | "logout" => {
                self.close(App::Terminal);
                Out::default()
            }
            "export" | "alias" | "source" | "unset" | "set" | "read" | "eval" | "exec" => {
                fail(format!(
                    "bash: {name}: shell variables and sourcing are not supported in this shell"
                ))
            }
            "sudo" => fail("user is not in the sudoers file.  This incident will be reported."),
            "su" => fail("su: Authentication failure"),
            "apt" | "apt-get" | "apt-cache" => self.apt(name, args),
            "dpkg" => match args {
                [flag, package, ..] if flag == "-s" || flag == "-l" || flag == "-L" => {
                    if self.fs.is_file(&format!("/usr/bin/{package}")) {
                        ok(format!(
                            "Package: {package}\nStatus: install ok installed\n"
                        ))
                    } else {
                        fail(format!(
                            "dpkg-query: package '{package}' is not installed and no information is available"
                        ))
                    }
                }
                [flag, ..]
                    if flag == "-i"
                        || flag == "--install"
                        || flag == "-r"
                        || flag == "--configure" =>
                {
                    fail("dpkg: error: requested operation requires superuser privilege")
                }
                _ => fail("dpkg: error: need an action option"),
            },
            "update-alternatives" => self.alternatives(args),
            "curl" => Out {
                err: format!("curl: (6) Could not resolve host: {}\n", host_of(args)),
                code: 6,
                ..Out::default()
            },
            "wget" => Out {
                err: format!("wget: unable to resolve host address '{}'\n", host_of(args)),
                code: 4,
                ..Out::default()
            },
            "ping" => Out {
                err: format!(
                    "ping: {}: Temporary failure in name resolution\n",
                    host_of(args)
                ),
                code: 2,
                ..Out::default()
            },
            "ssh" => Out {
                err: format!(
                    "ssh: Could not resolve hostname {}: Temporary failure in name resolution\n",
                    host_of(args)
                ),
                code: 255,
                ..Out::default()
            },
            "python3" | "python3.10" => match args.first().map(String::as_str) {
                Some("--version" | "-V") => ok("Python 3.10.12\n"),
                _ => fail(format!(
                    "{name}: the interpreter cannot be started on this simulated desktop"
                )),
            },
            "gedit" | "gnome-text-editor" | "xdg-open" | "nautilus" | "gnome-control-center" => {
                self.launch(name, args)
            }
            "gio" => match args {
                [verb, paths @ ..] if verb == "trash" && !paths.is_empty() => {
                    let mut o = Out::default();
                    for shown in paths {
                        let path = self.abs(shown);
                        if let Err(problem) = self.trash(&path) {
                            o.error(format!("gio: {shown}: {problem}"));
                        }
                    }
                    o
                }
                _ => fail("gio: only `gio trash FILE…` is available on this desktop"),
            },
            "nano" | "vim" | "vi" | "emacs" | "less" | "more" | "top" | "man" => Out {
                err: format!("bash: {name}: command not found\n"),
                code: 127,
                ..Out::default()
            },
            "bash" | "sh" => match args.first() {
                Some(script) if !script.starts_with('-') => self.script(script, depth, false),
                _ => fail(format!(
                    "{name}: only `{name} SCRIPT` is supported in this shell"
                )),
            },
            _ if name.contains('/') => self.script(name, depth, true),
            _ => Out {
                err: format!("bash: {name}: command not found\n"),
                code: 127,
                ..Out::default()
            },
        }
    }
    fn script(&mut self, shown: &str, depth: u8, direct: bool) -> Out {
        let path = self.abs(shown);
        let prefix = "bash: ";
        let content = match self.fs.get(&path) {
            None => {
                return Out {
                    err: format!("{prefix}{shown}: No such file or directory\n"),
                    code: 127,
                    ..Out::default()
                }
            }
            Some(e) if e.dir => {
                return Out {
                    err: format!("{prefix}{shown}: Is a directory\n"),
                    code: 126,
                    ..Out::default()
                }
            }
            Some(e) if direct && e.mode & 0o111 == 0 => {
                return Out {
                    err: format!("{prefix}{shown}: Permission denied\n"),
                    code: 126,
                    ..Out::default()
                }
            }
            Some(e) if !fs::writable(&path) || e.size.is_some() => {
                return fail(format!(
                    "{shown}: cannot execute binary file on this simulated desktop"
                ))
            }
            Some(e) => e.content.clone(),
        };
        if depth >= 3 {
            return fail(format!("{shown}: script nesting is too deep"));
        }
        let mut o = Out::default();
        for line in content.lines().filter(|l| !l.trim().is_empty()) {
            let run = self.run_line(line, false, depth + 1);
            o.out.push_str(&run.shown);
            o.code = run.code;
        }
        o
    }
    fn launch(&mut self, name: &str, args: &[String]) -> Out {
        let target = args.iter().find(|a| !a.starts_with('-'));
        match (name, target) {
            ("gnome-control-center", panel) => {
                if let Some(panel) = panel {
                    if let Some(found) = settings::PANELS
                        .iter()
                        .find(|p| p.to_lowercase().starts_with(&panel.to_lowercase()))
                    {
                        self.panel = (*found).to_owned();
                    }
                }
                self.raise(App::Settings);
                Out::default()
            }
            ("nautilus", None) => {
                self.raise(App::Files);
                Out::default()
            }
            ("gedit" | "gnome-text-editor", None) => {
                self.raise(App::Editor);
                Out::default()
            }
            ("xdg-open", None) => fail("xdg-open: missing argument"),
            (_, Some(shown)) => {
                let path = self.abs(shown);
                match self.fs.get(&path).map(|e| e.dir) {
                    Some(true) if name == "gedit" || name == "gnome-text-editor" => {
                        fail(format!("{name}: {shown}: Is a directory"))
                    }
                    Some(true) => {
                        self.go(path);
                        self.raise(App::Files);
                        Out::default()
                    }
                    Some(false) if name == "nautilus" => {
                        self.go(fs::parent(&path).to_owned());
                        self.files.selected = vec![fs::base(&path).to_owned()];
                        self.raise(App::Files);
                        Out::default()
                    }
                    Some(false) => match self.open_in_editor(&path) {
                        Ok(()) => Out::default(),
                        Err(problem) => fail(format!("{name}: {problem}")),
                    },
                    None if name == "gedit" || name == "gnome-text-editor" => {
                        self.new_document(path);
                        Out::default()
                    }
                    None => fail(format!("{name}: {shown}: No such file or directory")),
                }
            }
            (_, None) => Out::default(),
        }
    }
    fn cd(&mut self, args: &[String]) -> Out {
        if args.len() > 1 {
            return fail("bash: cd: too many arguments");
        }
        let target = args.first().map_or(HOME, String::as_str);
        let path = self.abs(target);
        match self.fs.get(&path) {
            None => fail(format!("bash: cd: {target}: No such file or directory")),
            Some(e) if !e.dir => fail(format!("bash: cd: {target}: Not a directory")),
            Some(_) => {
                self.term.cwd = path;
                Out::default()
            }
        }
    }
    fn ls(&self, args: &[String], tty: bool) -> Out {
        let (flags, mut paths) = match options(args, "laR1hAFdtrS", "ls") {
            Ok(parsed) => parsed,
            Err(out) => return out,
        };
        if paths.is_empty() {
            paths.push(".".into());
        }
        let long = flags.contains('l');
        let all = flags.contains('a') || flags.contains('A');
        let recursive = flags.contains('R');
        let mut o = Out::default();
        let mut files: Vec<(String, &Entry)> = vec![];
        let mut dirs: Vec<(String, String)> = vec![];
        for shown in &paths {
            let path = self.abs(shown);
            match self.fs.get(&path) {
                None => {
                    o.error(format!(
                        "ls: cannot access '{shown}': No such file or directory"
                    ));
                    o.code = 2;
                }
                Some(e) if e.dir && !flags.contains('d') => dirs.push((shown.clone(), path)),
                Some(e) => files.push((shown.clone(), e)),
            }
        }
        o.out
            .push_str(&ls_rows(&files, long, tty, owner(&self.term.cwd)));
        let headers = recursive || paths.len() > 1;
        let mut first = files.is_empty();
        dirs.reverse();
        while let Some((shown, path)) = dirs.pop() {
            if !first {
                o.out.push('\n');
            }
            first = false;
            if headers {
                o.line(format!("{shown}:"));
            }
            let rows: Vec<(String, &Entry)> = self
                .fs
                .children(&path)
                .into_iter()
                .filter(|(name, _)| all || !name.starts_with('.'))
                .map(|(name, e)| (name.to_owned(), e))
                .collect();
            if long {
                o.line(format!("total {}", rows.len() * 4));
            }
            o.out.push_str(&ls_rows(&rows, long, tty, owner(&path)));
            if recursive {
                for (name, e) in rows.iter().rev() {
                    if e.dir {
                        dirs.push((
                            format!("{}/{name}", shown.trim_end_matches('/')),
                            fs::join(&path, name),
                        ));
                    }
                }
            }
        }
        o
    }
    /// Text of the named files, or stdin when none are named.
    fn inputs(
        &self,
        cmd: &str,
        files: &[String],
        stdin: Option<&str>,
        o: &mut Out,
    ) -> Vec<(String, String)> {
        if files.is_empty() {
            return vec![(String::new(), stdin.unwrap_or("").to_owned())];
        }
        let mut found = vec![];
        for shown in files {
            if shown == "-" {
                found.push((shown.clone(), stdin.unwrap_or("").to_owned()));
                continue;
            }
            match self.fs.get(&self.abs(shown)) {
                None => o.error(format!("{cmd}: {shown}: No such file or directory")),
                Some(e) if e.dir => o.error(format!("{cmd}: {shown}: Is a directory")),
                Some(e) => found.push((shown.clone(), e.content.clone())),
            }
        }
        found
    }
    fn cat(&self, args: &[String], stdin: Option<&str>) -> Out {
        let (flags, files) = match options(args, "nA", "cat") {
            Ok(parsed) => parsed,
            Err(out) => return out,
        };
        let mut o = Out::default();
        let mut number = 0;
        for (_, content) in self.inputs("cat", &files, stdin, &mut o) {
            if flags.contains('n') {
                for line in content.lines() {
                    number += 1;
                    o.line(format!("{number:>6}\t{line}"));
                }
            } else {
                o.out.push_str(&content);
            }
        }
        o
    }
    fn mkdir(&mut self, args: &[String]) -> Out {
        let (flags, paths) = match options(args, "pv", "mkdir") {
            Ok(parsed) => parsed,
            Err(out) => return out,
        };
        if paths.is_empty() {
            return fail("mkdir: missing operand");
        }
        let mut o = Out::default();
        for shown in &paths {
            let path = self.abs(shown);
            let problem = if self.fs.is_dir(&path) && flags.contains('p') {
                continue;
            } else if self.fs.exists(&path) {
                "File exists"
            } else if !fs::writable(&path) {
                "Permission denied"
            } else if flags.contains('p') {
                match self.fs.mkdir_p(&path) {
                    Ok(()) => continue,
                    Err(problem) => problem,
                }
            } else if !self.fs.is_dir(fs::parent(&path)) {
                "No such file or directory"
            } else {
                self.fs.0.insert(path, Entry::folder());
                continue;
            };
            o.error(format!(
                "mkdir: cannot create directory '{shown}': {problem}"
            ));
        }
        o
    }
    fn rmdir(&mut self, args: &[String]) -> Out {
        if args.is_empty() {
            return fail("rmdir: missing operand");
        }
        let mut o = Out::default();
        for shown in args {
            let path = self.abs(shown);
            let problem = match self.fs.get(&path) {
                None => "No such file or directory",
                Some(e) if !e.dir => "Not a directory",
                Some(_) if !self.fs.children(&path).is_empty() => "Directory not empty",
                Some(_) if !fs::writable(&path) => "Permission denied",
                Some(_) => {
                    self.fs.remove(&path);
                    continue;
                }
            };
            o.error(format!("rmdir: failed to remove '{shown}': {problem}"));
        }
        o
    }
    fn touch(&mut self, args: &[String]) -> Out {
        if args.is_empty() {
            return fail("touch: missing file operand");
        }
        let mut o = Out::default();
        for shown in args.iter().filter(|a| !a.starts_with('-')) {
            let path = self.abs(shown);
            if self.fs.exists(&path) {
                continue;
            }
            if !self.fs.is_dir(fs::parent(&path)) {
                o.error(format!(
                    "touch: cannot touch '{shown}': No such file or directory"
                ));
            } else if !fs::writable(&path) {
                o.error(format!("touch: cannot touch '{shown}': Permission denied"));
            } else {
                self.fs.write(&path, String::new());
            }
        }
        o
    }
    /// `cp` and `mv` share operand handling.
    fn transfer(&mut self, cmd: &str, args: &[String]) -> Out {
        let mut into: Option<String> = None;
        let mut rest = vec![];
        let mut args_iter = args.iter();
        while let Some(arg) = args_iter.next() {
            if arg == "-t" {
                into = args_iter.next().cloned();
            } else if let Some(dir) = arg.strip_prefix("--target-directory=") {
                into = Some(dir.to_owned());
            } else {
                rest.push(arg.clone());
            }
        }
        let (flags, mut operands) = match options(&rest, "rRafpvnuT", cmd) {
            Ok(parsed) => parsed,
            Err(out) => return out,
        };
        let recursive = cmd == "mv" || flags.contains(['r', 'R', 'a']);
        let dest = match into {
            Some(dir) => dir,
            None if operands.len() >= 2 => operands.pop().unwrap(),
            None => {
                return fail(match operands.first() {
                    None => format!("{cmd}: missing file operand"),
                    Some(only) => format!("{cmd}: missing destination file operand after '{only}'"),
                })
            }
        };
        if operands.is_empty() {
            return fail(format!("{cmd}: missing file operand"));
        }
        let dest_path = self.abs(&dest);
        let dest_is_dir = self.fs.is_dir(&dest_path);
        if !dest_is_dir && (operands.len() > 1 || dest.ends_with('/')) {
            return fail(if operands.len() > 1 {
                format!("{cmd}: target '{dest}' is not a directory")
            } else {
                format!("{cmd}: cannot create regular file '{dest}': Not a directory")
            });
        }
        let mut o = Out::default();
        for shown in &operands {
            let source = self.abs(shown);
            let Some(entry) = self.fs.get(&source).cloned() else {
                o.error(format!(
                    "{cmd}: cannot stat '{shown}': No such file or directory"
                ));
                continue;
            };
            if entry.dir && !recursive {
                o.error(format!(
                    "cp: -r not specified; omitting directory '{shown}'"
                ));
                continue;
            }
            let (target, target_shown) = if dest_is_dir {
                let name = fs::base(&source);
                (
                    fs::join(&dest_path, name),
                    format!("{}/{name}", dest.trim_end_matches('/')),
                )
            } else {
                (dest_path.clone(), dest.clone())
            };
            let existing = self.fs.get(&target).map(|e| e.dir);
            let blocked = |reason: &str| {
                if cmd == "mv" {
                    format!("mv: cannot move '{shown}' to '{target_shown}': {reason}")
                } else if entry.dir {
                    format!("cp: cannot create directory '{target_shown}': {reason}")
                } else {
                    format!("cp: cannot create regular file '{target_shown}': {reason}")
                }
            };
            let problem = if target == source {
                Some(format!(
                    "{cmd}: '{shown}' and '{target_shown}' are the same file"
                ))
            } else if entry.dir && fs::within(&target, &source) {
                Some(if cmd == "cp" {
                    format!("cp: cannot copy a directory, '{shown}', into itself, '{target_shown}'")
                } else {
                    format!(
                        "mv: cannot move '{shown}' to a subdirectory of itself, '{target_shown}'"
                    )
                })
            } else if !self.fs.is_dir(fs::parent(&target)) {
                Some(blocked("No such file or directory"))
            } else if !fs::writable(&target) || (cmd == "mv" && !fs::writable(&source)) {
                Some(blocked("Permission denied"))
            } else if entry.dir && existing == Some(false) {
                Some(format!(
                    "{cmd}: cannot overwrite non-directory '{target_shown}' with directory '{shown}'"
                ))
            } else if !entry.dir && existing == Some(true) {
                Some(format!(
                    "{cmd}: cannot overwrite directory '{target_shown}' with non-directory"
                ))
            } else if cmd == "mv" && existing == Some(true) && !self.fs.children(&target).is_empty()
            {
                Some(format!(
                    "mv: cannot move '{shown}' to '{target_shown}': Directory not empty"
                ))
            } else {
                None
            };
            if let Some(problem) = problem {
                o.error(problem);
                continue;
            }
            if cmd == "mv" {
                self.fs.remove(&target);
                self.fs.move_tree(&source, &target);
            } else if entry.dir {
                self.fs.copy_tree(&source, &target);
            } else {
                let mode = self.fs.get(&target).map_or(entry.mode, |e| e.mode);
                self.fs.0.insert(target, Entry { mode, ..entry });
            }
        }
        o
    }
    fn rm(&mut self, args: &[String]) -> Out {
        let (flags, paths) = match options(args, "rRfvi", "rm") {
            Ok(parsed) => parsed,
            Err(out) => return out,
        };
        let force = flags.contains('f');
        if paths.is_empty() {
            return if force {
                Out::default()
            } else {
                fail("rm: missing operand")
            };
        }
        let mut o = Out::default();
        for shown in &paths {
            let path = self.abs(shown);
            let problem = match self.fs.get(&path) {
                None if force => continue,
                None => "No such file or directory",
                Some(_) if path == "/" => "it is dangerous to operate recursively on '/'",
                Some(e) if e.dir && !flags.contains(['r', 'R']) => "Is a directory",
                Some(_) if !fs::writable(&path) => "Permission denied",
                Some(_) => {
                    self.fs.remove(&path);
                    continue;
                }
            };
            o.error(format!("rm: cannot remove '{shown}': {problem}"));
        }
        o
    }
    fn ln(&mut self, args: &[String]) -> Out {
        let operands: Vec<&String> = args.iter().filter(|a| !a.starts_with('-')).collect();
        let Some(link) = operands.last() else {
            return fail("ln: missing file operand");
        };
        let reason = if fs::writable(&self.abs(link)) {
            "Operation not permitted (links are not supported on this file system)"
        } else {
            "Permission denied"
        };
        fail(format!("ln: failed to create link '{link}': {reason}"))
    }
    fn chmod(&mut self, args: &[String]) -> Out {
        let recursive = args.iter().any(|a| a == "-R" || a == "--recursive");
        let operands: Vec<&String> = args
            .iter()
            .filter(|a| !matches!(a.as_str(), "-R" | "--recursive" | "-v" | "-f" | "-c"))
            .collect();
        let Some((spec, files)) = operands.split_first() else {
            return fail("chmod: missing operand");
        };
        if files.is_empty() {
            return fail(format!("chmod: missing operand after '{spec}'"));
        }
        if chmod_mode(spec, 0, false).is_none() {
            return fail(format!("chmod: invalid mode: '{spec}'"));
        }
        let mut o = Out::default();
        for shown in files {
            let path = self.abs(shown);
            if !self.fs.exists(&path) {
                o.error(format!(
                    "chmod: cannot access '{shown}': No such file or directory"
                ));
                continue;
            }
            let mut targets = vec![path.clone()];
            if recursive {
                targets.extend(self.fs.descendants(&path));
            }
            for target in targets {
                if !fs::writable(&target) {
                    o.error(format!(
                        "chmod: changing permissions of '{target}': Operation not permitted"
                    ));
                    continue;
                }
                if let Some(e) = self.fs.0.get_mut(&target) {
                    if let Some(mode) = chmod_mode(spec, e.mode, e.dir) {
                        e.mode = mode;
                    }
                }
            }
        }
        o
    }
    fn stat(&self, args: &[String]) -> Out {
        let mut format = None;
        let mut files = vec![];
        let mut iter = args.iter();
        while let Some(arg) = iter.next() {
            if arg == "-c" || arg == "--format" {
                format = iter.next().cloned();
            } else if let Some(f) = arg.strip_prefix("--format=").or(arg.strip_prefix("-c")) {
                format = Some(f.to_owned());
            } else {
                files.push(arg);
            }
        }
        if files.is_empty() {
            return fail("stat: missing operand");
        }
        let mut o = Out::default();
        for shown in files {
            let path = self.abs(shown);
            let Some(e) = self.fs.get(&path) else {
                o.error(format!(
                    "stat: cannot statx '{shown}': No such file or directory"
                ));
                continue;
            };
            let kind = if e.dir { "directory" } else { "regular file" };
            let who = owner(&path);
            match &format {
                Some(f) => o.line(
                    f.replace("%a", &format!("{:o}", e.mode))
                        .replace("%A", &permissions(e))
                        .replace("%n", shown)
                        .replace("%s", &e.size().to_string())
                        .replace("%F", kind)
                        .replace("%U", who)
                        .replace("%G", who),
                ),
                None => o.line(format!(
                    "  File: {shown}\n  Size: {}\t{kind}\nAccess: ({:04o}/{})  Uid: {who}   Gid: {who}",
                    e.size(),
                    e.mode,
                    permissions(e)
                )),
            }
        }
        o
    }
    fn walk(
        &self,
        shown: &str,
        path: &str,
        depth: usize,
        max: usize,
        found: &mut Vec<(String, String, usize)>,
    ) {
        found.push((shown.to_owned(), path.to_owned(), depth));
        if depth >= max || !self.fs.is_dir(path) {
            return;
        }
        let names: Vec<String> = self
            .fs
            .children(path)
            .into_iter()
            .map(|(name, _)| name.to_owned())
            .collect();
        for name in names {
            self.walk(
                &format!("{}/{name}", shown.trim_end_matches('/')),
                &fs::join(path, &name),
                depth + 1,
                max,
                found,
            );
        }
    }
    fn find(&mut self, args: &[String], depth: u8) -> Out {
        enum Test {
            Name(String, bool),
            Kind(char),
            Perm(u32, bool),
            Empty,
        }
        enum Action {
            Print,
            Delete,
            Exec(Vec<String>, bool),
        }
        let mut i = 0;
        let mut roots = vec![];
        while i < args.len() && !args[i].starts_with('-') && args[i] != "!" {
            roots.push(args[i].clone());
            i += 1;
        }
        if roots.is_empty() {
            roots.push(".".into());
        }
        let mut tests: Vec<(bool, Test)> = vec![];
        let (mut min, mut max) = (0usize, usize::MAX);
        let mut action = Action::Print;
        let mut negate = false;
        while i < args.len() {
            let flag = args[i].as_str();
            i += 1;
            let value = |i: &mut usize| -> Result<String, Out> {
                let v = args
                    .get(*i)
                    .cloned()
                    .ok_or_else(|| fail(format!("find: missing argument to `{flag}'")));
                *i += 1;
                v
            };
            let test = match flag {
                "!" | "-not" => {
                    negate = !negate;
                    continue;
                }
                "-a" | "-and" | "-print" => continue,
                "-name" | "-iname" => match value(&mut i) {
                    Ok(v) => Test::Name(v, flag == "-iname"),
                    Err(out) => return out,
                },
                "-type" => match value(&mut i) {
                    Ok(v) if v == "f" || v == "d" => Test::Kind(v.chars().next().unwrap()),
                    Ok(v) => return fail(format!("find: Unknown argument to -type: {v}")),
                    Err(out) => return out,
                },
                "-perm" => match value(&mut i) {
                    Ok(v) => {
                        let all_bits = v.starts_with('-');
                        match u32::from_str_radix(v.trim_start_matches(['-', '/']), 8) {
                            Ok(mode) => Test::Perm(mode, all_bits),
                            Err(_) => return fail(format!("find: invalid mode '{v}'")),
                        }
                    }
                    Err(out) => return out,
                },
                "-empty" => Test::Empty,
                "-maxdepth" | "-mindepth" => match value(&mut i).map(|v| v.parse::<usize>()) {
                    Ok(Ok(n)) => {
                        if flag == "-maxdepth" {
                            max = n;
                        } else {
                            min = n;
                        }
                        continue;
                    }
                    Ok(Err(_)) => {
                        return fail(format!(
                            "find: Expected a positive decimal integer argument to {flag}"
                        ))
                    }
                    Err(out) => return out,
                },
                "-delete" => {
                    action = Action::Delete;
                    continue;
                }
                "-exec" | "-execdir" => {
                    let Some(len) = args[i..].iter().position(|a| a == ";" || a == "+") else {
                        return fail("find: missing argument to `-exec'");
                    };
                    action = Action::Exec(args[i..i + len].to_vec(), args[i + len] == "+");
                    i += len + 1;
                    continue;
                }
                other => return fail(format!("find: unknown predicate `{other}'")),
            };
            tests.push((std::mem::take(&mut negate), test));
        }
        let mut o = Out::default();
        let mut found = vec![];
        for root in &roots {
            let path = self.abs(root);
            if self.fs.exists(&path) {
                self.walk(root, &path, 0, max, &mut found);
            } else {
                o.error(format!("find: '{root}': No such file or directory"));
            }
        }
        found.retain(|(_, path, level)| {
            let Some(e) = self.fs.get(path) else {
                return false;
            };
            *level >= min
                && tests.iter().all(|(negated, test)| {
                    let hit = match test {
                        Test::Name(pattern, ci) => wild_str(pattern, fs::base(path), *ci),
                        Test::Kind(kind) => e.dir == (*kind == 'd'),
                        Test::Perm(mode, all_bits) => {
                            if *all_bits {
                                e.mode & mode == *mode
                            } else {
                                e.mode == *mode
                            }
                        }
                        Test::Empty => {
                            if e.dir {
                                self.fs.children(path).is_empty()
                            } else {
                                e.size() == 0
                            }
                        }
                    };
                    hit != *negated
                })
        });
        match action {
            Action::Print => {
                for (shown, _, _) in &found {
                    o.line(shown);
                }
            }
            Action::Delete => {
                for (shown, path, _) in found.iter().rev() {
                    if !fs::writable(path) {
                        o.error(format!("find: cannot delete '{shown}': Permission denied"));
                    } else if !self.fs.children(path).is_empty() {
                        o.error(format!(
                            "find: cannot delete '{shown}': Directory not empty"
                        ));
                    } else {
                        self.fs.remove(path);
                    }
                }
            }
            Action::Exec(template, batch) => {
                if template.is_empty() {
                    return fail("find: missing argument to `-exec'");
                }
                let shown: Vec<&String> = found.iter().map(|f| &f.0).collect();
                let runs: Vec<Vec<String>> = if batch {
                    if shown.is_empty() {
                        vec![]
                    } else {
                        vec![template
                            .iter()
                            .flat_map(|arg| {
                                if arg == "{}" {
                                    shown.iter().map(|s| (*s).clone()).collect()
                                } else {
                                    vec![arg.clone()]
                                }
                            })
                            .collect()]
                    }
                } else {
                    shown
                        .iter()
                        .map(|s| template.iter().map(|arg| arg.replace("{}", s)).collect())
                        .collect()
                };
                for argv in runs {
                    o.absorb(self.exec(&argv, None, false, depth));
                }
            }
        }
        o
    }
    fn grep(&self, name: &str, args: &[String], stdin: Option<&str>) -> Out {
        let mut flags = String::new();
        let mut pattern: Option<String> = None;
        let mut include: Option<String> = None;
        let mut operands = vec![];
        let mut iter = args.iter();
        while let Some(arg) = iter.next() {
            if let Some(glob) = arg.strip_prefix("--include=") {
                include = Some(glob.to_owned());
            } else if arg.starts_with("--color") {
            } else if arg == "-e" {
                pattern = iter.next().cloned();
            } else if arg.len() > 1 && arg.starts_with('-') {
                for c in arg[1..].chars() {
                    if !"rRnclivEFohHqs".contains(c) {
                        return Out {
                            err: format!("grep: invalid option -- '{c}'\n"),
                            code: 2,
                            ..Out::default()
                        };
                    }
                    flags.push(c);
                }
            } else {
                operands.push(arg.clone());
            }
        }
        let has = |c: char| flags.contains(c);
        if pattern.is_none() && !operands.is_empty() {
            pattern = Some(operands.remove(0));
        }
        let Some(pattern) = pattern else {
            return Out {
                err: "Usage: grep [OPTION]... PATTERNS [FILE]...\n".into(),
                code: 2,
                ..Out::default()
            };
        };
        let recursive = has('r') || has('R');
        if recursive && operands.is_empty() {
            operands.push(".".into());
        }
        let mut o = Out::default();
        let mut sources: Vec<(String, String)> = vec![];
        if operands.is_empty() {
            sources.push((String::new(), stdin.unwrap_or("").to_owned()));
        }
        for shown in &operands {
            let path = self.abs(shown);
            match self.fs.get(&path) {
                None => o.error(format!("grep: {shown}: No such file or directory")),
                Some(e) if e.dir && !recursive => o.error(format!("grep: {shown}: Is a directory")),
                Some(e) if e.dir => {
                    let mut found = vec![];
                    self.walk(shown, &path, 0, usize::MAX, &mut found);
                    for (shown, path, _) in found {
                        let Some(e) = self.fs.get(&path).filter(|e| !e.dir) else {
                            continue;
                        };
                        if include
                            .as_ref()
                            .is_none_or(|g| wild_str(g, fs::base(&path), false))
                        {
                            sources.push((
                                shown.strip_prefix("./").unwrap_or(&shown).to_owned(),
                                e.content.clone(),
                            ));
                        }
                    }
                }
                Some(e) => sources.push((shown.clone(), e.content.clone())),
            }
        }
        let errors = o.code != 0;
        let fixed = has('F') || name == "fgrep";
        let regex = Regex::new(&pattern, has('E') || name == "egrep", has('i'));
        let needle = if has('i') {
            pattern.to_lowercase()
        } else {
            pattern.clone()
        };
        let named = (has('H') || operands.len() > 1 || recursive) && !has('h');
        let mut any = false;
        for (shown, content) in &sources {
            let label = if named {
                format!("{shown}:")
            } else {
                String::new()
            };
            let mut count = 0;
            for (number, line) in content.lines().enumerate() {
                let chars: Vec<char> = line.chars().collect();
                let span = if fixed {
                    let hay = if has('i') {
                        line.to_lowercase()
                    } else {
                        line.to_owned()
                    };
                    hay.find(&needle).map(|at| {
                        let start = hay[..at].chars().count();
                        (start, start + needle.chars().count())
                    })
                } else {
                    regex.find(&chars, 0)
                };
                if span.is_some() == has('v') {
                    continue;
                }
                count += 1;
                if has('c') || has('l') || has('q') {
                    continue;
                }
                let prefix = if has('n') {
                    format!("{label}{}:", number + 1)
                } else {
                    label.clone()
                };
                match span {
                    Some((mut start, mut end)) if has('o') => loop {
                        if let Some(found) = chars.get(start..end).filter(|found| !found.is_empty())
                        {
                            o.line(format!("{prefix}{}", found.iter().collect::<String>()));
                        }
                        let from = end.max(start + 1);
                        match (fixed, regex.find(&chars, from)) {
                            (false, Some(next)) if from <= chars.len() => (start, end) = next,
                            _ => break,
                        }
                    },
                    _ => o.line(format!("{prefix}{line}")),
                }
            }
            any |= count > 0;
            if has('c') {
                o.line(format!("{label}{count}"));
            } else if has('l') && count > 0 {
                o.line(shown);
            }
        }
        o.code = match (any, errors) {
            (true, _) => 0,
            (false, false) => 1,
            (false, true) => 2,
        };
        o
    }
    fn sed(&mut self, args: &[String], stdin: Option<&str>) -> Out {
        let mut in_place = false;
        let mut extended = false;
        let mut quiet = false;
        let mut scripts = vec![];
        let mut files = vec![];
        let mut iter = args.iter();
        while let Some(arg) = iter.next() {
            match arg.as_str() {
                "-i" | "--in-place" => in_place = true,
                "-E" | "-r" => extended = true,
                "-n" => quiet = true,
                "-e" => scripts.extend(iter.next().cloned()),
                _ if scripts.is_empty() => scripts.push(arg.clone()),
                _ => files.push(arg.clone()),
            }
        }
        if scripts.is_empty() {
            return fail("Usage: sed [OPTION]... {script-only-if-no-other-script} [input-file]...");
        }
        enum Edit {
            Substitute(Regex, String, bool),
            Delete(Regex),
            Print(Regex),
        }
        let mut edits = vec![];
        for script in scripts.iter().flat_map(|s| s.split(';')) {
            let script = script.trim();
            let cs: Vec<char> = script.chars().collect();
            let unsupported = || {
                fail(format!("sed: -e expression #1, char 1: unsupported command `{script}' (only s/RE/TEXT/[gi], /RE/d and /RE/p)"))
            };
            match cs.first() {
                Some('s') if cs.len() > 1 => {
                    let delimiter = cs[1];
                    let mut parts = vec![String::new()];
                    let mut i = 2;
                    while i < cs.len() {
                        if cs[i] == '\\' && cs.get(i + 1) == Some(&delimiter) {
                            parts.last_mut().unwrap().push(delimiter);
                            i += 2;
                        } else if cs[i] == delimiter {
                            parts.push(String::new());
                            i += 1;
                        } else {
                            parts.last_mut().unwrap().push(cs[i]);
                            i += 1;
                        }
                    }
                    if parts.len() != 3 {
                        return fail("sed: -e expression #1: unterminated `s' command");
                    }
                    let regex = Regex::new(&parts[0], extended, parts[2].contains(['i', 'I']));
                    edits.push(Edit::Substitute(
                        regex,
                        parts[1].clone(),
                        parts[2].contains('g'),
                    ));
                }
                Some('/')
                    if script.len() > 2 && (script.ends_with("/d") || script.ends_with("/p")) =>
                {
                    let regex = Regex::new(&script[1..script.len() - 2], extended, false);
                    edits.push(if script.ends_with('d') {
                        Edit::Delete(regex)
                    } else {
                        Edit::Print(regex)
                    });
                }
                _ => return unsupported(),
            }
        }
        let mut o = Out::default();
        let sources = self.inputs("sed", &files, stdin, &mut o);
        if in_place && files.is_empty() {
            return fail("sed: no input files");
        }
        for (shown, content) in sources {
            let mut result = String::new();
            'line: for line in content.lines() {
                let mut line = line.to_owned();
                let mut printed = false;
                for edit in &edits {
                    match edit {
                        Edit::Delete(regex) => {
                            if regex.is_match(&line) {
                                continue 'line;
                            }
                        }
                        Edit::Print(regex) => printed |= regex.is_match(&line),
                        Edit::Substitute(regex, replacement, global) => {
                            let chars: Vec<char> = line.chars().collect();
                            let mut rebuilt = String::new();
                            let mut at = 0;
                            while let Some((start, end)) = regex.find(&chars, at) {
                                rebuilt.extend(&chars[at..start]);
                                let matched: String = chars[start..end].iter().collect();
                                let mut escaped = false;
                                for c in replacement.chars() {
                                    if escaped {
                                        rebuilt.push(if c == 'n' { '\n' } else { c });
                                        escaped = false;
                                    } else if c == '\\' {
                                        escaped = true;
                                    } else if c == '&' {
                                        rebuilt.push_str(&matched);
                                    } else {
                                        rebuilt.push(c);
                                    }
                                }
                                at = end;
                                if end == start {
                                    if let Some(c) = chars.get(end) {
                                        rebuilt.push(*c);
                                    }
                                    at += 1;
                                }
                                if !global || at > chars.len() {
                                    break;
                                }
                            }
                            if at < chars.len() {
                                rebuilt.extend(&chars[at..]);
                            }
                            line = rebuilt;
                        }
                    }
                }
                if !quiet || printed {
                    result.push_str(&line);
                    result.push('\n');
                }
                if printed && !quiet {
                    result.push_str(&line);
                    result.push('\n');
                }
            }
            if in_place {
                let path = self.abs(&shown);
                if fs::writable(&path) {
                    self.fs.write(&path, result);
                } else {
                    o.error(format!(
                        "sed: couldn't open temporary file: {shown}: Permission denied"
                    ));
                }
            } else {
                o.out.push_str(&result);
            }
        }
        o
    }
    fn wc(&self, args: &[String], stdin: Option<&str>) -> Out {
        let (flags, files) = match options(args, "lwcm", "wc") {
            Ok(parsed) => parsed,
            Err(out) => return out,
        };
        let mut o = Out::default();
        let mut totals = [0usize; 3];
        let sources = self.inputs("wc", &files, stdin, &mut o);
        let row = |counts: [usize; 3], label: &str| {
            let mut cells: Vec<String> = vec![];
            for (flag, count) in [("l", counts[0]), ("w", counts[1]), ("cm", counts[2])] {
                if flags.is_empty() || flags.contains(|c: char| flag.contains(c)) {
                    cells.push(count.to_string());
                }
            }
            if !label.is_empty() {
                cells.push(label.to_owned());
            }
            cells.join(" ")
        };
        for (shown, content) in &sources {
            let counts = [
                content.matches('\n').count(),
                content.split_whitespace().count(),
                content.len(),
            ];
            for (total, count) in totals.iter_mut().zip(counts) {
                *total += count;
            }
            o.line(row(counts, shown));
        }
        if sources.len() > 1 {
            o.line(row(totals, "total"));
        }
        o
    }
    fn head_tail(&self, cmd: &str, args: &[String], stdin: Option<&str>) -> Out {
        let (count, files) = match count_arg(args) {
            Ok(parsed) => parsed,
            Err(problem) => return fail(format!("{cmd}: {problem}")),
        };
        let count = count.unwrap_or_else(|| "10".into());
        let from_line = cmd == "tail" && count.starts_with('+');
        let Ok(n) = count.trim_start_matches('+').parse::<usize>() else {
            return fail(format!("{cmd}: invalid number of lines: '{count}'"));
        };
        let mut o = Out::default();
        let sources = self.inputs(cmd, &files, stdin, &mut o);
        let many = sources.len() > 1;
        for (index, (shown, content)) in sources.iter().enumerate() {
            if many {
                o.line(format!(
                    "{}==> {shown} <==",
                    if index > 0 { "\n" } else { "" }
                ));
            }
            let lines: Vec<&str> = content.lines().collect();
            let kept = if cmd == "head" {
                &lines[..n.min(lines.len())]
            } else if from_line {
                &lines[n.saturating_sub(1).min(lines.len())..]
            } else {
                &lines[lines.len().saturating_sub(n)..]
            };
            for line in kept {
                o.line(line);
            }
        }
        o
    }
    fn sort(&self, args: &[String], stdin: Option<&str>) -> Out {
        let (flags, files) = match options(args, "rnuf", "sort") {
            Ok(parsed) => parsed,
            Err(out) => return out,
        };
        let mut o = Out::default();
        let sources = self.inputs("sort", &files, stdin, &mut o);
        let mut lines: Vec<&str> = sources.iter().flat_map(|(_, c)| c.lines()).collect();
        let number = |line: &str| -> f64 {
            let digits: String = line
                .trim_start()
                .chars()
                .enumerate()
                .take_while(|(i, c)| c.is_ascii_digit() || *c == '.' || (*i == 0 && *c == '-'))
                .map(|(_, c)| c)
                .collect();
            digits.parse().unwrap_or(0.0)
        };
        if flags.contains('n') {
            lines.sort_by(|a, b| number(a).total_cmp(&number(b)).then(a.cmp(b)));
        } else if flags.contains('f') {
            lines.sort_by_key(|l| l.to_lowercase());
        } else {
            lines.sort();
        }
        if flags.contains('u') {
            lines.dedup();
        }
        if flags.contains('r') {
            lines.reverse();
        }
        for line in lines {
            o.line(line);
        }
        o
    }
    fn uniq(&self, args: &[String], stdin: Option<&str>) -> Out {
        let (flags, files) = match options(args, "cdu", "uniq") {
            Ok(parsed) => parsed,
            Err(out) => return out,
        };
        let mut o = Out::default();
        let sources = self.inputs("uniq", &files, stdin, &mut o);
        let mut groups: Vec<(&str, usize)> = vec![];
        for line in sources.iter().flat_map(|(_, c)| c.lines()) {
            match groups.last_mut() {
                Some((last, count)) if *last == line => *count += 1,
                _ => groups.push((line, 1)),
            }
        }
        for (line, count) in groups {
            if (flags.contains('d') && count < 2) || (flags.contains('u') && count > 1) {
                continue;
            }
            if flags.contains('c') {
                o.line(format!("{count:>7} {line}"));
            } else {
                o.line(line);
            }
        }
        o
    }
    fn tee(&mut self, args: &[String], stdin: Option<&str>) -> Out {
        let append = args.iter().any(|a| a == "-a");
        let data = stdin.unwrap_or("").to_owned();
        let mut o = ok(data.clone());
        for shown in args.iter().filter(|a| !a.starts_with('-')) {
            match self.redirect_problem(shown) {
                Some(problem) => o.error(problem.trim_end().replacen("bash", "tee", 1)),
                None => self.redirect_write(shown, &data, append),
            }
        }
        o
    }
    fn xargs(&mut self, args: &[String], stdin: Option<&str>, depth: u8) -> Out {
        let mut replace: Option<String> = None;
        let mut i = 0;
        while i < args.len() && args[i].starts_with('-') {
            match args[i].as_str() {
                "-I" => {
                    i += 1;
                    replace = args.get(i).cloned();
                }
                "-n" | "-d" | "-P" => i += 1,
                flag if flag.starts_with("-I") => replace = Some(flag[2..].to_owned()),
                _ => {}
            }
            i += 1;
        }
        let mut command: Vec<String> = args.get(i..).unwrap_or(&[]).to_vec();
        if command.is_empty() {
            command.push("echo".into());
        }
        let input = stdin.unwrap_or("");
        let mut o = Out::default();
        match replace {
            Some(token) => {
                for line in input.lines().filter(|l| !l.trim().is_empty()) {
                    let argv: Vec<String> =
                        command.iter().map(|a| a.replace(&token, line)).collect();
                    o.absorb(self.exec(&argv, None, false, depth));
                }
            }
            None => {
                let items: Vec<String> = input.split_whitespace().map(str::to_owned).collect();
                if !items.is_empty() || command[0] == "echo" {
                    command.extend(items);
                    o.absorb(self.exec(&command, None, false, depth));
                }
            }
        }
        o
    }
    fn test(&self, name: &str, args: &[String]) -> Out {
        let mut args: Vec<&str> = args.iter().map(String::as_str).collect();
        if name == "[" && args.pop() != Some("]") {
            return Out {
                err: "bash: [: missing `]'\n".into(),
                code: 2,
                ..Out::default()
            };
        }
        let negated = args.first() == Some(&"!");
        if negated {
            args.remove(0);
        }
        let number = |s: &str| s.trim().parse::<i64>().unwrap_or(0);
        let truth = match args.as_slice() {
            [] => false,
            [value] => !value.is_empty(),
            [flag, value] => {
                let path = self.abs(value);
                match *flag {
                    "-e" => self.fs.exists(&path),
                    "-f" => self.fs.is_file(&path),
                    "-d" => self.fs.is_dir(&path),
                    "-s" => self.fs.get(&path).is_some_and(|e| e.size() > 0),
                    "-r" => self.fs.exists(&path),
                    "-w" => self.fs.exists(&path) && fs::writable(&path),
                    "-x" => self.fs.get(&path).is_some_and(|e| e.mode & 0o111 != 0),
                    "-n" => !value.is_empty(),
                    "-z" => value.is_empty(),
                    _ => false,
                }
            }
            [left, op, right] => match *op {
                "=" | "==" => left == right,
                "!=" => left != right,
                "-eq" => number(left) == number(right),
                "-ne" => number(left) != number(right),
                "-gt" => number(left) > number(right),
                "-ge" => number(left) >= number(right),
                "-lt" => number(left) < number(right),
                "-le" => number(left) <= number(right),
                _ => false,
            },
            _ => {
                return Out {
                    err: format!("bash: {name}: too many arguments\n"),
                    code: 2,
                    ..Out::default()
                }
            }
        };
        Out {
            code: i32::from(truth == negated),
            ..Out::default()
        }
    }
    fn pactl(&mut self, args: &[String]) -> Out {
        let volume: i64 = self
            .settings
            .get("pactl volume")
            .and_then(|v| v.trim_end_matches('%').parse().ok())
            .unwrap_or(0);
        let muted = self.settings.get("pactl mute").is_some_and(|m| m == "yes");
        let words: Vec<&str> = args.iter().map(String::as_str).collect();
        match words.as_slice() {
            ["get-sink-volume", _] => {
                let raw = volume * 65536 / 100;
                ok(format!(
                    "Volume: front-left: {raw} / {volume:>3}% ,   front-right: {raw} / {volume:>3}%\n        balance 0.00\n"
                ))
            }
            ["get-sink-mute", _] => ok(format!("Mute: {}\n", if muted { "yes" } else { "no" })),
            ["set-sink-volume", _, amount] => {
                let relative = amount.starts_with(['+', '-']);
                let Ok(n) = amount.trim_end_matches('%').trim_start_matches('+').parse::<i64>() else {
                    return fail("Invalid volume specification");
                };
                let ceiling = if self
                    .settings
                    .get("org.gnome.desktop.sound allow-volume-above-100-percent")
                    .is_some_and(|v| v == "true")
                {
                    150
                } else {
                    100
                };
                let next = if relative { volume + n } else { n }.clamp(0, ceiling);
                self.settings.insert("pactl volume".into(), format!("{next}%"));
                Out::default()
            }
            ["set-sink-mute", _, state] => {
                let next = match *state {
                    "1" | "true" | "yes" => true,
                    "0" | "false" | "no" => false,
                    "toggle" => !muted,
                    _ => return fail("Invalid mute specification"),
                };
                self.settings
                    .insert("pactl mute".into(), if next { "yes" } else { "no" }.into());
                Out::default()
            }
            ["info"] | ["list", ..] => ok("Server Name: PulseAudio (on PipeWire 0.3.48)\nDefault Sink: alsa_output.pci-0000_00_1f.3.analog-stereo\n"),
            _ => fail("pactl: supported here: get-sink-volume, set-sink-volume, get-sink-mute, set-sink-mute (use @DEFAULT_SINK@)"),
        }
    }
    fn apt(&self, name: &str, args: &[String]) -> Out {
        let verb = args
            .iter()
            .find(|a| !a.starts_with('-'))
            .map_or("", String::as_str);
        let package = args
            .iter()
            .filter(|a| !a.starts_with('-'))
            .nth(1)
            .map_or("", String::as_str);
        let installed = !package.is_empty() && self.fs.is_file(&format!("/usr/bin/{package}"));
        match verb {
            "install" | "remove" | "purge" | "update" | "upgrade" | "autoremove" | "full-upgrade" | "dist-upgrade" => Out {
                err: "E: Could not open lock file /var/lib/dpkg/lock-frontend - open (13: Permission denied)\nE: Unable to acquire the dpkg frontend lock (/var/lib/dpkg/lock-frontend), are you root?\n".into(),
                code: 100,
                ..Out::default()
            },
            "show" | "policy" | "showpkg" if installed => ok(format!(
                "Package: {package}\nStatus: installed\nAPT-Sources: (offline; package lists are not available)\n"
            )),
            "show" | "policy" | "showpkg" => Out {
                err: format!("N: Unable to locate package {package}\n"),
                code: if name == "apt" { 100 } else { 0 },
                ..Out::default()
            },
            "search" | "list" => ok(if installed {
                format!("{package}/now [installed,local]\n")
            } else {
                String::new()
            }),
            _ => fail(format!("E: Invalid operation {verb}")),
        }
    }
    fn alternatives(&self, args: &[String]) -> Out {
        let words: Vec<&str> = args.iter().map(String::as_str).collect();
        match words.as_slice() {
            ["--install", _link, _name, path, ..] if !self.fs.is_file(&self.abs(path)) => {
                Out {
                    err: format!("update-alternatives: error: alternative path {path} doesn't exist\n"),
                    code: 2,
                    ..Out::default()
                }
            }
            ["--install", _, name, ..] | ["--set", name, ..] | ["--remove", name, ..] => Out {
                err: format!(
                    "update-alternatives: error: unable to create file '/var/lib/dpkg/alternatives/{name}.dpkg-tmp': Permission denied\n"
                ),
                code: 2,
                ..Out::default()
            },
            ["--list" | "--display" | "--config" | "--query", name] => Out {
                err: format!("update-alternatives: error: no alternatives for {name}\n"),
                code: 2,
                ..Out::default()
            },
            _ => Out {
                err: "update-alternatives: error: need --display, --query, --list, --get-selections, --config, --set, --set-selections, --install, --remove, --all, --remove-all or --auto\n".into(),
                code: 2,
                ..Out::default()
            },
        }
    }
}
fn echo(args: &[String]) -> Out {
    let mut newline = true;
    let mut escapes = false;
    let mut words = args;
    while let Some(flag) = words.first() {
        match flag.as_str() {
            "-n" => newline = false,
            "-e" => escapes = true,
            "-ne" | "-en" => {
                newline = false;
                escapes = true;
            }
            _ => break,
        }
        words = &words[1..];
    }
    let mut text = words.join(" ");
    if escapes {
        text = text
            .replace("\\n", "\n")
            .replace("\\t", "\t")
            .replace("\\\\", "\\");
    }
    if newline {
        text.push('\n');
    }
    ok(text)
}
