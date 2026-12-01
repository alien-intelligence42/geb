//! The simulated site: a store admin panel in the spirit of WebArena's
//! `shopping_admin`. A page is a pure function of the database, the URL, the
//! unsaved form draft and the flash message, so re-rendering reproduces the
//! exact ids the actor saw.
use super::tree::{button, cell, checkbox, combobox, heading, link, text, textbox, Act, Node, Op};
use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;

pub(super) const ORIGIN: &str = "http://bazaar.geb";
const SITE: &str = "Bazaar Admin";
pub(super) const MASS_ACTIONS: [&str; 5] = [
    "Choose an action",
    "Approve",
    "Set to Pending",
    "Set to Not Approved",
    "Delete",
];
/// Unsaved field values of the current page, keyed by field.
pub(super) type Draft = BTreeMap<String, String>;

#[derive(Clone, Default, Serialize, Deserialize)]
pub(super) struct Product {
    pub id: u32,
    pub name: String,
    pub sku: String,
    pub price: f64,
    pub qty: i64,
    pub status: String,
}
#[derive(Clone, Default, Serialize, Deserialize)]
pub(super) struct Customer {
    pub id: u32,
    pub name: String,
    pub email: String,
    pub phone: String,
    pub group: String,
    pub since: String,
    #[serde(default)]
    pub city: String,
}
#[derive(Clone, Default, Serialize, Deserialize)]
pub(super) struct Item {
    pub sku: String,
    pub qty: i64,
    pub price: f64,
}
#[derive(Clone, Default, Serialize, Deserialize)]
pub(super) struct Order {
    pub id: String,
    pub customer: u32,
    pub date: String,
    pub status: String,
    pub items: Vec<Item>,
    pub total: f64,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub invoiced: Option<bool>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub shipped: Option<bool>,
}
impl Order {
    pub fn invoiced(&self) -> bool {
        self.invoiced
            .unwrap_or(matches!(self.status.as_str(), "processing" | "complete"))
    }
    pub fn shipped(&self) -> bool {
        self.shipped.unwrap_or(self.status == "complete")
    }
    pub fn open(&self) -> bool {
        matches!(self.status.as_str(), "pending" | "processing")
    }
}
#[derive(Clone, Default, Serialize, Deserialize)]
pub(super) struct Review {
    pub id: u32,
    pub product: u32,
    pub nickname: String,
    pub rating: u8,
    pub title: String,
    pub text: String,
    pub status: String,
    pub date: String,
}
#[derive(Clone, Default, Serialize, Deserialize)]
pub(super) struct Term {
    pub query: String,
    pub results: u32,
    pub hits: u32,
}
#[derive(Clone, Default, Serialize, Deserialize)]
#[serde(default)]
pub(super) struct Db {
    pub products: Vec<Product>,
    pub customers: Vec<Customer>,
    pub orders: Vec<Order>,
    pub reviews: Vec<Review>,
    pub search_terms: Vec<Term>,
}
impl Db {
    fn customer(&self, id: u32) -> Option<&Customer> {
        self.customers.iter().find(|c| c.id == id)
    }
    fn customer_name(&self, id: u32) -> &str {
        self.customer(id).map_or("Guest", |c| c.name.as_str())
    }
    fn product_name(&self, id: u32) -> &str {
        self.products
            .iter()
            .find(|p| p.id == id)
            .map_or("(deleted product)", |p| p.name.as_str())
    }
    /// Units per product in completed orders dated within `[from, to]`
    /// (either bound may be empty), best seller first.
    fn bestsellers(&self, from: &str, to: &str) -> Vec<(String, String, i64)> {
        let mut units: BTreeMap<&str, i64> = BTreeMap::new();
        for order in &self.orders {
            let inside = (from.is_empty() || order.date.as_str() >= from)
                && (to.is_empty() || order.date.as_str() <= to);
            if order.status == "complete" && inside {
                for item in &order.items {
                    *units.entry(item.sku.as_str()).or_default() += item.qty;
                }
            }
        }
        let mut rows: Vec<(String, String, i64)> = units
            .into_iter()
            .map(|(sku, qty)| {
                let name = self
                    .products
                    .iter()
                    .find(|p| p.sku == sku)
                    .map_or(sku, |p| p.name.as_str());
                (name.to_owned(), sku.to_owned(), qty)
            })
            .collect();
        rows.sort_by(|a, b| b.2.cmp(&a.2).then_with(|| a.0.cmp(&b.0)));
        rows
    }
}
#[derive(Clone, Serialize, Deserialize)]
pub(super) struct Flash {
    pub error: bool,
    pub text: String,
}

