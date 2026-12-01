//! WebArena: an intent in natural language, a web site observed as an
//! accessibility tree with numbered elements, id-based browser actions
//! (`click`, `type`, `select`, `goto`, `go_back`, `go_forward`) and a final
//! `stop [answer]`. Success is decided by WebArena's evaluators on the answer,
//! the final address and the resulting site state; the route taken is never
//! scored. The site is a GEB original and lives entirely in `hidden`.
use super::{text, Cx, Engine, Verdict};
use crate::{refuse, ChallengeError, Definition};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};

mod eval;
mod site;
mod tree;

use site::{at, cents, parse, render, Db, Draft, Flash, Kind, Page, MASS_ACTIONS};
use tree::{Act, Op};

const HISTORY: usize = 64;
pub(crate) struct Web;

/// Everything the browser and the server remember between actions.
#[derive(Clone, Default, Serialize, Deserialize)]
struct Session {
    db: Db,
    history: Vec<String>,
    pos: usize,
    #[serde(default)]
    draft: Draft,
    #[serde(default)]
    flash: Option<Flash>,
}
impl Session {
    fn url(&self) -> &str {
        self.history.get(self.pos).map_or("", String::as_str)
    }
    fn page(&self) -> Page {
        let loc = parse(self.url()).unwrap_or(site::Loc {
            kind: Kind::Dashboard,
            query: site::Query::default(),
        });
        render(&self.db, &loc, &self.draft, self.flash.as_ref())
    }
    /// Load an address. Unsaved form input never survives leaving a page.
    fn navigate(&mut self, url: String) {
        self.draft.clear();
        if url == self.url() {
            return;
        }
        self.history.truncate(self.pos + 1);
        self.history.push(url);
        if self.history.len() > HISTORY {
            self.history.remove(0);
        }
        self.pos = self.history.len() - 1;
    }
    fn notice(&mut self, text: &str) {
        self.flash = Some(Flash {
            error: false,
            text: text.into(),
        });
    }
    fn error(&mut self, text: impl Into<String>) {
        self.flash = Some(Flash {
            error: true,
            text: text.into(),
        });
    }
    /// The page's own filters with pending edits applied.
    fn submit_filters(&mut self) {
        let Some(mut loc) = parse(self.url()) else {
            return;
        };
        if let Some(q) = self.draft.get("q") {
            loc.query.q = q.trim().chars().take(80).collect();
        }
        if let Some(status) = self.draft.get("status") {
            let status = status.to_lowercase();
            loc.query.status = if loc.kind.statuses().contains(&status.as_str()) {
                status
            } else {
                String::new()
            };
        }
        loc.query.page = 1;
        self.navigate(loc.url());
    }
    /// Run a server-side operation and return the status line for the actor.
    fn perform(&mut self, op: &Op) -> String {
        match op {
            Op::Search => {
                self.submit_filters();
                "已提交筛选条件".into()
            }
            Op::Report => {
                let Some(mut loc) = parse(self.url()) else {
                    return String::new();
                };
                let from = self
                    .draft
                    .get("from")
                    .map_or(loc.query.from.clone(), |v| v.trim().to_owned());
                let to = self
                    .draft
                    .get("to")
                    .map_or(loc.query.to.clone(), |v| v.trim().to_owned());
                let bad = |d: &str| !d.is_empty() && !site::valid_date(d);
                if bad(&from) || bad(&to) {
                    self.error("Please enter dates as YYYY-MM-DD.");
                    return "报表没有刷新：日期格式有误".into();
                }
                if !from.is_empty() && !to.is_empty() && from > to {
                    self.error("The From date must not be later than the To date.");
                    return "报表没有刷新：起始日期晚于结束日期".into();
                }
                loc.query.from = from;
                loc.query.to = to;
                self.navigate(loc.url());
                "已生成报表".into()
            }
            Op::SaveProduct(id) => self.save_product(*id),
            Op::SaveReview(id) => {
                let status = self.draft.get("status").map(|s| s.to_lowercase());
                if let Some(review) = self.db.reviews.iter_mut().find(|r| r.id == *id) {
                    if let Some(status) = status {
                        review.status = status;
                    }
                }
                self.draft.clear();
                self.notice("You saved the review.");
                "已保存评论".into()
            }
            Op::DeleteReview(id) => {
                self.db.reviews.retain(|r| r.id != *id);
                self.navigate(at(Kind::Reviews));
                self.notice("The review has been deleted.");
                "已删除评论，回到评论列表".into()
            }
            Op::CancelOrder(id) | Op::InvoiceOrder(id) | Op::ShipOrder(id) => {
                let Some(order) = self.db.orders.iter_mut().find(|o| &o.id == id) else {
                    return String::new();
                };
                let (mut invoiced, mut shipped) = (order.invoiced(), order.shipped());
                let (notice, message) = match op {
                    Op::CancelOrder(_) => {
                        order.status = "canceled".into();
                        ("You canceled the order.", "已取消订单")
                    }
                    Op::InvoiceOrder(_) => {
                        invoiced = true;
                        ("The invoice has been created.", "已开具发票")
                    }
                    _ => {
                        shipped = true;
                        ("The shipment has been created.", "已发货")
                    }
                };
                order.invoiced = Some(invoiced);
                order.shipped = Some(shipped);
                if order.status != "canceled" {
                    order.status = if invoiced && shipped {
                        "complete"
                    } else {
                        "processing"
                    }
                    .into();
                }
                self.notice(notice);
                message.into()
            }
            Op::MassReviews => {
                let selected: Vec<u32> = self
                    .draft
                    .keys()
                    .filter_map(|k| k.strip_prefix("sel:")?.parse().ok())
                    .collect();
                let action = self.draft.get("mass").cloned().unwrap_or_default();
                let status = match MASS_ACTIONS.iter().position(|a| *a == action) {
                    Some(1) => Some("approved"),
                    Some(2) => Some("pending"),
                    Some(3) => Some("not approved"),
                    Some(4) => None,
                    _ => {
                        self.error("Please choose an action.");
                        return "没有执行：还没有选择批量操作".into();
                    }
                };
                if selected.is_empty() {
                    self.error("Please select at least one review.");
                    return "没有执行：还没有勾选评论".into();
                }
                match status {
                    Some(status) => {
                        for review in &mut self.db.reviews {
                            if selected.contains(&review.id) {
                                review.status = status.into();
                            }
                        }
                        self.notice(&format!(
                            "A total of {} record(s) have been updated.",
                            selected.len()
                        ));
                    }
                    None => {
                        self.db.reviews.retain(|r| !selected.contains(&r.id));
                        self.notice(&format!(
                            "A total of {} record(s) have been deleted.",
                            selected.len()
                        ));
                    }
                }
                self.draft.clear();
                format!("已对 {} 条评论执行批量操作", selected.len())
            }
        }
    }
    fn save_product(&mut self, id: u32) -> String {
        let Some(product) = self.db.products.iter_mut().find(|p| p.id == id) else {
            return String::new();
        };
        let mut problems = vec![];
        let name = self
            .draft
            .get("name")
            .map_or(product.name.clone(), |v| v.trim().to_owned());
        if name.is_empty() || name.chars().count() > 120 {
            problems.push("Product Name is required (120 characters at most).");
        }
        let price = match self.draft.get("price") {
            Some(typed) => parse_price(typed),
            None => Some(cents(product.price)),
        };
        if price.is_none() {
            problems.push("Price must be a non-negative number with at most two decimals.");
        }
        let qty = match self.draft.get("qty") {
            Some(typed) => Some(typed.trim())
                .filter(|t| !t.is_empty() && t.len() <= 9 && t.bytes().all(|b| b.is_ascii_digit()))
                .and_then(|t| t.parse::<i64>().ok()),
            None => Some(product.qty),
        };
        if qty.is_none() {
            problems.push("Quantity must be a whole number, zero or greater.");
        }
        let (Some(price), Some(qty), true) = (price, qty, problems.is_empty()) else {
            self.error(problems.join(" "));
            return "没有保存：表单校验未通过，见页面上的错误提示".into();
        };
        product.name = name;
        product.price = price as f64 / 100.0;
        product.qty = qty;
        if let Some(status) = self.draft.get("status") {
            product.status = status.to_lowercase();
        }
        self.draft.clear();
        self.notice("You saved the product.");
        "已保存商品".into()
    }
}
/// `129`, `129.5`, `$1,299.00` → cents.
fn parse_price(input: &str) -> Option<i64> {
    let input = input.trim().trim_start_matches('$').replace(',', "");
    let (whole, fraction) = input.split_once('.').unwrap_or((&input, ""));
    let digits = |s: &str| s.bytes().all(|b| b.is_ascii_digit());
    if whole.is_empty()
        || whole.len() > 7
        || fraction.len() > 2
        || !digits(whole)
        || !digits(fraction)
    {
        return None;
    }
    let fraction = format!("{fraction:0<2}");
    Some(whole.parse::<i64>().ok()? * 100 + fraction.parse::<i64>().ok()?)
}
fn element(args: &Value) -> Result<u64, ChallengeError> {
    args["id"]
        .as_u64()
        .or_else(|| args["id"].as_str().and_then(|s| s.trim().parse().ok()))
        .ok_or_else(|| ChallengeError("缺少元素编号 id（页面上方括号里的数字）".into()))
}
fn max_steps(def: &Definition) -> u64 {
    def.data["max_steps"].as_u64().unwrap_or(30)
}
/// Write the observation. Keys are set one by one so a recorded verdict stays.
fn publish(state: &mut Value, session: &Session, steps: u64, max: u64, last: &str) {
    if !state.is_object() {
        *state = json!({});
    }
    let page = session.page();
    let mut axtree = String::new();
    page.root.axtree(0, &mut axtree);
    state["url"] = json!(session.url());
    state["title"] = json!(page.title);
    state["nodes"] = json!([page.root.json()]);
    state["axtree"] = json!(axtree.trim_end());
    state["back"] = json!(session.pos);
    state["forward"] = json!(session.history.len().saturating_sub(session.pos + 1));
    state["steps"] = json!(steps);
    state["max_steps"] = json!(max);
    state["last_action"] = json!(last);
    state["notice"] = json!(session
        .flash
        .as_ref()
        .filter(|f| !f.error)
        .map_or("", |f| f.text.as_str()));
}
impl Engine for Web {
    fn init(&self, def: &Definition, _seed: u64) -> (Value, Value) {
        let db: Db = serde_json::from_value(def.private["site"].clone()).unwrap_or_default();
        let start = def.data["start_url"]
            .as_str()
            .and_then(parse)
            .map_or_else(|| at(Kind::Dashboard), |loc| loc.url());
        let session = Session {
            db,
            history: vec![start],
            ..Session::default()
        };
        let mut state = json!({});
        publish(&mut state, &session, 0, max_steps(def), "");
        (state, serde_json::to_value(session).unwrap_or(Value::Null))
    }
    fn step(&self, cx: &mut Cx, name: &str, args: &Value) -> Result<String, ChallengeError> {
        let mut session: Session = serde_json::from_value(cx.hidden.clone())
            .map_err(|_| ChallengeError("站点状态损坏，请重置关卡".into()))?;
        let (steps, max) = (cx.state["steps"].as_u64().unwrap_or(0), max_steps(cx.def));
        if steps >= max {
            return refuse(format!(
                "已用完 {max} 步；不能再操作页面，请用 stop 提交最终答案"
            ));
        }
        // Resolve the id against the page exactly as the actor was shown it.
        let page = session.page();
        let target = |id: u64| {
            page.root
                .find(id)
                .ok_or_else(|| ChallengeError(format!("当前页面上没有编号为 [{id}] 的元素")))
        };
        session.flash = None;
        let (last, message) = match name {
            "click" => {
                let id = element(args)?;
                let node = target(id)?;
                if node.disabled {
                    return refuse(format!("[{id}] 已被禁用，不能点击"));
                }
                let message = match (&node.act, node.role) {
                    (Act::Nav(url), _) => {
                        session.navigate(url.clone());
                        format!("已打开 {}", session.url())
                    }
                    (Act::Press(op), _) => session.perform(op),
                    (Act::Check(key), _) => {
                        if session.draft.remove(key).is_none() {
                            session.draft.insert(key.clone(), "1".into());
                            "已勾选".into()
                        } else {
                            "已取消勾选".into()
                        }
                    }
                    (Act::Field { .. }, "textbox") => "已聚焦输入框；用 type 输入内容".into(),
                    (Act::Field { .. }, _) => "已聚焦下拉框；用 select 选择选项".into(),
                    (Act::None, role) => {
                        return refuse(format!("[{id}] 是 {role}，点击它没有任何作用"))
                    }
                };
                (format!("click [{id}]"), message)
            }
            "type" => {
                let id = element(args)?;
                let node = target(id)?;
                let typed = text(args, "text", 200)?.replace(['\n', '\r', '\t'], " ");
                let enter = args["press_enter"].as_bool().unwrap_or(false);
                let (Act::Field { key, submit }, "textbox") = (&node.act, node.role) else {
                    return refuse(format!("[{id}] 是 {}，不是可输入的 textbox", node.role));
                };
                if node.disabled {
                    return refuse(format!("[{id}] 是只读字段，不能修改"));
                }
                session.draft.insert(key.clone(), typed.clone());
                let message = match (enter, submit) {
                    (true, Some(op)) => session.perform(op),
                    _ => format!("已在「{}」中输入", node.name),
                };
                let suffix = if enter { " [1]" } else { "" };
                (format!("type [{id}] [{typed}]{suffix}"), message)
            }
            "select" => {
                let id = element(args)?;
                let node = target(id)?;
                let wanted = text(args, "option", 80)?.trim();
                let (Act::Field { key, .. }, "combobox") = (&node.act, node.role) else {
                    return refuse(format!("[{id}] 是 {}，不是下拉框 combobox", node.role));
                };
                let Some(option) = node.options.iter().find(|o| o.eq_ignore_ascii_case(wanted))
                else {
                    return refuse(format!(
                        "「{}」没有这个选项；可选：{}",
                        node.name,
                        node.options.join("、")
                    ));
                };
                session.draft.insert(key.clone(), option.clone());
                (
                    format!("select [{id}] [{option}]"),
                    format!("已在「{}」中选择 {option}", node.name),
                )
            }
            "goto" => {
                let url = text(args, "url", 300)?.trim();
                let Some(loc) = parse(url) else {
                    return refuse(format!(
                        "只能访问 {} 站内的地址；外部网址不可达",
                        site::ORIGIN
                    ));
                };
                session.navigate(loc.url());
                (
                    format!("goto [{}]", session.url()),
                    format!("已打开 {}", session.url()),
                )
            }
            "go_back" => {
                if session.pos == 0 {
                    return refuse("没有可以后退的页面");
                }
                session.pos -= 1;
                session.draft.clear();
                ("go_back".to_owned(), format!("已后退到 {}", session.url()))
            }
            "go_forward" => {
                if session.pos + 1 >= session.history.len() {
                    return refuse("没有可以前进的页面");
                }
                session.pos += 1;
                session.draft.clear();
                (
                    "go_forward".to_owned(),
                    format!("已前进到 {}", session.url()),
                )
            }
            _ => return refuse(
                "可用动作：click、type、select、goto、go_back、go_forward；完成后用 stop 提交答案",
            ),
        };
        publish(cx.state, &session, steps + 1, max, &last);
        *cx.hidden = serde_json::to_value(session).unwrap_or(Value::Null);
        Ok(message)
    }
    fn evaluate(&self, cx: &mut Cx, answer: &Value) -> Result<Verdict, ChallengeError> {
        let answer = match answer {
            Value::String(s) => s.clone(),
            Value::Number(n) => n.to_string(),
            Value::Null => String::new(),
            _ => return refuse("stop 的答案必须是一段文本；没有答案时提交空字符串或 N/A"),
        };
        if answer.len() > 2000 {
            return refuse("答案过长（上限 2000 字节）；只提交任务要的内容");
        }
        let session: Session = serde_json::from_value(cx.hidden.clone())
            .map_err(|_| ChallengeError("站点状态损坏，请重置关卡".into()))?;
        let config = &cx.def.private["eval"];
        let empty = vec![];
        let types = config["eval_types"].as_array().unwrap_or(&empty);
        let steps = cx.state["steps"].as_u64().unwrap_or(0);
        let (mut results, mut failures, mut names) = (vec![], vec![], vec![]);
        for kind in types {
            let kind = kind.as_str().unwrap_or("");
            let mut entry = json!({"type": kind});
            let (pass, why) = match kind {
                "string_match" => (
                    eval::string_match(&config["reference_answers"], &answer),
                    "最终答案与参考答案不符（只提交答案本身，按页面上的写法）",
                ),
                "url_match" => (
                    eval::url_match(
                        config["reference_url"].as_str().unwrap_or(""),
                        config["url_note"].as_str().unwrap_or("GOLD in PRED"),
                        session.url(),
                    ),
                    "结束时停留的页面不是任务要求的页面",
                ),
                "program_html" => {
                    let checks: Vec<bool> = config["program_html"]
                        .as_array()
                        .unwrap_or(&empty)
                        .iter()
                        .map(|target| check_page(&session, target))
                        .collect();
                    entry["checks"] = json!(checks);
                    (
                        !checks.is_empty() && checks.iter().all(|c| *c),
                        "站点的最终状态不符合任务要求（修改要保存后才生效）",
                    )
                }
                _ => (false, "评测配置中有未知的评测器"),
            };
            entry["pass"] = json!(pass);
            results.push(entry);
            names.push(kind);
            if !pass {
                failures.push(format!("{kind}：{why}"));
            }
        }
        let success = !types.is_empty() && failures.is_empty();
        let message = if types.is_empty() {
            "本关缺少评测配置，无法判定。".to_owned()
        } else if success {
            format!("评测通过（{}）。", names.join(" + "))
        } else {
            format!("评测未通过。{}。", failures.join("；"))
        };
        Ok(Verdict::new(success, message)
            .summary(format!("{} · {steps} 步", names.join(" + ")))
            .detail(json!({"evaluators": results, "steps": steps, "url": session.url()})))
    }
}
/// One `program_html` target: open the page against the current database,
/// locate an element and test its content. A concrete address is rendered
/// fresh, so it shows saved state only; `"last"` is the actor's page as it
/// stands, unsaved input included, as a live DOM would be.
fn check_page(session: &Session, target: &Value) -> bool {
    let page = match target["url"].as_str() {
        None | Some("last") => session.page(),
        Some(url) => match parse(url) {
            Some(loc) => render(&session.db, &loc, &Draft::new(), None),
            None => return false,
        },
    };
    let locator = &target["locator"];
    let content = page
        .root
        .locate(locator["role"].as_str(), locator["name"].as_str())
        .map(tree::Node::content)
        .unwrap_or_default();
    eval::contents_match(&target["required_contents"], &content)
}
