//! GAIA: a question that cannot be answered from memory. The actor works a
//! frozen, offline corpus with tools (search, open a page, read an attached
//! file, calculate) and gives one short final answer, scored by a port of the
//! GAIA leaderboard's `question_scorer`.
use super::{push_trace, text, Cx, Engine, Verdict};
use crate::{refuse, scoring, ChallengeError, Definition};
use serde_json::{json, Value};

const PAGE: usize = 1400;
pub(crate) struct Research;

fn tokens(input: &str) -> Vec<String> {
    let mut out = vec![];
    let mut word = String::new();
    for c in input.chars().flat_map(char::to_lowercase) {
        if c.is_ascii_alphanumeric() {
            word.push(c);
            continue;
        }
        if !word.is_empty() {
            out.push(std::mem::take(&mut word));
        }
        // CJK text has no spaces: every ideograph is its own term.
        if c.is_alphanumeric() {
            out.push(c.to_string());
        }
    }
    if !word.is_empty() {
        out.push(word);
    }
    out
}
fn snippet(body: &str, terms: &[String]) -> String {
    let lower = body.to_lowercase();
    let at = terms
        .iter()
        .filter(|t| t.chars().count() > 1 || !t.is_ascii())
        .filter_map(|t| lower.find(t.as_str()))
        .min()
        .unwrap_or(0);
    let start = body
        .char_indices()
        .map(|(i, _)| i)
        .take_while(|i| *i <= at.saturating_sub(40))
        .last()
        .unwrap_or(0);
    let cut: String = body[start..].chars().take(110).collect();
    format!(
        "{}{}…",
        if start > 0 { "…" } else { "" },
        cut.replace('\n', " ")
    )
}
fn page_of(body: &str, page: usize) -> (String, usize) {
    let chars: Vec<char> = body.chars().collect();
    let pages = chars.len().div_ceil(PAGE).max(1);
    let page = page.clamp(1, pages);
    (
        chars[(page - 1) * PAGE..(page * PAGE).min(chars.len())]
            .iter()
            .collect(),
        pages,
    )
}
impl Engine for Research {
    fn init(&self, _def: &Definition, _seed: u64) -> (Value, Value) {
        (json!({"trace":[],"steps":0}), Value::Null)
    }
    fn step(&self, cx: &mut Cx, name: &str, args: &Value) -> Result<String, ChallengeError> {
        let pages = cx.def.private["pages"]
            .as_array()
            .cloned()
            .unwrap_or_default();
        let (input, output, message) = match name {
            "search" => {
                let query = text(args, "query", 200)?.trim().to_owned();
                let terms = tokens(&query);
                if terms.is_empty() {
                    return refuse("检索词不能为空");
                }
                let mut hits: Vec<(usize, &Value)> = pages
                    .iter()
                    .filter_map(|p| {
                        let title = tokens(p["title"].as_str().unwrap_or(""));
                        let body = tokens(p["text"].as_str().unwrap_or(""));
                        let score: usize = terms
                            .iter()
                            .map(|t| {
                                4 * title.iter().filter(|w| *w == t).count()
                                    + body.iter().filter(|w| *w == t).count().min(6)
                            })
                            .sum();
                        (score > 0).then_some((score, p))
                    })
                    .collect();
                hits.sort_by(|a, b| b.0.cmp(&a.0));
                let results: Vec<Value> = hits
                    .iter()
                    .take(5)
                    .map(|(_, p)| {
                        json!({"title":p["title"],"url":p["url"],
                        "snippet":snippet(p["text"].as_str().unwrap_or(""), &terms)})
                    })
                    .collect();
                let message = format!("检索到 {} 条结果", results.len());
                (query, json!({"results":results}), message)
            }
            "open" => {
                let url = text(args, "url", 300)?.trim().to_owned();
                let page = pages
                    .iter()
                    .find(|p| p["url"] == url.as_str())
                    .ok_or_else(|| {
                        ChallengeError("这个地址不在存档里；先用 search 找到页面".into())
                    })?;
                let number = args["page"].as_u64().unwrap_or(1) as usize;
                let (body, total) = page_of(page["text"].as_str().unwrap_or(""), number);
                let message = format!("已打开《{}》", page["title"].as_str().unwrap_or(""));
                (
                    url,
                    json!({"title":page["title"],"text":body,"page":number.clamp(1,total),"pages":total}),
                    message,
                )
            }
            "read_file" => {
                let file = text(args, "name", 120)?.trim().to_owned();
                let body = cx.def.private["files"][file.as_str()]
                    .as_str()
                    .ok_or_else(|| ChallengeError("附件不存在；附件名见任务说明".into()))?;
                let number = args["page"].as_u64().unwrap_or(1) as usize;
                let (body, total) = page_of(body, number);
                let message = format!("已读取附件 {file}");
                (
                    file,
                    json!({"text":body,"page":number.clamp(1,total),"pages":total}),
                    message,
                )
            }
            "calc" => {
                let expression = text(args, "expr", 200)?.trim().to_owned();
                let value =
                    scoring::format_number(scoring::calc(&expression).map_err(ChallengeError)?);
                let message = format!("{expression} = {value}");
                (expression, json!({"value":value}), message)
            }
            _ => return refuse("可用工具：search、open、read_file、calc"),
        };
        cx.state["steps"] = json!(cx.state["steps"].as_u64().unwrap_or(0) + 1);
        push_trace(
            cx.state,
            "trace",
            json!({"tool":name,"input":input,"output":output}),
            8,
        );
        Ok(message)
    }
    fn evaluate(&self, cx: &mut Cx, answer: &Value) -> Result<Verdict, ChallengeError> {
        let candidate = match answer {
            Value::String(s) => s.clone(),
            Value::Number(n) => n.to_string(),
            _ => return refuse("最终答案必须是一段简短文本或一个数字"),
        };
        if candidate.len() > 500 {
            return refuse("最终答案过长；GAIA 只接受简短的最终答案");
        }
        // Localisation only: full-width separators count as their ASCII forms.
        let candidate = candidate.replace(['，', '、'], ",").replace('；', ";");
        let success = scoring::gaia_score(&candidate, cx.def.answer.as_str().unwrap_or(""));
        let steps = cx.state["steps"].as_u64().unwrap_or(0);
        Ok(Verdict::new(
            success,
            if success {
                "答案与档案记录一致。"
            } else {
                "答案不符。判定按最终答案精确比较：数字按数值，列表逐项，文字忽略大小写、空白与标点；不要附带解释或单位。"
            },
        )
        .summary(format!("最终答案精确匹配 · {steps} 次工具调用")))
    }
}