pub(super) fn cents(amount: f64) -> i64 {
    (amount * 100.0).round() as i64
}
/// `12345` → `123.45`, the form used inside price fields.
pub(super) fn plain(cents: i64) -> String {
    format!("{}.{:02}", cents / 100, cents % 100)
}
/// `123456` → `$1,234.56`.
pub(super) fn money(cents: i64) -> String {
    let whole = (cents / 100).to_string();
    let mut grouped = String::new();
    for (i, digit) in whole.chars().enumerate() {
        if i > 0 && (whole.len() - i).is_multiple_of(3) {
            grouped.push(',');
        }
        grouped.push(digit);
    }
    format!("${grouped}.{:02}", cents % 100)
}
/// `not approved` → `Not Approved`.
pub(super) fn label(status: &str) -> String {
    status
        .split(' ')
        .map(|word| {
            let mut chars = word.chars();
            chars.next().map_or(String::new(), |first| {
                first.to_uppercase().chain(chars).collect()
            })
        })
        .collect::<Vec<_>>()
        .join(" ")
}
pub(super) fn valid_date(date: &str) -> bool {
    let b = date.as_bytes();
    if b.len() != 10
        || !b.iter().enumerate().all(|(i, c)| {
            if i == 4 || i == 7 {
                *c == b'-'
            } else {
                c.is_ascii_digit()
            }
        })
    {
        return false;
    }
    let (year, month, day): (u32, u32, u32) = (
        date[0..4].parse().unwrap_or(0),
        date[5..7].parse().unwrap_or(0),
        date[8..10].parse().unwrap_or(0),
    );
    let leap = year % 4 == 0 && (year % 100 != 0 || year % 400 == 0);
    let days = match month {
        1 | 3 | 5 | 7 | 8 | 10 | 12 => 31,
        4 | 6 | 9 | 11 => 30,
        2 if leap => 29,
        2 => 28,
        _ => return false,
    };
    (1..=days).contains(&day)
}
pub(super) fn decode(input: &str) -> String {
    let bytes = input.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        let hex = |at: usize| bytes.get(at).and_then(|b| (*b as char).to_digit(16));
        match bytes[i] {
            b'+' => out.push(b' '),
            b'%' => {
                if let (Some(high), Some(low)) = (hex(i + 1), hex(i + 2)) {
                    out.push((high * 16 + low) as u8);
                    i += 2;
                } else {
                    out.push(b'%');
                }
            }
            other => out.push(other),
        }
        i += 1;
    }
    String::from_utf8_lossy(&out).into_owned()
}
fn encode(input: &str) -> String {
    let mut out = String::new();
    for byte in input.bytes() {
        match byte {
            b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'_' | b'.' | b'~' | b'@' => {
                out.push(byte as char)
            }
            b' ' => out.push('+'),
            other => out.push_str(&format!("%{other:02X}")),
        }
    }
    out
}

