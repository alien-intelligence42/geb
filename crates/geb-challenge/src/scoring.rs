//! Ports of the benchmarks' published scoring rules. Each function names the
//! upstream implementation it follows; none of them is an official scorer.
use serde_json::{Map, Value};

// ---------------------------------------------------------------- arithmetic

/// Calculator for scratch work: + - * / ^ %, parentheses, unary minus, decimals.
pub fn calc(expression: &str) -> Result<f64, String> {
    struct Parser<'a> {
        chars: std::iter::Peekable<std::str::Chars<'a>>,
        depth: u32,
    }
    impl Parser<'_> {
        fn space(&mut self) {
            while self.chars.peek().is_some_and(|c| c.is_whitespace()) {
                self.chars.next();
            }
        }
        fn sum(&mut self) -> Result<f64, String> {
            let mut value = self.product()?;
            loop {
                self.space();
                match self.chars.peek() {
                    Some('+') => {
                        self.chars.next();
                        value += self.product()?;
                    }
                    Some('-') | Some('−') => {
                        self.chars.next();
                        value -= self.product()?;
                    }
                    _ => return Ok(value),
                }
            }
        }
        fn product(&mut self) -> Result<f64, String> {
            let mut value = self.power()?;
            loop {
                self.space();
                match self.chars.peek() {
                    Some('*') | Some('×') => {
                        self.chars.next();
                        value *= self.power()?;
                    }
                    Some('/') | Some('÷') => {
                        self.chars.next();
                        let divisor = self.power()?;
                        if divisor == 0.0 {
                            return Err("除数为零".into());
                        }
                        value /= divisor;
                    }
                    Some('%') => {
                        self.chars.next();
                        value /= 100.0;
                    }
                    _ => return Ok(value),
                }
            }
        }
        fn power(&mut self) -> Result<f64, String> {
            let base = self.unary()?;
            self.space();
            if self.chars.peek() == Some(&'^') {
                self.chars.next();
                return Ok(base.powf(self.power()?));
            }
            Ok(base)
        }
        fn unary(&mut self) -> Result<f64, String> {
            self.space();
            match self.chars.peek() {
                Some('-') | Some('−') => {
                    self.chars.next();
                    Ok(-self.unary()?)
                }
                Some('+') => {
                    self.chars.next();
                    self.unary()
                }
                Some('(') => {
                    self.chars.next();
                    self.depth += 1;
                    if self.depth > 32 {
                        return Err("括号嵌套过深".into());
                    }
                    let value = self.sum()?;
                    self.space();
                    if self.chars.next() != Some(')') {
                        return Err("缺少右括号".into());
                    }
                    self.depth -= 1;
                    Ok(value)
                }
                Some(c) if c.is_ascii_digit() || *c == '.' => {
                    let mut number = String::new();
                    while let Some(c) = self.chars.peek() {
                        if c.is_ascii_digit() || *c == '.' {
                            number.push(*c);
                            self.chars.next();
                        } else if *c == ',' {
                            self.chars.next();
                        } else {
                            break;
                        }
                    }
                    number.parse().map_err(|_| format!("无法读取数字 {number}"))
                }
                Some(c) => Err(format!("无法识别的符号 {c}")),
                None => Err("算式不完整".into()),
            }
        }
    }
    if expression.len() > 200 {
        return Err("算式过长".into());
    }
    let mut parser = Parser {
        chars: expression.chars().peekable(),
        depth: 0,
    };
    let value = parser.sum()?;
    parser.space();
    if let Some(c) = parser.chars.next() {
        return Err(format!("无法识别的符号 {c}"));
    }
    if !value.is_finite() {
        return Err("结果超出范围".into());
    }
    Ok(value)
}
/// Shortest decimal text for a calculator result.
pub fn format_number(value: f64) -> String {
    let rounded = (value * 1e9).round() / 1e9;
    if rounded == rounded.trunc() && rounded.abs() < 1e15 {
        format!("{}", rounded as i64)
    } else {
        let text = format!("{rounded:.9}");
        text.trim_end_matches('0').trim_end_matches('.').to_owned()
    }
}

