//! A small backtracking regular-expression matcher for `grep` and `sed`:
//! literals, `.`, classes, anchors, groups, alternation, `* + ?`.
use std::cell::Cell;

enum Re {
    Char(char),
    Any,
    Class(Vec<(char, char)>, bool),
    Start,
    End,
    Group(Vec<Vec<Re>>),
    Repeat(Box<Re>, u32, Option<u32>),
}
pub(super) struct Regex {
    alts: Vec<Vec<Re>>,
    ignore_case: bool,
    fuel: Cell<u32>,
    depth: Cell<u32>,
}
struct Parser<'a> {
    cs: &'a [char],
    at: usize,
    ere: bool,
}
impl Parser<'_> {
    fn peek(&self, offset: usize) -> Option<char> {
        self.cs.get(self.at + offset).copied()
    }
    /// An operator that is bare in extended syntax and backslashed in basic syntax.
    fn operator(&self, op: char) -> bool {
        if self.ere {
            self.peek(0) == Some(op)
        } else {
            self.peek(0) == Some('\\') && self.peek(1) == Some(op)
        }
    }
    fn eat(&mut self, op: char) -> bool {
        let found = self.operator(op);
        if found {
            self.at += if self.ere { 1 } else { 2 };
        }
        found
    }
    fn alternation(&mut self) -> Vec<Vec<Re>> {
        let mut alts = vec![self.sequence()];
        while self.eat('|') {
            alts.push(self.sequence());
        }
        alts
    }
    fn sequence(&mut self) -> Vec<Re> {
        let mut seq = vec![];
        while self.at < self.cs.len() && !self.operator('|') && !self.operator(')') {
            let first = seq.is_empty();
            let atom = self.atom(first);
            let atom = self.quantified(atom);
            seq.push(atom);
        }
        seq
    }
    fn quantified(&mut self, mut atom: Re) -> Re {
        loop {
            if matches!(atom, Re::Start | Re::End) {
                return atom;
            }
            if self.peek(0) == Some('*') {
                self.at += 1;
                atom = Re::Repeat(Box::new(atom), 0, None);
            } else if self.eat('+') {
                atom = Re::Repeat(Box::new(atom), 1, None);
            } else if self.eat('?') {
                atom = Re::Repeat(Box::new(atom), 0, Some(1));
            } else {
                return atom;
            }
        }
    }
    fn atom(&mut self, first: bool) -> Re {
        if self.eat('(') {
            let alts = self.alternation();
            self.eat(')');
            return Re::Group(alts);
        }
        let c = self.cs[self.at];
        self.at += 1;
        match c {
            '.' => Re::Any,
            '^' if first => Re::Start,
            '$' if self.at == self.cs.len() || self.operator('|') || self.operator(')') => Re::End,
            '[' => self.class(),
            '\\' => {
                let Some(next) = self.peek(0) else {
                    return Re::Char('\\');
                };
                self.at += 1;
                match next {
                    'd' => Re::Class(vec![('0', '9')], false),
                    'w' => Re::Class(vec![('a', 'z'), ('A', 'Z'), ('0', '9'), ('_', '_')], false),
                    's' => Re::Class(vec![(' ', ' '), ('\t', '\t')], false),
                    't' => Re::Char('\t'),
                    other => Re::Char(other),
                }
            }
            other => Re::Char(other),
        }
    }
    fn class(&mut self) -> Re {
        let negated = self.peek(0) == Some('^');
        if negated {
            self.at += 1;
        }
        let mut ranges = vec![];
        let mut first = true;
        while let Some(c) = self.peek(0) {
            self.at += 1;
            if c == ']' && !first {
                break;
            }
            first = false;
            if c == '[' && self.peek(0) == Some(':') {
                let rest: String = self.cs[self.at..].iter().collect();
                if let Some(end) = rest.find(":]") {
                    match &rest[1..end] {
                        "digit" => ranges.push(('0', '9')),
                        "alpha" => ranges.extend([('a', 'z'), ('A', 'Z')]),
                        "alnum" => ranges.extend([('a', 'z'), ('A', 'Z'), ('0', '9')]),
                        "upper" => ranges.push(('A', 'Z')),
                        "lower" => ranges.push(('a', 'z')),
                        "space" => ranges.extend([(' ', ' '), ('\t', '\t')]),
                        _ => {}
                    }
                    self.at += rest[..end + 2].chars().count();
                    continue;
                }
            }
            if self.peek(0) == Some('-') && self.peek(1).is_some_and(|n| n != ']') {
                ranges.push((c, self.cs[self.at + 1]));
                self.at += 2;
            } else {
                ranges.push((c, c));
            }
        }
        Re::Class(ranges, negated)
    }
}
impl Regex {
    pub fn new(pattern: &str, extended: bool, ignore_case: bool) -> Self {
        let cs: Vec<char> = pattern.chars().collect();
        let mut parser = Parser {
            cs: &cs,
            at: 0,
            ere: extended,
        };
        let mut alts = parser.alternation();
        // A stray closing parenthesis is taken literally rather than rejected.
        while parser.at < cs.len() {
            parser.at += if extended { 1 } else { 2 };
            let mut tail = vec![Re::Char(')')];
            let mut more = parser.alternation();
            tail.append(&mut more.remove(0));
            alts.last_mut().unwrap().append(&mut tail);
            alts.append(&mut more);
        }
        Self {
            alts,
            ignore_case,
            fuel: Cell::new(0),
            depth: Cell::new(0),
        }
    }
    fn same(&self, a: char, b: char) -> bool {
        a == b || (self.ignore_case && a.to_lowercase().eq(b.to_lowercase()))
    }
    fn one(&self, re: &Re, t: &[char], i: usize, k: &mut dyn FnMut(usize) -> bool) -> bool {
        // Bounded work and bounded recursion: a pattern never hangs or
        // overflows the stack; past the limits it simply does not match.
        if self.fuel.get() == 0 || self.depth.get() >= 1000 {
            return false;
        }
        self.fuel.set(self.fuel.get() - 1);
        self.depth.set(self.depth.get() + 1);
        let matched = self.step(re, t, i, k);
        self.depth.set(self.depth.get() - 1);
        matched
    }
    fn step(&self, re: &Re, t: &[char], i: usize, k: &mut dyn FnMut(usize) -> bool) -> bool {
        match re {
            Re::Char(c) => i < t.len() && self.same(t[i], *c) && k(i + 1),
            Re::Any => i < t.len() && k(i + 1),
            Re::Class(ranges, negated) => {
                i < t.len()
                    && (ranges.iter().any(|(lo, hi)| {
                        (*lo..=*hi).contains(&t[i])
                            || (self.ignore_case
                                && t[i]
                                    .to_lowercase()
                                    .chain(t[i].to_uppercase())
                                    .any(|c| (*lo..=*hi).contains(&c)))
                    }) != *negated)
                    && k(i + 1)
            }
            Re::Start => i == 0 && k(i),
            Re::End => i == t.len() && k(i),
            Re::Group(alts) => alts.iter().any(|seq| self.seq(seq, t, i, k)),
            Re::Repeat(inner, min, max) => self.repeat(inner, *min, *max, t, i, 0, k),
        }
    }
    #[allow(clippy::too_many_arguments)]
    fn repeat(
        &self,
        inner: &Re,
        min: u32,
        max: Option<u32>,
        t: &[char],
        i: usize,
        count: u32,
        k: &mut dyn FnMut(usize) -> bool,
    ) -> bool {
        if max.is_none_or(|m| count < m)
            && self.one(inner, t, i, &mut |j| {
                j > i && self.repeat(inner, min, max, t, j, count + 1, k)
            })
        {
            return true;
        }
        count >= min && k(i)
    }
    fn seq(&self, seq: &[Re], t: &[char], i: usize, k: &mut dyn FnMut(usize) -> bool) -> bool {
        match seq.split_first() {
            None => k(i),
            Some((first, rest)) => self.one(first, t, i, &mut |j| self.seq(rest, t, j, k)),
        }
    }
    /// The first match at or after `from`, as a `(start, end)` character range.
    pub fn find(&self, t: &[char], from: usize) -> Option<(usize, usize)> {
        self.fuel.set(200_000);
        self.depth.set(0);
        for start in from..=t.len() {
            let mut end = None;
            let hit = self.alts.iter().any(|seq| {
                self.seq(seq, t, start, &mut |j| {
                    end = Some(j);
                    true
                })
            });
            if hit {
                return end.map(|e| (start, e));
            }
        }
        None
    }
    pub fn is_match(&self, line: &str) -> bool {
        let t: Vec<char> = line.chars().collect();
        self.find(&t, 0).is_some()
    }
}
