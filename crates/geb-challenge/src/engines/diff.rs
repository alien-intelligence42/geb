//! Unified diffs for small source files: the `model_patch` of a repository level.
fn lcs(a: &[&str], b: &[&str]) -> Vec<Vec<u32>> {
    let mut table = vec![vec![0u32; b.len() + 1]; a.len() + 1];
    for i in (0..a.len()).rev() {
        for j in (0..b.len()).rev() {
            table[i][j] = if a[i] == b[j] {
                table[i + 1][j + 1] + 1
            } else {
                table[i + 1][j].max(table[i][j + 1])
            };
        }
    }
    table
}
/// `(tag, old_index, new_index, line)` with tag ' ', '-' or '+'.
fn script<'a>(a: &[&'a str], b: &[&'a str]) -> Vec<(char, usize, usize, &'a str)> {
    let table = lcs(a, b);
    let (mut i, mut j, mut out) = (0, 0, vec![]);
    while i < a.len() || j < b.len() {
        if i < a.len() && j < b.len() && a[i] == b[j] {
            out.push((' ', i, j, a[i]));
            i += 1;
            j += 1;
        } else if i < a.len() && (j == b.len() || table[i + 1][j] >= table[i][j + 1]) {
            // Removals before additions, as git prints a changed line.
            out.push(('-', i, j, a[i]));
            i += 1;
        } else {
            out.push(('+', i, j, b[j]));
            j += 1;
        }
    }
    out
}
/// A git-style unified diff with three lines of context; empty when equal.
pub(crate) fn unified(path: &str, old: Option<&str>, new: Option<&str>) -> String {
    let (old_text, new_text) = (old.unwrap_or(""), new.unwrap_or(""));
    if old.is_some() == new.is_some() && old_text == new_text {
        return String::new();
    }
    let a: Vec<&str> = old_text.lines().collect();
    let b: Vec<&str> = new_text.lines().collect();
    let ops = script(&a, &b);
    let mut out = format!("diff --git a/{path} b/{path}\n");
    out += &match (old, new) {
        (None, _) => format!("new file mode 100644\n--- /dev/null\n+++ b/{path}\n"),
        (_, None) => format!("deleted file mode 100644\n--- a/{path}\n+++ /dev/null\n"),
        _ => format!("--- a/{path}\n+++ b/{path}\n"),
    };
    let changed: Vec<usize> = (0..ops.len()).filter(|i| ops[*i].0 != ' ').collect();
    let mut at = 0;
    while at < changed.len() {
        let start = changed[at].saturating_sub(3);
        let mut end = (changed[at] + 4).min(ops.len());
        while at + 1 < changed.len() && changed[at + 1] <= end + 3 {
            at += 1;
            end = (changed[at] + 4).min(ops.len());
        }
        at += 1;
        let hunk = &ops[start..end];
        let (old_count, new_count) = (
            hunk.iter().filter(|o| o.0 != '+').count(),
            hunk.iter().filter(|o| o.0 != '-').count(),
        );
        let (old_start, new_start) = (
            if old_count == 0 {
                hunk[0].1
            } else {
                hunk[0].1 + 1
            },
            if new_count == 0 {
                hunk[0].2
            } else {
                hunk[0].2 + 1
            },
        );
        out += &format!("@@ -{old_start},{old_count} +{new_start},{new_count} @@\n");
        for (tag, _, _, line) in hunk {
            out += &format!("{tag}{line}\n");
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use super::unified;
    #[test]
    fn unified_diff_has_git_headers_hunks_and_context() {
        let old = "a\nb\nc\nd\ne\nf\ng\nh\ni\nj\n";
        let new = "a\nb\nc\nd\nE\nf\ng\nh\ni\nj\nk\n";
        let patch = unified("pkg/mod.py", Some(old), Some(new));
        assert!(patch.starts_with(
            "diff --git a/pkg/mod.py b/pkg/mod.py\n--- a/pkg/mod.py\n+++ b/pkg/mod.py\n"
        ));
        assert!(patch.contains("@@ -2,9 +2,10 @@\n b\n c\n d\n-e\n+E\n f\n g\n h\n i\n j\n+k\n"));
        assert_eq!(unified("x.py", Some(old), Some(old)), "");
        assert!(unified("new.py", None, Some("x = 1\n"))
            .contains("--- /dev/null\n+++ b/new.py\n@@ -0,0 +1,1 @@\n+x = 1\n"));
    }
}