#[derive(Clone, Debug, PartialEq)]
pub(super) enum Kind {
    Dashboard,
    Orders,
    Order(String),
    Products,
    Product(u32),
    Customers,
    Customer(u32),
    Reviews,
    Review(u32),
    Reports,
    Bestsellers,
    SearchTerms,
    NotFound(String),
}
impl Kind {
    fn path(&self) -> String {
        match self {
            Kind::Dashboard => "/admin/dashboard".into(),
            Kind::Orders => "/admin/sales/orders".into(),
            Kind::Order(id) => format!("/admin/sales/orders/{id}"),
            Kind::Products => "/admin/catalog/products".into(),
            Kind::Product(id) => format!("/admin/catalog/products/{id}"),
            Kind::Customers => "/admin/customers".into(),
            Kind::Customer(id) => format!("/admin/customers/{id}"),
            Kind::Reviews => "/admin/marketing/reviews".into(),
            Kind::Review(id) => format!("/admin/marketing/reviews/{id}"),
            Kind::Reports => "/admin/reports".into(),
            Kind::Bestsellers => "/admin/reports/bestsellers".into(),
            Kind::SearchTerms => "/admin/reports/search-terms".into(),
            Kind::NotFound(path) => path.clone(),
        }
    }
    /// Sortable grid columns as `(sort key, header)`.
    fn columns(&self) -> &'static [(&'static str, &'static str)] {
        match self {
            Kind::Orders => &[
                ("id", "ID"),
                ("date", "Purchase Date"),
                ("customer", "Customer"),
                ("total", "Grand Total"),
                ("status", "Status"),
            ],
            Kind::Products => &[
                ("id", "ID"),
                ("name", "Name"),
                ("sku", "SKU"),
                ("price", "Price"),
                ("qty", "Quantity"),
                ("status", "Status"),
            ],
            Kind::Customers => &[
                ("id", "ID"),
                ("name", "Name"),
                ("email", "Email"),
                ("group", "Group"),
                ("since", "Customer Since"),
            ],
            Kind::Reviews => &[
                ("id", "ID"),
                ("date", "Created"),
                ("product", "Product"),
                ("nickname", "Nickname"),
                ("rating", "Rating"),
                ("title", "Summary"),
                ("status", "Status"),
            ],
            Kind::SearchTerms => &[
                ("query", "Search Query"),
                ("results", "Results"),
                ("hits", "Hits"),
            ],
            _ => &[],
        }
    }
    pub fn statuses(&self) -> &'static [&'static str] {
        match self {
            Kind::Orders => &["pending", "processing", "complete", "canceled"],
            Kind::Reviews => &["pending", "approved", "not approved"],
            _ => &[],
        }
    }
    /// Rows per grid page; the wide reviews grid shows fewer.
    fn page_size(&self) -> usize {
        if *self == Kind::Reviews {
            10
        } else {
            20
        }
    }
    fn searchable(&self) -> bool {
        matches!(
            self,
            Kind::Orders | Kind::Products | Kind::Customers | Kind::Reviews
        )
    }
}
#[derive(Clone, Debug, Default, PartialEq)]
pub(super) struct Query {
    pub status: String,
    pub q: String,
    pub from: String,
    pub to: String,
    pub sort: String,
    pub desc: bool,
    pub page: usize,
}
/// A parsed in-site address.
#[derive(Clone, Debug, PartialEq)]
pub(super) struct Loc {
    pub kind: Kind,
    pub query: Query,
}
pub(super) fn at(kind: Kind) -> String {
    Loc {
        kind,
        query: Query::default(),
    }
    .url()
}
/// `None` when the address is not on this site.
pub(super) fn parse(url: &str) -> Option<Loc> {
    let url = url.trim();
    let rest = match url.strip_prefix(ORIGIN) {
        Some(rest) if rest.is_empty() || rest.starts_with(['/', '?', '#']) => rest,
        Some(_) => return None,
        None if url.starts_with('/') && !url.starts_with("//") => url,
        None => return None,
    };
    let rest = rest.split('#').next().unwrap_or("");
    let (path, query) = rest.split_once('?').unwrap_or((rest, ""));
    let segments: Vec<&str> = path.split('/').filter(|s| !s.is_empty()).collect();
    let number = |s: &str| s.parse::<u32>().ok();
    let kind = match segments.as_slice() {
        [] | ["admin"] | ["admin", "dashboard"] => Kind::Dashboard,
        ["admin", "sales", "orders"] => Kind::Orders,
        ["admin", "sales", "orders", id]
            if id.len() <= 12 && id.bytes().all(|b| b.is_ascii_digit()) =>
        {
            Kind::Order((*id).to_owned())
        }
        ["admin", "catalog", "products"] => Kind::Products,
        ["admin", "catalog", "products", id] if number(id).is_some() => {
            Kind::Product(number(id).unwrap_or(0))
        }
        ["admin", "customers"] => Kind::Customers,
        ["admin", "customers", id] if number(id).is_some() => {
            Kind::Customer(number(id).unwrap_or(0))
        }
        ["admin", "marketing", "reviews"] => Kind::Reviews,
        ["admin", "marketing", "reviews", id] if number(id).is_some() => {
            Kind::Review(number(id).unwrap_or(0))
        }
        ["admin", "reports"] => Kind::Reports,
        ["admin", "reports", "bestsellers"] => Kind::Bestsellers,
        ["admin", "reports", "search-terms"] => Kind::SearchTerms,
        _ => Kind::NotFound(format!("/{}", segments.join("/"))),
    };
    let mut parsed = Query::default();
    for pair in query.split('&') {
        let (key, value) = pair.split_once('=').unwrap_or((pair, ""));
        let value = decode(value);
        let value = value.trim();
        match key {
            "q" if kind.searchable() => parsed.q = value.chars().take(80).collect(),
            "status" => {
                let status = value.to_lowercase().replace('_', " ");
                if kind.statuses().contains(&status.as_str()) {
                    parsed.status = status;
                }
            }
            "sort" if kind.columns().iter().any(|c| c.0 == value) => parsed.sort = value.to_owned(),
            "dir" => parsed.desc = value.eq_ignore_ascii_case("desc"),
            "page" if !kind.columns().is_empty() => {
                parsed.page = value.parse().unwrap_or(1).clamp(1, 999)
            }
            "from" if kind == Kind::Bestsellers && valid_date(value) => {
                parsed.from = value.to_owned()
            }
            "to" if kind == Kind::Bestsellers && valid_date(value) => parsed.to = value.to_owned(),
            _ => {}
        }
    }
    if parsed.sort.is_empty() {
        parsed.desc = false;
    }
    Some(Loc {
        kind,
        query: parsed,
    })
}
impl Loc {
    /// The canonical address: fixed parameter order, defaults omitted.
    pub fn url(&self) -> String {
        let q = &self.query;
        let mut pairs: Vec<(&str, String)> = vec![];
        if !q.status.is_empty() {
            pairs.push(("status", q.status.replace(' ', "_")));
        }
        if !q.q.is_empty() {
            pairs.push(("q", encode(&q.q)));
        }
        if !q.from.is_empty() {
            pairs.push(("from", q.from.clone()));
        }
        if !q.to.is_empty() {
            pairs.push(("to", q.to.clone()));
        }
        if !q.sort.is_empty() {
            pairs.push(("sort", q.sort.clone()));
            pairs.push(("dir", if q.desc { "desc" } else { "asc" }.into()));
        }
        if q.page > 1 {
            pairs.push(("page", q.page.to_string()));
        }
        let mut url = format!("{ORIGIN}{}", self.kind.path());
        for (i, (key, value)) in pairs.iter().enumerate() {
            url.push(if i == 0 { '?' } else { '&' });
            url.push_str(key);
            url.push('=');
            url.push_str(value);
        }
        url
    }
}