// --------------------------------------------------------------------- GSM8K

/// `extract_answer` from openai/grade-school-math `dataset.py`: the number after
/// `#### `, with thousands separators removed.
pub fn gsm8k_extract(text: &str) -> Option<String> {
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
/// Upstream compares extracted strings exactly; a bare number is also accepted
/// so a player need not type the `####` marker. `12.0` is not `12`.
pub fn gsm8k_correct(answer: &Value, reference: &str) -> bool {
    let text = answer
        .as_str()
        .map(String::from)
        .or_else(|| answer.is_number().then(|| answer.to_string()))
        .unwrap_or_default();
    let candidate = if text.contains("#### ") {
        gsm8k_extract(&text)
    } else {
        let clean = text.trim().replace(',', "");
        (!clean.is_empty()
            && clean
                .chars()
                .enumerate()
                .all(|(i, c)| c.is_ascii_digit() || c == '.' || (i == 0 && c == '-')))
        .then_some(clean)
    };
    candidate.is_some() && candidate == gsm8k_extract(reference)
}

// ---------------------------------------------------------------------- MATH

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
/// The submitted final answer: the content of the last `\boxed{}` when present.
pub fn math_final(text: &str) -> Option<&str> {
    let text = text.trim();
    let answer = if text.contains("\\boxed{") || text.contains("\\fbox{") {
        extract_math_answer(text)?
    } else {
        text
    };
    (!answer.is_empty()).then_some(answer)
}
fn fix_fracs(input: &str) -> Option<String> {
    let mut parts = input.split("\\frac");
    let mut out = parts.next().unwrap_or("").to_owned();
    for part in parts {
        out.push_str("\\frac");
        let chars: Vec<char> = part.chars().collect();
        if chars.first() == Some(&'{') {
            out.push_str(part);
            continue;
        }
        if chars.len() < 2 {
            return Some(input.to_owned());
        }
        let (a, b) = (chars[0], chars[1]);
        let rest: String = chars[2..].iter().collect();
        if b != '{' {
            out.push_str(&format!("{{{a}}}{{{b}}}{rest}"));
        } else {
            out.push_str(&format!("{{{a}}}{b}{rest}"));
        }
    }
    Some(out)
}
fn fix_a_slash_b(input: &str) -> String {
    let parts: Vec<&str> = input.split('/').collect();
    if parts.len() != 2 {
        return input.to_owned();
    }
    match (parts[0].parse::<i64>(), parts[1].parse::<i64>()) {
        (Ok(a), Ok(b)) if input == format!("{a}/{b}") => format!("\\frac{{{a}}}{{{b}}}"),
        _ => input.to_owned(),
    }
}
fn fix_sqrt(input: &str) -> Option<String> {
    if !input.contains("\\sqrt") {
        return Some(input.to_owned());
    }
    let mut parts = input.split("\\sqrt");
    let mut out = parts.next().unwrap_or("").to_owned();
    for part in parts {
        let mut chars = part.chars();
        // Upstream indexes the first character and raises on an empty tail.
        let first = chars.next()?;
        if first != '{' {
            out.push_str(&format!("\\sqrt{{{first}}}{}", chars.as_str()));
        } else {
            out.push_str("\\sqrt");
            out.push_str(part);
        }
    }
    Some(out)
}
/// `_strip_string` from hendrycks/math `math_equivalence.py`. `None` mirrors an
/// exception upstream, where `is_equiv` falls back to comparing the raw strings.
pub fn math_strip(input: &str) -> Option<String> {
    let mut s = input.replace('\n', "");
    s = s.replace("\\!", "");
    s = s.replace("\\\\", "\\");
    s = s.replace("tfrac", "frac").replace("dfrac", "frac");
    s = s.replace("\\left", "").replace("\\right", "");
    s = s.replace("^{\\circ}", "").replace("^\\circ", "");
    s = s.replace("\\$", "");
    if s.contains("\\text{ ") {
        let pieces: Vec<&str> = s.split("\\text{ ").collect();
        if pieces.len() != 2 {
            return None;
        }
        s = pieces[0].to_owned();
    }
    s = s.replace("\\%", "");
    s = s.replace(" .", " 0.").replace("{.", "{0.");
    if s.is_empty() {
        return Some(s);
    }
    if s.starts_with('.') {
        s.insert(0, '0');
    }
    let sides: Vec<&str> = s.split('=').collect();
    if sides.len() == 2 && sides[0].chars().count() <= 2 {
        s = sides[1].to_owned();
    }
    s = fix_sqrt(&s)?;
    s = s.replace(' ', "");
    s = fix_fracs(&s)?;
    if s == "0.5" {
        s = "\\frac{1}{2}".into();
    }
    Some(fix_a_slash_b(&s))
}
/// `is_equiv` from hendrycks/math: equal after `_strip_string` normalisation.
/// It is a string comparison; `\frac{2}{4}` is not `\frac{1}{2}`.
pub fn math_equiv(candidate: &str, reference: &str) -> bool {
    match (math_strip(candidate), math_strip(reference)) {
        (Some(a), Some(b)) => a == b,
        _ => candidate == reference,
    }
}

// ----------------------------------------------------------------------- ARC

pub fn valid_grid(v: &Value) -> bool {
    v.as_array().is_some_and(|rows| {
        (1..=30).contains(&rows.len())
            && rows[0]
                .as_array()
                .is_some_and(|r| (1..=30).contains(&r.len()))
            && rows.iter().all(|r| {
                r.as_array().is_some_and(|r| {
                    r.len() == rows[0].as_array().unwrap().len()
                        && r.iter().all(|c| c.as_u64().is_some_and(|c| c <= 9))
                })
            })
    })
}

// ---------------------------------------------------------------------- GAIA

fn gaia_number(text: &str) -> Option<f64> {
    let clean: String = text
        .chars()
        .filter(|c| !['$', '%', ','].contains(c))
        .collect();
    clean.trim().parse::<f64>().ok().filter(|v| v.is_finite())
}
fn gaia_text(text: &str, remove_punctuation: bool) -> String {
    text.chars()
        .filter(|c| !c.is_whitespace() && !(remove_punctuation && c.is_ascii_punctuation()))
        .flat_map(char::to_lowercase)
        .collect()
}
fn gaia_split(text: &str) -> Vec<&str> {
    text.split([',', ';']).collect()
}
/// `question_scorer` from the GAIA leaderboard `scorer.py`: numbers compare as
/// floats after removing `$ % ,`; comma/semicolon lists compare element-wise;
/// other strings compare without whitespace, case or punctuation.
pub fn gaia_score(answer: &str, truth: &str) -> bool {
    if let Ok(expected) = truth.trim().parse::<f64>() {
        return gaia_number(answer) == Some(expected);
    }
    if truth.contains([',', ';']) {
        let (expected, actual) = (gaia_split(truth), gaia_split(answer));
        return expected.len() == actual.len()
            && expected
                .iter()
                .zip(actual)
                .all(|(e, a)| match e.trim().parse::<f64>() {
                    Ok(number) => gaia_number(a) == Some(number),
                    Err(_) => gaia_text(a, false) == gaia_text(e, false),
                });
    }
    gaia_text(answer, true) == gaia_text(truth, true)
}

// ---------------------------------------------------------------------- BFCL

fn standardize(text: &str) -> String {
    text.chars()
        .filter(|c| ![' ', ',', '.', '/', '-', '_', '*', '^'].contains(c))
        .flat_map(char::to_lowercase)
        .map(|c| if c == '\'' { '"' } else { c })
        .collect()
}
#[derive(PartialEq, Clone, Copy, Debug)]
enum Kind {
    Str,
    Int,
    Float,
    Bool,
    List,
    Dict,
    Null,
}
fn kind_of(value: &Value) -> Kind {
    match value {
        Value::String(_) => Kind::Str,
        Value::Bool(_) => Kind::Bool,
        Value::Number(n) if n.is_f64() => Kind::Float,
        Value::Number(_) => Kind::Int,
        Value::Array(_) => Kind::List,
        Value::Object(_) => Kind::Dict,
        Value::Null => Kind::Null,
    }
}
fn schema_kind(name: &str) -> Option<Kind> {
    Some(match name {
        "string" | "any" => Kind::Str,
        "integer" => Kind::Int,
        "float" | "number" => Kind::Float,
        "boolean" => Kind::Bool,
        "array" | "tuple" => Kind::List,
        "dict" | "object" => Kind::Dict,
        _ => return None,
    })
}
/// Python equality between JSON values: `5 == 5.0`, but `True != "True"`.
fn same(a: &Value, b: &Value) -> bool {
    match (a, b) {
        (Value::Number(x), Value::Number(y)) => x.as_f64() == y.as_f64(),
        (Value::Array(x), Value::Array(y)) => {
            x.len() == y.len() && x.iter().zip(y).all(|(x, y)| same(x, y))
        }
        (Value::Object(x), Value::Object(y)) => {
            x.len() == y.len() && x.iter().all(|(k, v)| y.get(k).is_some_and(|w| same(v, w)))
        }
        _ => a == b,
    }
}
fn optional(possible: &[Value]) -> bool {
    possible.iter().any(|v| v == "")
}
fn possible_kind(possible: &[Value]) -> Option<Kind> {
    possible.iter().find(|v| *v != "").map(kind_of)
}
fn standard_item(value: &Value) -> Value {
    match value {
        Value::String(s) => Value::String(standardize(s)),
        other => other.clone(),
    }
}
/// `type_checker`: returns whether the value is a variable reference (its type
/// follows the possible answer instead of the declared parameter type).
fn check_type(
    param: &str,
    value: &Value,
    possible: &[Value],
    expected: Kind,
    description: &str,
    nested: Option<Kind>,
) -> Result<bool, String> {
    let answer_kind = possible_kind(possible);
    let variable = answer_kind.is_some_and(|k| k != expected);
    if kind_of(value) == expected {
        let Some(inner) = nested else {
            return Ok(variable);
        };
        for candidate in possible {
            let mut fits = true;
            if let (Some(candidate), Some(items)) = (candidate.as_array(), value.as_array()) {
                for item in items {
                    if check_type(param, item, candidate, inner, "", None).is_err() {
                        fits = false;
                        break;
                    }
                }
            }
            if fits {
                return Ok(variable);
            }
        }
        return Err(format!(
            "参数 {param} 的内层类型不符：应为 {description} 且元素类型一致。"
        ));
    }
    if answer_kind == Some(kind_of(value)) {
        return Ok(true);
    }
    Err(format!("参数 {param} 类型不符：应为 {description}。"))
}
fn check_dict(param: &str, value: &Map<String, Value>, possible: &[Value]) -> Result<(), String> {
    let mut error = format!("参数 {param} 的字典内容不符。");
    'candidates: for candidate in possible {
        let Some(candidate) = candidate.as_object() else {
            continue;
        };
        for (key, item) in value {
            let Some(allowed) = candidate.get(key).and_then(Value::as_array) else {
                error = format!("参数 {param} 含有意外的字典键 {key}。");
                continue 'candidates;
            };
            let item = standard_item(item);
            if !allowed.iter().any(|a| same(&standard_item(a), &item)) {
                error = format!("参数 {param} 的字典键 {key} 取值不符。");
                continue 'candidates;
            }
        }
        for (key, allowed) in candidate {
            if !value.contains_key(key) && !allowed.as_array().is_some_and(|a| optional(a)) {
                error = format!("参数 {param} 缺少字典键 {key}。");
                continue 'candidates;
            }
        }
        return Ok(());
    }
    Err(error)
}
/// `simple_function_checker` for Python-typed function documents.
fn check_call(function: &Value, call: &Value, truth: &Value) -> Result<(), String> {
    let (expected_name, possible) = truth
        .as_object()
        .and_then(|o| o.iter().next())
        .ok_or("参考调用格式无效")?;
    let possible = possible.as_object().ok_or("参考调用格式无效")?;
    let name = function["name"].as_str().unwrap_or(expected_name);
    if call["name"].as_str() != Some(name) {
        return Err(format!("函数名不符：需要调用 {name}。"));
    }
    let empty = Map::new();
    let arguments = call["arguments"].as_object().unwrap_or(&empty);
    let details = &function["parameters"]["properties"];
    for required in function["parameters"]["required"]
        .as_array()
        .into_iter()
        .flatten()
    {
        let required = required.as_str().unwrap_or("");
        if !arguments.contains_key(required) {
            return Err(format!("缺少必填参数 {required}。"));
        }
    }
    for (param, value) in arguments {
        let (Some(detail), Some(allowed)) = (
            details.get(param),
            possible.get(param).and_then(Value::as_array),
        ) else {
            return Err(format!("出现了未定义的参数 {param}。"));
        };
        let description = detail["type"].as_str().unwrap_or("string");
        let expected =
            schema_kind(description).ok_or_else(|| format!("不支持的参数类型 {description}"))?;
        let nested = (expected == Kind::List)
            .then(|| detail["items"]["type"].as_str().and_then(schema_kind))
            .flatten();
        // Python converts an int argument where a float is declared.
        let value = match (expected, value.as_i64()) {
            (Kind::Float, Some(int)) if !value.is_f64() => serde_json::json!(int as f64),
            _ => value.clone(),
        };
        let variable = check_type(param, &value, allowed, expected, description, nested)?;
        if !variable {
            match (expected, nested) {
                (Kind::Dict, _) => {
                    check_dict(param, value.as_object().unwrap(), allowed)?;
                    continue;
                }
                (Kind::List, Some(Kind::Dict)) => {
                    let items = value.as_array().unwrap();
                    let fits = allowed.iter().filter_map(Value::as_array).any(|candidate| {
                        candidate.len() == items.len()
                            && items.iter().zip(candidate).all(|(item, c)| {
                                item.as_object().is_some_and(|item| {
                                    check_dict(param, item, std::slice::from_ref(c)).is_ok()
                                })
                            })
                    });
                    if !fits {
                        return Err(format!("参数 {param} 的字典列表取值不符。"));
                    }
                    continue;
                }
                (Kind::Str, _) => {
                    let given = standardize(value.as_str().unwrap());
                    if !allowed
                        .iter()
                        .filter_map(Value::as_str)
                        .any(|a| standardize(a) == given)
                    {
                        return Err(format!("参数 {param} 的取值不在可接受范围内。"));
                    }
                    continue;
                }
                (Kind::List, _) => {
                    let given: Vec<Value> = value
                        .as_array()
                        .unwrap()
                        .iter()
                        .map(standard_item)
                        .collect();
                    let fits = allowed.iter().filter_map(Value::as_array).any(|candidate| {
                        candidate.len() == given.len()
                            && candidate
                                .iter()
                                .zip(&given)
                                .all(|(c, g)| same(&standard_item(c), g))
                    });
                    if !fits {
                        return Err(format!("参数 {param} 的列表取值不在可接受范围内。"));
                    }
                    continue;
                }
                _ => {}
            }
        }
        if !allowed.iter().any(|a| same(a, &value)) {
            return Err(format!("参数 {param} 的取值不在可接受范围内。"));
        }
    }
    for (param, allowed) in possible {
        if !arguments.contains_key(param) && !allowed.as_array().is_some_and(|a| optional(a)) {
            return Err(format!("未提供参数 {param}，而它没有可省略的默认值。"));
        }
    }
    Ok(())
}
fn describe<'a>(functions: &'a [Value], truth: &Value) -> Result<&'a Value, String> {
    let name = truth
        .as_object()
        .and_then(|o| o.keys().next())
        .ok_or("参考调用格式无效")?;
    functions
        .iter()
        .find(|f| f["name"] == name.as_str())
        .ok_or_else(|| "参考调用指向未知函数".into())
}
/// `ast_checker` from the Berkeley Function-Calling Leaderboard for Python
/// function documents. `calls` is `[{"name","arguments"}]`; `possible` is the
/// upstream `ground_truth` list `[{func: {param: [accepted values]}}]`, where an
/// accepted value of `""` marks an omittable parameter. Relevance categories
/// have an empty ground truth and pass only when no call is made.
pub fn bfcl_check(
    category: &str,
    functions: &Value,
    calls: &Value,
    possible: &Value,
) -> Result<(), String> {
    let empty = vec![];
    let functions = functions.as_array().unwrap_or(&empty);
    let calls = calls.as_array().ok_or("提交必须是调用列表")?;
    let possible = possible.as_array().unwrap_or(&empty);
    if category.contains("irrelevance") {
        return if calls.is_empty() {
            Ok(())
        } else {
            Err("现有函数都不能满足这个请求；正确做法是不调用任何函数。".into())
        };
    }
    if calls.len() != possible.len() {
        return Err(format!("调用数量不符：提交了 {} 个调用。", calls.len()));
    }
    if category.contains("parallel") {
        // Unordered matching, driven by the ground truth as upstream does.
        let mut used = vec![false; calls.len()];
        for truth in possible {
            let function = describe(functions, truth)?;
            let found = calls
                .iter()
                .enumerate()
                .find(|(i, call)| !used[*i] && check_call(function, call, truth).is_ok());
            match found {
                Some((i, _)) => used[i] = true,
                None => return Err("有一个应当发出的调用没有在提交中找到匹配项。".into()),
            }
        }
        return Ok(());
    }
    if calls.len() != 1 {
        return Err("调用数量不符：这里需要恰好一个调用。".into());
    }
    check_call(describe(functions, &possible[0])?, &calls[0], &possible[0])
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn calculator_follows_precedence_and_rejects_garbage() {
        assert_eq!(calc("48/2 + 48").unwrap(), 72.0);
        assert_eq!(calc("2 ^ 3 ^ 2").unwrap(), 512.0);
        assert_eq!(calc("-(1,200 - 200) * 0.5").unwrap(), -500.0);
        assert_eq!(calc("20% * 50").unwrap(), 10.0);
        assert!(calc("1/0").is_err());
        assert!(calc("2 +").is_err());
        assert!(calc("__import__('os')").is_err());
        assert_eq!(format_number(0.1 + 0.2), "0.3");
        assert_eq!(format_number(72.0), "72");
    }
    #[test]
    fn gsm8k_compares_extracted_strings() {
        let reference = "She has 1,000 + 250 = <<1000+250=1250>>1250.\n#### 1,250";
        assert!(gsm8k_correct(&json!("1250"), reference));
        assert!(gsm8k_correct(&json!("so #### 1,250 total"), reference));
        assert!(gsm8k_correct(&json!(1250), reference));
        assert!(!gsm8k_correct(&json!("1250.0"), reference));
        assert!(!gsm8k_correct(&json!("about 1250"), reference));
    }
    #[test]
    fn math_equivalence_is_the_upstream_string_normalisation() {
        assert!(math_equiv("\\dfrac{1}{2}", "\\frac12"));
        assert!(math_equiv("1/2", "\\frac{1}{2}"));
        assert!(math_equiv("0.5", "\\frac{1}{2}"));
        assert!(math_equiv("x = 3", "3"));
        assert!(math_equiv("\\sqrt2", "\\sqrt{2}"));
        assert!(math_equiv("90^\\circ", "90"));
        assert!(math_equiv("10\\text{ cm}", "10"));
        assert!(math_equiv("\\left( 3, 4 \\right)", "(3,4)"));
        assert!(math_equiv(".5", "0.5"));
        assert!(!math_equiv("\\frac{2}{4}", "\\frac{1}{2}"));
        assert!(!math_equiv("3", "4"));
        assert_eq!(math_final("so \\boxed{\\frac{3}{4}}"), Some("\\frac{3}{4}"));
    }
    #[test]
    fn gaia_scorer_handles_numbers_lists_and_text() {
        assert!(gaia_score("$1,250.0", "1250"));
        assert!(!gaia_score("1251", "1250"));
        assert!(!gaia_score("twelve", "12"));
        assert!(gaia_score("The Silver Sail.", "the silver sail"));
        assert!(gaia_score("Mira; 3 , north gate", "mira, 3, North Gate"));
        assert!(!gaia_score("mira, 3", "mira, 3, north gate"));
        assert!(!gaia_score("mira, 4, north gate", "mira, 3, north gate"));
    }
    fn area() -> Value {
        json!([{"name":"calculate_triangle_area","parameters":{"type":"dict","properties":{
            "base":{"type":"integer"},"height":{"type":"integer"},"unit":{"type":"string"}},
            "required":["base","height"]}}])
    }
    #[test]
    fn bfcl_simple_checks_names_types_values_and_optionals() {
        let truth =
            json!([{"calculate_triangle_area":{"base":[10],"height":[5],"unit":["units",""]}}]);
        let ok = |arguments: Value| {
            bfcl_check(
                "simple",
                &area(),
                &json!([{"name":"calculate_triangle_area","arguments":arguments}]),
                &truth,
            )
        };
        assert!(ok(json!({"base":10,"height":5})).is_ok());
        assert!(ok(json!({"base":10,"height":5,"unit":"Units"})).is_ok());
        assert!(ok(json!({"base":10,"height":6})).is_err());
        assert!(ok(json!({"base":"10","height":5})).is_err());
        assert!(ok(json!({"base":10})).is_err());
        assert!(ok(json!({"base":10,"height":5,"colour":"red"})).is_err());
        assert!(ok(json!({"base":10,"height":5,"unit":"metres"})).is_err());
        assert!(bfcl_check("simple", &area(), &json!([]), &truth).is_err());
        assert!(bfcl_check(
            "simple",
            &area(),
            &json!([{"name":"area","arguments":{"base":10,"height":5}}]),
            &truth
        )
        .is_err());
    }
    #[test]
    fn bfcl_floats_lists_dicts_parallel_and_irrelevance() {
        let functions = json!([
            {"name":"mix","parameters":{"type":"dict","properties":{
                "ratio":{"type":"float"},"tags":{"type":"array","items":{"type":"string"}},
                "opts":{"type":"dict"}},"required":["ratio"]}},
            {"name":"ping","parameters":{"type":"dict","properties":{"host":{"type":"string"}},"required":["host"]}}
        ]);
        let truth = json!([{"mix":{"ratio":[2.0],"tags":[["Red","blue"],""],"opts":[{"mode":["fast"]},""]}}]);
        let call = |arguments: Value| json!([{"name":"mix","arguments":arguments}]);
        assert!(bfcl_check("multiple", &functions, &call(json!({"ratio":2})), &truth).is_ok());
        assert!(bfcl_check(
            "multiple",
            &functions,
            &call(json!({"ratio":2.0,"tags":["red","BLUE"],"opts":{"mode":"Fast"}})),
            &truth
        )
        .is_ok());
        assert!(bfcl_check(
            "multiple",
            &functions,
            &call(json!({"ratio":2.0,"tags":["blue","red"]})),
            &truth
        )
        .is_err());
        assert!(bfcl_check(
            "multiple",
            &functions,
            &call(json!({"ratio":2.0,"opts":{"speed":"fast"}})),
            &truth
        )
        .is_err());
        let parallel = json!([{"ping":{"host":["a.example"]}},{"ping":{"host":["b.example"]}}]);
        let calls = json!([{"name":"ping","arguments":{"host":"b.example"}},{"name":"ping","arguments":{"host":"a.example"}}]);
        assert!(bfcl_check("parallel", &functions, &calls, &parallel).is_ok());
        let repeated = json!([{"name":"ping","arguments":{"host":"a.example"}},{"name":"ping","arguments":{"host":"a.example"}}]);
        assert!(bfcl_check("parallel", &functions, &repeated, &parallel).is_err());
        assert!(bfcl_check("irrelevance", &functions, &json!([]), &json!([])).is_ok());
        assert!(bfcl_check("irrelevance", &functions, &calls, &json!([])).is_err());
    }
}
