//! Static task import and bounded process execution. This does not execute user code.
mod import;
mod process;
use geb_challenge::Definition;
pub use import::*;
pub use process::*;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use std::{collections::BTreeMap, path::Path};

pub const MAX_PAYLOAD: usize = 2 * 1024 * 1024;
pub const EVALUATOR_VERSION: &str = "geb-static-v1";
#[derive(Debug, thiserror::Error)]
#[error("{0}")]
pub struct RunnerError(pub String);
pub type Result<T> = std::result::Result<T, RunnerError>;
pub fn digest(bytes: impl AsRef<[u8]>) -> String {
    format!("{:x}", Sha256::digest(bytes))
}
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Provenance {
    pub source_url: String,
    pub upstream_version: String,
    pub license: String,
    pub license_url: String,
    pub split: String,
    pub origin: String,
}
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Task {
    pub id: String,
    pub pack: String,
    pub title: String,
    pub upstream_task_id: String,
    pub provenance: Provenance,
    pub source_sha256: String,
    pub kind: String,
    pub prompt: String,
    /// Only this explicitly public field is sent to the player.
    pub public_data: Value,
    pub expected: Value,
}
fn failure(message: &str) -> RunnerError {
    RunnerError(message.into())
}
pub fn valid_grid(v: &Value) -> bool {
    let Some(rows) = v.as_array() else {
        return false;
    };
    if rows.is_empty() || rows.len() > 30 {
        return false;
    }
    let width = rows[0].as_array().map(Vec::len).unwrap_or(0);
    (1..=30).contains(&width)
        && rows.iter().all(|r| {
            r.as_array().is_some_and(|r| {
                r.len() == width && r.iter().all(|v| v.as_u64().is_some_and(|n| n < 10))
            })
        })
}
impl Task {
    pub fn validate(&self) -> Result<()> {
        if self.id.is_empty()
            || self.id.len() > 128
            || !self
                .id
                .bytes()
                .all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_')
        {
            return Err(failure("任务 ID 仅允许 1–128 个字母、数字、短横线或下划线"));
        }
        if ![
            "gsm8k",
            "math",
            "arc12",
            "arc3",
            "bfcl",
            "gaia",
            "swebench",
            "osworld",
            "webarena",
            "livecodebench",
        ]
        .contains(&self.pack.as_str())
        {
            return Err(failure("未知 Benchmark Pack"));
        }
        if self.title.is_empty()
            || self.title.len() > 300
            || self.prompt.is_empty()
            || self.prompt.len() > 64000
            || self.upstream_task_id.is_empty()
        {
            return Err(failure("任务名称、题目或来源 ID 无效"));
        }
        let p = &self.provenance;
        if !p.source_url.starts_with("https://")
            || !p.license_url.starts_with("https://")
            || p.upstream_version.is_empty()
            || p.upstream_version.len() > 200
            || p.license.is_empty()
            || !["training", "evaluation", "test", "validation"].contains(&p.split.as_str())
            || !["upstream", "authorized", "synthetic_fixture"].contains(&p.origin.as_str())
        {
            return Err(failure(
                "缺少有效的来源、固定版本、许可、任务切分或授权元数据",
            ));
        }
        if self.source_sha256.len() != 64
            || !self.source_sha256.bytes().all(|b| b.is_ascii_hexdigit())
        {
            return Err(failure("source_sha256 必须是 64 位 SHA-256"));
        }
        // Explicit allowlists prevent accidentally shipping expected answers or source solutions.
        let allowed: &[&str] = match self.kind.as_str() {
            "gsm8k" if self.pack == "gsm8k" => {
                if extract_gsm8k(self.expected.as_str().unwrap_or("")).is_none() {
                    return Err(failure("GSM8K 标准答案缺少 #### 数值"));
                }
                &[]
            }
            "number" if self.pack == "math" => {
                if normalize_number(&self.expected).is_none() {
                    return Err(failure("数值答案格式不受支持"));
                }
                &[]
            }
            "math" if self.pack == "math" => {
                if !self.expected.as_str().is_some_and(|s| !s.trim().is_empty()) {
                    return Err(failure("MATH 需要非空的最终答案字符串"));
                }
                &[]
            }
            "catalog" => {
                if !self.expected.is_null() {
                    return Err(failure("仅供浏览的源任务不得包含可评测答案"));
                }
                for key in ["context", "requirements"] {
                    if self.public_data.get(key).is_some_and(|v| !v.is_string()) {
                        return Err(failure("源任务 context / requirements 必须为字符串"));
                    }
                }
                &["context", "requirements"]
            }
            "arc" if self.pack == "arc12" => {
                let train = self.public_data["examples"]
                    .as_array()
                    .ok_or_else(|| failure("ARC 缺少示例"))?;
                let tests = self.public_data["inputs"]
                    .as_array()
                    .ok_or_else(|| failure("ARC 缺少测试输入"))?;
                let expected = self
                    .expected
                    .as_array()
                    .ok_or_else(|| failure("ARC 缺少验证网格"))?;
                if train.is_empty()
                    || train.len() > 20
                    || tests.is_empty()
                    || tests.len() > 10
                    || tests.len() != expected.len()
                    || !tests.iter().all(valid_grid)
                    || !expected.iter().all(valid_grid)
                    || !train.iter().all(|v| {
                        v.as_object().is_some_and(|m| m.len() == 2)
                            && valid_grid(&v["input"])
                            && valid_grid(&v["output"])
                    })
                {
                    return Err(failure(
                        "ARC 网格必须为 1–30 行列、0–9 整数，且答案与测试输入数量一致",
                    ));
                }
                &["examples", "inputs"]
            }
            "tool" if self.pack == "bfcl" => {
                if !self.expected.is_object() || !self.public_data["schema"].is_object() {
                    return Err(failure("工具任务需要 Schema 和对象答案"));
                }
                &["schema"]
            }
            "text" if self.pack == "gaia" => {
                if !self.expected.is_string() {
                    return Err(failure("文本任务需要字符串答案"));
                }
                if let Some(documents) = self.public_data.get("documents") {
                    let valid = documents.as_array().is_some_and(|docs| {
                        docs.len() <= 20
                            && docs.iter().all(|doc| {
                                doc.as_object().is_some_and(|m| m.len() == 2)
                                    && doc["title"]
                                        .as_str()
                                        .is_some_and(|t| !t.is_empty() && t.len() < 500)
                                    && doc["text"].as_str().is_some_and(|t| t.len() < 64000)
                            })
                    });
                    if !valid {
                        return Err(failure("documents 必须是 title / text 字符串对象数组"));
                    }
                }
                &["documents"]
            }
            _ => return Err(failure("Pack 与验证类型不匹配")),
        };
        let object = self
            .public_data
            .as_object()
            .ok_or_else(|| failure("public_data 必须是对象"))?;
        if object.keys().any(|key| !allowed.contains(&key.as_str())) {
            return Err(failure("public_data 包含未声明字段"));
        }
        if serde_json::to_vec(self)
            .map_err(|_| failure("任务编码失败"))?
            .len()
            > MAX_PAYLOAD / 2
        {
            return Err(failure("任务超过 1 MiB 上限"));
        }
        Ok(())
    }
    pub fn sha256(&self) -> String {
        digest(serde_json::to_vec(self).expect("serializable task"))
    }
    pub fn is_playable(&self) -> bool {
        self.kind != "catalog"
    }
    pub fn availability_reason(&self) -> Option<&str> {
        (!self.is_playable()).then(|| {
            self.public_data["requirements"]
                .as_str()
                .filter(|s| !s.trim().is_empty())
                .unwrap_or("已收录公开题目；原生执行环境或官方验证器尚未接入。")
        })
    }
    pub fn public_definition(&self) -> Definition {
        let mut data = self.public_data.clone();
        data["provenance"] = json!(self.provenance);
        data["task_sha256"] = json!(self.sha256());
        data["evaluator"] = if self.is_playable() {
            json!(EVALUATOR_VERSION)
        } else {
            Value::Null
        };
        let kind = match self.kind.as_str() {
            "arc" => "arc",
            "tool" => {
                data["template"] = json!({"name":"","arguments":{}});
                "tool"
            }
            "text" => "text",
            "math" => {
                data["evaluator_note"] = json!("本地练习仅比较最终答案的字面形式（可填写 \\boxed{...}）；不判断数学等价，不产生官方 MATH 成绩。");
                "text"
            }
            "catalog" => "catalog",
            _ => "number",
        };
        Definition {
            id: self.id.clone(),
            title: self.title.clone(),
            pack: self.pack.clone(),
            kind: kind.into(),
            prompt: self.prompt.clone(),
            data,
            answer: Value::Null,
            hints: vec![],
            external: true,
        }
    }
    pub fn summary(&self) -> Value {
        json!({"id":self.id,"pack":self.pack,"title":self.title,"kind":self.kind,"upstream_task_id":self.upstream_task_id,"provenance":self.provenance,"task_sha256":self.sha256(),"evaluation_label":if self.is_playable() { "UNVERIFIED" } else { "NOT_CONFIGURED" },"playable":self.is_playable(),"availability":if self.is_playable() { "LOCAL_PRACTICE" } else { "CATALOG_ONLY" },"availability_reason":self.availability_reason()})
    }
}
#[derive(Debug, Clone, Default)]
pub struct Catalog {
    pub tasks: BTreeMap<String, Task>,
    pub errors: Vec<String>,
}
impl Catalog {
    pub fn load(dir: &Path) -> Self {
        let mut c = Self::default();
        if !dir.exists() {
            return c;
        }
        let files = match std::fs::read_dir(dir) {
            Ok(v) => v,
            Err(_) => {
                c.errors.push("无法读取任务目录".into());
                return c;
            }
        };
        let mut paths: Vec<_> = files
            .filter_map(|f| f.ok().map(|f| f.path()))
            .filter(|p| p.extension().is_some_and(|e| e == "json"))
            .collect();
        paths.sort();
        for path in paths {
            let parsed = (|| {
                if std::fs::symlink_metadata(&path)
                    .map_err(|_| failure("无法读取任务元数据"))?
                    .file_type()
                    .is_symlink()
                {
                    return Err(failure("任务文件不能为符号链接"));
                }
                let bytes = read_bounded(&path, MAX_PAYLOAD)?;
                let t: Task = serde_json::from_slice(&bytes)
                    .map_err(|_| failure("任务 JSON 不符合 Schema"))?;
                t.validate()?;
                Ok(t)
            })();
            match parsed {
                Ok(t) => {
                    if c.tasks.contains_key(&t.id) {
                        c.errors.push(format!("重复任务 ID：{}", t.id));
                    } else {
                        c.tasks.insert(t.id.clone(), t);
                    }
                }
                Err(e) => c.errors.push(format!(
                    "{}: {}",
                    path.file_name().unwrap_or_default().to_string_lossy(),
                    e
                )),
            }
        }
        c
    }
}
#[derive(Debug, Serialize, Deserialize)]
pub struct WorkerRequest {
    pub protocol_version: String,
    pub task: Task,
    pub answer: Value,
}
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Evaluation {
    pub protocol_version: String,
    pub task_id: String,
    pub task_sha256: String,
    pub submission_sha256: String,
    pub evaluator_version: String,
    pub evaluation_label: String,
    pub success: bool,
    pub passed: usize,
    pub total: usize,
}
/// Match the upstream GSM8K marker extraction; the UI may also submit a bare answer.
pub fn extract_gsm8k(text: &str) -> Option<String> {
    let suffix = text.split_once("#### ")?.1;
    let value: String = suffix
        .chars()
        .enumerate()
        .take_while(|(i, c)| c.is_ascii_digit() || *c == '.' || *c == ',' || (*i == 0 && *c == '-'))
        .map(|(_, c)| c)
        .collect();
    if value.is_empty() || value == "-" {
        None
    } else {
        Some(value.replace(',', ""))
    }
}
fn normalize_number(value: &Value) -> Option<String> {
    let text = value
        .as_str()
        .map(String::from)
        .or_else(|| value.is_number().then(|| value.to_string()))?;
    let text = text.trim().replace(',', "");
    if text.len() > 256 {
        return None;
    }
    let (negative, body) = if let Some(b) = text.strip_prefix('-') {
        (true, b)
    } else {
        (false, text.strip_prefix('+').unwrap_or(&text))
    };
    if body.is_empty()
        || body.chars().filter(|c| *c == '.').count() > 1
        || !body.chars().all(|c| c.is_ascii_digit() || c == '.')
        || !body.chars().any(|c| c.is_ascii_digit())
    {
        return None;
    }
    let (whole, fraction) = body.split_once('.').unwrap_or((body, ""));
    let whole = whole.trim_start_matches('0');
    let fraction = fraction.trim_end_matches('0');
    let whole = if whole.is_empty() { "0" } else { whole };
    Some(format!(
        "{}{}{}",
        if negative && (whole != "0" || !fraction.is_empty()) {
            "-"
        } else {
            ""
        },
        whole,
        if fraction.is_empty() {
            String::new()
        } else {
            format!(".{fraction}")
        }
    ))
}
/// Read the final boxed answer without flattening nested LaTeX braces.
/// Escaped braces are literal characters, not grouping delimiters.
pub fn extract_math_answer(text: &str) -> Option<&str> {
    let (start, marker) = ["\\boxed{", "\\fbox{"]
        .into_iter()
        .filter_map(|marker| text.rfind(marker).map(|start| (start, marker)))
        .max_by_key(|(start, _)| *start)?;
    let start = start + marker.len();
    let mut depth = 1;
    let mut escaped = false;
    for (offset, c) in text[start..].char_indices() {
        if escaped {
            escaped = false;
            continue;
        }
        match c {
            '\\' => escaped = true,
            '{' => depth += 1,
            '}' => {
                depth -= 1;
                if depth == 0 {
                    return Some(text[start..start + offset].trim()).filter(|s| !s.is_empty());
                }
            }
            _ => {}
        }
    }
    None
}
fn math_literal(value: &Value) -> Option<&str> {
    let text = value.as_str()?.trim();
    let answer = if text.contains("\\boxed{") || text.contains("\\fbox{") {
        extract_math_answer(text)?
    } else {
        text
    };
    (!answer.is_empty()).then_some(answer)
}
pub fn evaluate(req: WorkerRequest) -> Result<Evaluation> {
    if req.protocol_version != "1" {
        return Err(failure("Worker 协议版本不匹配"));
    }
    req.task.validate()?;
    let task = &req.task;
    if !task.is_playable() {
        return Err(failure("源任务已收录，但原生执行环境或官方验证器尚未接入"));
    }
    let answer = &req.answer;
    let (passed, total) = match task.kind.as_str() {
        "gsm8k" => {
            let text = answer
                .as_str()
                .map(String::from)
                .or_else(|| answer.is_number().then(|| answer.to_string()))
                .unwrap_or_default();
            let candidate = if text.contains("#### ") {
                extract_gsm8k(&text)
            } else {
                let clean = text.trim().replace(',', "");
                if !clean.is_empty()
                    && clean
                        .chars()
                        .enumerate()
                        .all(|(i, c)| c.is_ascii_digit() || c == '.' || (i == 0 && c == '-'))
                {
                    Some(clean)
                } else {
                    None
                }
            };
            (
                (candidate.is_some() && candidate == extract_gsm8k(task.expected.as_str().unwrap()))
                    as usize,
                1,
            )
        }
        "arc" => {
            let expected = task.expected.as_array().unwrap();
            let outputs = answer.as_array();
            let passed = outputs
                .filter(|o| o.len() == expected.len())
                .map(|o| {
                    o.iter()
                        .zip(expected)
                        .filter(|(a, b)| valid_grid(a) && *a == *b)
                        .count()
                })
                .unwrap_or(0);
            (passed, expected.len())
        }
        "number" => {
            let candidate = normalize_number(answer);
            (
                (candidate.is_some() && candidate == normalize_number(&task.expected)) as usize,
                1,
            )
        }
        "math" => {
            let candidate = math_literal(answer);
            (
                (candidate.is_some() && candidate == math_literal(&task.expected)) as usize,
                1,
            )
        }
        "tool" => ((answer == &task.expected) as usize, 1),
        "text" => (
            (answer.as_str().map(|s| s.trim().to_lowercase())
                == task.expected.as_str().map(|s| s.trim().to_lowercase())) as usize,
            1,
        ),
        _ => return Err(failure("未知验证器")),
    };
    Ok(Evaluation {
        protocol_version: "1".into(),
        task_id: task.id.clone(),
        task_sha256: task.sha256(),
        submission_sha256: digest(serde_json::to_vec(answer).unwrap()),
        evaluator_version: EVALUATOR_VERSION.into(),
        evaluation_label: "UNVERIFIED".into(),
        success: passed == total,
        passed,
        total,
    })
}