pub(super) struct Page {
    pub title: String,
    pub root: Node,
}
pub(super) fn render(db: &Db, loc: &Loc, draft: &Draft, flash: Option<&Flash>) -> Page {
    let (title, mut body) = body(db, loc, draft);
    let title = format!("{title} / {SITE}");
    if let Some(flash) = flash {
        let message = if flash.error {
            format!("Error: {}", flash.text)
        } else {
            flash.text.clone()
        };
        body.insert(0, Node::new("alert", message));
    }
    let mut root = Node::new("RootWebArea", title.clone()).with(vec![
        Node::new("banner", "").with(vec![
            link(SITE, at(Kind::Dashboard)),
            text("Signed in as admin"),
        ]),
        Node::new("navigation", "Main menu").with(vec![
            link("Dashboard", at(Kind::Dashboard)),
            link("Sales", at(Kind::Orders)),
            link("Catalog", at(Kind::Products)),
            link("Customers", at(Kind::Customers)),
            link("Marketing", at(Kind::Reviews)),
            link("Reports", at(Kind::Reports)),
        ]),
        Node::new("main", "").with(body),
    ]);
    root.number(&mut 1);
    Page { title, root }
}
fn body(db: &Db, loc: &Loc, draft: &Draft) -> (String, Vec<Node>) {
    let found = match &loc.kind {
        Kind::Dashboard => Some(dashboard(db)),
        Kind::Orders => Some(orders(db, loc, draft)),
        Kind::Order(id) => db.orders.iter().find(|o| &o.id == id).map(|o| order(db, o)),
        Kind::Products => Some(products(db, loc, draft)),
        Kind::Product(id) => db
            .products
            .iter()
            .find(|p| p.id == *id)
            .map(|p| product(db, p, draft)),
        Kind::Customers => Some(customers(db, loc, draft)),
        Kind::Customer(id) => db.customer(*id).map(|c| customer(db, c)),
        Kind::Reviews => Some(reviews(db, loc, draft)),
        Kind::Review(id) => db
            .reviews
            .iter()
            .find(|r| r.id == *id)
            .map(|r| review(db, r, draft)),
        Kind::Reports => Some(reports()),
        Kind::Bestsellers => Some(bestsellers(db, loc, draft)),
        Kind::SearchTerms => Some(search_terms(db, loc)),
        Kind::NotFound(_) => None,
    };
    found.unwrap_or_else(|| {
        (
            "404 Not Found".into(),
            vec![
                heading(1, "404 Not Found"),
                text("The page you requested was not found."),
                link("Go to Dashboard", at(Kind::Dashboard)),
            ],
        )
    })
}

struct Cell {
    text: String,
    /// Numeric sort key; cells without one sort as case-insensitive text.
    num: Option<i64>,
    href: Option<String>,
}
fn plain_cell(text: impl Into<String>) -> Cell {
    Cell {
        text: text.into(),
        num: None,
        href: None,
    }
}
fn number_cell(text: impl Into<String>, num: i64) -> Cell {
    Cell {
        num: Some(num),
        ..plain_cell(text)
    }
}
fn link_cell(text: impl Into<String>, href: String) -> Cell {
    Cell {
        href: Some(href),
        ..plain_cell(text)
    }
}
struct Row {
    lead: Option<Node>,
    cells: Vec<Cell>,
}
fn row(cells: Vec<Cell>) -> Row {
    Row { lead: None, cells }
}
fn field(draft: &Draft, key: &str, current: impl Into<String>) -> String {
    draft.get(key).cloned().unwrap_or_else(|| current.into())
}
fn hit(query: &str, fields: &[&str]) -> bool {
    let query = query.to_lowercase();
    query.is_empty() || fields.iter().any(|f| f.to_lowercase().contains(&query))
}
fn facts(name: &str, lines: Vec<String>) -> Node {
    Node::new("group", name).with(lines.into_iter().map(text).collect())
}
fn table(name: &str, headers: &[&str], rows: Vec<Vec<Node>>) -> Node {
    let header = headers
        .iter()
        .map(|h| Node::new("columnheader", *h))
        .collect();
    let mut lines = vec![Node::new("row", "").with(header)];
    lines.extend(
        rows.into_iter()
            .map(|cells| Node::new("row", "").with(cells)),
    );
    Node::new("table", name).with(lines)
}
fn linked(name: &str, url: String) -> Node {
    cell("").with(vec![link(name, url)])
}
/// Search box, optional status filter, and the buttons that apply them.
fn filters(loc: &Loc, draft: &Draft, out: &mut Vec<Node>) {
    let mut fields = vec![textbox(
        "Search by keyword",
        field(draft, "q", loc.query.q.as_str()),
        "q",
        Some(Op::Search),
    )];
    let statuses = loc.kind.statuses();
    if !statuses.is_empty() {
        let mut options = vec!["All".to_owned()];
        options.extend(statuses.iter().map(|s| label(s)));
        let current = if loc.query.status.is_empty() {
            "All".to_owned()
        } else {
            label(&loc.query.status)
        };
        fields.push(combobox(
            "Status",
            field(draft, "status", current),
            options,
            "status",
        ));
    }
    fields.push(button("Search", Op::Search));
    fields.push(link("Clear Filters", at(loc.kind.clone())));
    out.push(Node::new("form", "Filters").with(fields));
}
/// A sortable, paginated grid. Clicking a header sorts ascending, clicking
/// the active one flips the direction.
fn grid(
    loc: &Loc,
    name: &str,
    lead: Option<&str>,
    mut rows: Vec<Row>,
    default: (&str, bool),
    out: &mut Vec<Node>,
) {
    let columns = loc.kind.columns();
    let (key, desc) = if loc.query.sort.is_empty() {
        default
    } else {
        (loc.query.sort.as_str(), loc.query.desc)
    };
    let index = columns.iter().position(|c| c.0 == key).unwrap_or(0);
    rows.sort_by(|a, b| {
        let (x, y) = (&a.cells[index], &b.cells[index]);
        let order = match (x.num, y.num) {
            (Some(p), Some(q)) => p.cmp(&q),
            _ => x.text.to_lowercase().cmp(&y.text.to_lowercase()),
        };
        if desc {
            order.reverse()
        } else {
            order
        }
    });
    let (total, size) = (rows.len(), loc.kind.page_size());
    let pages = total.div_ceil(size).max(1);
    let page = loc.query.page.clamp(1, pages);
    out.push(text(format!(
        "{total} records found. Page {page} of {pages}. Sorted by {}, {}.",
        columns[index].1,
        if desc { "descending" } else { "ascending" }
    )));
    if total == 0 {
        out.push(text("We couldn't find any records."));
        return;
    }
    let mut header: Vec<Node> = lead
        .map(|l| Node::new("columnheader", l))
        .into_iter()
        .collect();
    for (column, title) in columns {
        let mut next = loc.clone();
        next.query.desc = key == *column && !desc;
        next.query.sort = (*column).to_owned();
        next.query.page = 1;
        header.push(Node {
            act: Act::Nav(next.url()),
            ..Node::new("columnheader", *title)
        });
    }
    let mut lines = vec![Node::new("row", "").with(header)];
    for row in rows.into_iter().skip((page - 1) * size).take(size) {
        let mut cells: Vec<Node> = row
            .lead
            .map(|l| cell("").with(vec![l]))
            .into_iter()
            .collect();
        cells.extend(row.cells.into_iter().map(|c| match c.href {
            Some(href) => linked(&c.text, href),
            None => cell(c.text),
        }));
        lines.push(Node::new("row", "").with(cells));
    }
    out.push(Node::new("table", name).with(lines));
    if pages > 1 {
        let mut turn = vec![];
        for (title, target) in [("Previous page", page - 1), ("Next page", page + 1)] {
            if (1..=pages).contains(&target) {
                let mut next = loc.clone();
                next.query.page = target;
                turn.push(link(title, next.url()));
            }
        }
        out.push(Node::new("navigation", "Pagination").with(turn));
    }
}

fn dashboard(db: &Db) -> (String, Vec<Node>) {
    let live: Vec<&Order> = db
        .orders
        .iter()
        .filter(|o| o.status != "canceled")
        .collect();
    let sales: i64 = live.iter().map(|o| cents(o.total)).sum();
    let average = sales / live.len().max(1) as i64;
    let pending = db.reviews.iter().filter(|r| r.status == "pending").count();
    let mut recent: Vec<&Order> = db.orders.iter().collect();
    recent.sort_by(|a, b| (&b.date, &b.id).cmp(&(&a.date, &a.id)));
    let last = recent
        .iter()
        .take(5)
        .map(|o| {
            vec![
                linked(&o.id, at(Kind::Order(o.id.clone()))),
                cell(db.customer_name(o.customer)),
                cell(o.date.as_str()),
                cell(money(cents(o.total))),
                cell(label(&o.status)),
            ]
        })
        .collect();
    let best = db.bestsellers("", "");
    let best = best.first().map_or("none yet", |b| b.0.as_str());
    let body = vec![
        heading(1, "Dashboard"),
        facts(
            "Store overview",
            vec![
                format!("Lifetime Sales: {}", money(sales)),
                format!("Average Order: {}", money(average)),
                format!("Orders: {}", db.orders.len()),
                format!("Customers: {}", db.customers.len()),
                format!("Products: {}", db.products.len()),
                format!("Pending Reviews: {pending}"),
                format!("Best Seller (all time): {best}"),
            ],
        ),
        heading(2, "Last Orders"),
        table(
            "Last Orders",
            &[
                "Order",
                "Customer",
                "Purchase Date",
                "Grand Total",
                "Status",
            ],
            last,
        ),
    ];
    ("Dashboard".into(), body)
}
fn orders(db: &Db, loc: &Loc, draft: &Draft) -> (String, Vec<Node>) {
    let mut out = vec![heading(1, "Orders")];
    filters(loc, draft, &mut out);
    let rows = db
        .orders
        .iter()
        .filter(|o| loc.query.status.is_empty() || o.status == loc.query.status)
        .filter(|o| {
            let email = db.customer(o.customer).map_or("", |c| c.email.as_str());
            hit(&loc.query.q, &[&o.id, db.customer_name(o.customer), email])
        })
        .map(|o| {
            row(vec![
                link_cell(o.id.as_str(), at(Kind::Order(o.id.clone()))),
                plain_cell(o.date.as_str()),
                plain_cell(db.customer_name(o.customer)),
                number_cell(money(cents(o.total)), cents(o.total)),
                plain_cell(label(&o.status)),
            ])
        })
        .collect();
    grid(loc, "Orders", None, rows, ("id", false), &mut out);
    ("Orders / Sales".into(), out)
}
fn order(db: &Db, order: &Order) -> (String, Vec<Node>) {
    let customer = db.customer(order.customer);
    let mut account = vec![text("Customer Name:")];
    match customer {
        Some(c) => {
            account.push(link(c.name.as_str(), at(Kind::Customer(c.id))));
            account.push(text(format!("Email: {}", c.email)));
            account.push(text(format!("Customer Group: {}", c.group)));
        }
        None => account.push(text("Guest")),
    }
    let mut subtotal = 0;
    let items = order
        .items
        .iter()
        .map(|item| {
            let price = cents(item.price);
            subtotal += price * item.qty;
            let name = db
                .products
                .iter()
                .find(|p| p.sku == item.sku)
                .map_or("(deleted product)", |p| p.name.as_str());
            vec![
                cell(name),
                cell(item.sku.as_str()),
                cell(money(price)),
                cell(item.qty.to_string()),
                cell(money(price * item.qty)),
            ]
        })
        .collect();
    let total = cents(order.total);
    let mut actions = vec![];
    if order.open() && !order.invoiced() {
        actions.push(button("Invoice", Op::InvoiceOrder(order.id.clone())));
    }
    if order.open() && !order.shipped() {
        actions.push(button("Ship", Op::ShipOrder(order.id.clone())));
    }
    if order.status == "pending" {
        actions.push(button("Cancel", Op::CancelOrder(order.id.clone())));
    }
    if actions.is_empty() {
        actions.push(text("No actions are available for this order."));
    }
    let yes_no = |done: bool, yes: &str, no: &str| if done { yes } else { no }.to_owned();
    let body = vec![
        link("Back to Orders", at(Kind::Orders)),
        heading(1, format!("Order #{}", order.id)),
        facts(
            "Order Information",
            vec![
                format!("Order Date: {}", order.date),
                format!("Order Status: {}", label(&order.status)),
                format!(
                    "Invoice: {}",
                    yes_no(order.invoiced(), "Invoiced", "Not invoiced")
                ),
                format!(
                    "Shipment: {}",
                    yes_no(order.shipped(), "Shipped", "Not shipped")
                ),
            ],
        ),
        Node::new("group", "Account Information").with(account),
        heading(2, "Items Ordered"),
        table(
            "Items Ordered",
            &["Product", "SKU", "Price", "Qty", "Row Total"],
            items,
        ),
        facts(
            "Order Totals",
            vec![
                format!("Subtotal: {}", money(subtotal)),
                format!("Shipping & Handling: {}", money((total - subtotal).max(0))),
                format!("Grand Total: {}", money(total)),
            ],
        ),
        Node::new("group", "Order Actions").with(actions),
    ];
    (format!("#{} / Orders / Sales", order.id), body)
}
fn products(db: &Db, loc: &Loc, draft: &Draft) -> (String, Vec<Node>) {
    let mut out = vec![heading(1, "Products")];
    filters(loc, draft, &mut out);
    let rows = db
        .products
        .iter()
        .filter(|p| hit(&loc.query.q, &[&p.name, &p.sku]))
        .map(|p| {
            row(vec![
                number_cell(p.id.to_string(), i64::from(p.id)),
                link_cell(p.name.as_str(), at(Kind::Product(p.id))),
                plain_cell(p.sku.as_str()),
                number_cell(money(cents(p.price)), cents(p.price)),
                number_cell(p.qty.to_string(), p.qty),
                plain_cell(label(&p.status)),
            ])
        })
        .collect();
    grid(loc, "Products", None, rows, ("id", false), &mut out);
    ("Products / Catalog".into(), out)
}
fn product(db: &Db, product: &Product, draft: &Draft) -> (String, Vec<Node>) {
    let save = || Some(Op::SaveProduct(product.id));
    let count = db
        .reviews
        .iter()
        .filter(|r| r.product == product.id)
        .count();
    let mut about = Loc {
        kind: Kind::Reviews,
        query: Query::default(),
    };
    about.query.q = product.name.clone();
    let body = vec![
        link("Back to Products", at(Kind::Products)),
        heading(1, product.name.as_str()),
        Node::new("form", "Product Details").with(vec![
            textbox(
                "Product Name",
                field(draft, "name", product.name.as_str()),
                "name",
                save(),
            ),
            Node {
                disabled: true,
                ..textbox("SKU", product.sku.as_str(), "sku", None)
            },
            textbox(
                "Price",
                field(draft, "price", plain(cents(product.price))),
                "price",
                save(),
            ),
            textbox(
                "Quantity",
                field(draft, "qty", product.qty.to_string()),
                "qty",
                save(),
            ),
            combobox(
                "Status",
                field(draft, "status", label(&product.status)),
                vec!["Enabled".into(), "Disabled".into()],
                "status",
            ),
            button("Save", Op::SaveProduct(product.id)),
        ]),
        text(format!("Customer reviews: {count}")),
        link("View reviews for this product", about.url()),
    ];
    (format!("{} / Products / Catalog", product.name), body)
}
fn customers(db: &Db, loc: &Loc, draft: &Draft) -> (String, Vec<Node>) {
    let mut out = vec![heading(1, "Customers")];
    filters(loc, draft, &mut out);
    let rows = db
        .customers
        .iter()
        .filter(|c| hit(&loc.query.q, &[&c.name, &c.email]))
        .map(|c| {
            row(vec![
                number_cell(c.id.to_string(), i64::from(c.id)),
                link_cell(c.name.as_str(), at(Kind::Customer(c.id))),
                plain_cell(c.email.as_str()),
                plain_cell(c.group.as_str()),
                plain_cell(c.since.as_str()),
            ])
        })
        .collect();
    grid(loc, "Customers", None, rows, ("id", false), &mut out);
    ("Customers".into(), out)
}
fn customer(db: &Db, customer: &Customer) -> (String, Vec<Node>) {
    let placed: Vec<&Order> = db
        .orders
        .iter()
        .filter(|o| o.customer == customer.id)
        .collect();
    let mut lines = vec![
        format!("Email: {}", customer.email),
        format!("Phone: {}", customer.phone),
        format!("Customer Group: {}", customer.group),
        format!("Customer Since: {}", customer.since),
    ];
    if !customer.city.is_empty() {
        lines.push(format!("City: {}", customer.city));
    }
    let mut body = vec![
        link("Back to Customers", at(Kind::Customers)),
        heading(1, customer.name.as_str()),
        facts("Account Information", lines),
        heading(2, "Orders"),
        text(format!("{} orders placed", placed.len())),
    ];
    if !placed.is_empty() {
        let rows = placed
            .iter()
            .map(|o| {
                vec![
                    linked(&o.id, at(Kind::Order(o.id.clone()))),
                    cell(o.date.as_str()),
                    cell(money(cents(o.total))),
                    cell(label(&o.status)),
                ]
            })
            .collect();
        body.push(table(
            "Orders",
            &["ID", "Purchase Date", "Grand Total", "Status"],
            rows,
        ));
    }
    (format!("{} / Customers", customer.name), body)
}
fn reviews(db: &Db, loc: &Loc, draft: &Draft) -> (String, Vec<Node>) {
    let mut out = vec![heading(1, "Reviews")];
    filters(loc, draft, &mut out);
    out.push(Node::new("group", "Mass actions").with(vec![
        combobox(
            "Actions",
            field(draft, "mass", MASS_ACTIONS[0]),
            MASS_ACTIONS.iter().map(|a| (*a).to_owned()).collect(),
            "mass",
        ),
        button("Apply", Op::MassReviews),
    ]));
    let rows = db
        .reviews
        .iter()
        .filter(|r| loc.query.status.is_empty() || r.status == loc.query.status)
        .filter(|r| {
            let product = db.product_name(r.product);
            hit(&loc.query.q, &[product, &r.nickname, &r.title, &r.text])
        })
        .map(|r| {
            let key = format!("sel:{}", r.id);
            Row {
                lead: Some(checkbox(
                    format!("Select review {}", r.id),
                    draft.contains_key(&key),
                    key,
                )),
                cells: vec![
                    number_cell(r.id.to_string(), i64::from(r.id)),
                    plain_cell(r.date.as_str()),
                    plain_cell(db.product_name(r.product)),
                    plain_cell(r.nickname.as_str()),
                    number_cell(r.rating.to_string(), i64::from(r.rating)),
                    link_cell(r.title.as_str(), at(Kind::Review(r.id))),
                    plain_cell(label(&r.status)),
                ],
            }
        })
        .collect();
    grid(
        loc,
        "Reviews",
        Some("Select"),
        rows,
        ("id", false),
        &mut out,
    );
    ("Reviews / Marketing".into(), out)
}
fn review(db: &Db, review: &Review, draft: &Draft) -> (String, Vec<Node>) {
    let body = vec![
        link("Back to Reviews", at(Kind::Reviews)),
        heading(1, "Edit Review"),
        Node::new("group", "Review Details").with(vec![
            text("Product:"),
            link(
                db.product_name(review.product),
                at(Kind::Product(review.product)),
            ),
            text(format!("Author: {}", review.nickname)),
            text(format!("Rating: {} out of 5", review.rating)),
            text(format!("Created: {}", review.date)),
            text(format!("Summary: {}", review.title)),
            text(format!("Review: {}", review.text)),
        ]),
        Node::new("form", "Review").with(vec![
            combobox(
                "Status",
                field(draft, "status", label(&review.status)),
                Kind::Reviews.statuses().iter().map(|s| label(s)).collect(),
                "status",
            ),
            button("Save Review", Op::SaveReview(review.id)),
            button("Delete Review", Op::DeleteReview(review.id)),
        ]),
    ];
    (format!("Review #{} / Reviews / Marketing", review.id), body)
}
fn reports() -> (String, Vec<Node>) {
    let item = |name: &str, kind: Kind, about: &str| {
        Node::new("listitem", "").with(vec![link(name, at(kind)), text(about)])
    };
    let body = vec![
        heading(1, "Reports"),
        Node::new("list", "Available reports").with(vec![
            item(
                "Bestsellers",
                Kind::Bestsellers,
                "Products ranked by quantity ordered in a date range.",
            ),
            item(
                "Search Terms",
                Kind::SearchTerms,
                "What shoppers typed into the storefront search.",
            ),
        ]),
    ];
    ("Reports".into(), body)
}
fn bestsellers(db: &Db, loc: &Loc, draft: &Draft) -> (String, Vec<Node>) {
    let (from, to) = (loc.query.from.as_str(), loc.query.to.as_str());
    let period = match (from.is_empty(), to.is_empty()) {
        (true, true) => "All time".to_owned(),
        (false, true) => format!("From {from}"),
        (true, false) => format!("Until {to}"),
        (false, false) => format!("{from} to {to}"),
    };
    let mut body = vec![
        link("Back to Reports", at(Kind::Reports)),
        heading(1, "Bestsellers Report"),
        Node::new("form", "Report Filter").with(vec![
            textbox("From", field(draft, "from", from), "from", Some(Op::Report)),
            textbox("To", field(draft, "to", to), "to", Some(Op::Report)),
            text("Dates use the format YYYY-MM-DD."),
            button("Show Report", Op::Report),
        ]),
        text(format!(
            "Period: {period}. Counts items in completed orders only."
        )),
    ];
    let rows: Vec<Vec<Node>> = db
        .bestsellers(from, to)
        .into_iter()
        .map(|(name, sku, qty)| vec![cell(name), cell(sku), cell(qty.to_string())])
        .collect();
    if rows.is_empty() {
        body.push(text("We couldn't find any records."));
    } else {
        body.push(table(
            "Bestsellers",
            &["Product", "SKU", "Order Quantity"],
            rows,
        ));
    }
    ("Bestsellers Report / Reports".into(), body)
}
fn search_terms(db: &Db, loc: &Loc) -> (String, Vec<Node>) {
    let mut out = vec![
        link("Back to Reports", at(Kind::Reports)),
        heading(1, "Search Terms Report"),
    ];
    let rows = db
        .search_terms
        .iter()
        .map(|t| {
            row(vec![
                plain_cell(t.query.as_str()),
                number_cell(t.results.to_string(), i64::from(t.results)),
                number_cell(t.hits.to_string(), i64::from(t.hits)),
            ])
        })
        .collect();
    grid(loc, "Search Terms", None, rows, ("hits", true), &mut out);
    ("Search Terms Report / Reports".into(), out)
}
