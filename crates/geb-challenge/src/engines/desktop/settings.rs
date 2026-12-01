//! The settings store: gsettings-style keys, the `gsettings` command and the
//! controls the Settings app binds to them.
use std::collections::BTreeMap;

pub(super) enum Ty {
    Bool,
    U32,
    Int,
    Double,
    Str,
    List,
}
pub(super) const FAVORITES: &str = "org.gnome.shell favorite-apps";
/// Known schema keys with their type and default, as `gsettings get` prints them.
const KEYS: &[(&str, &str, Ty, &str)] = &[
    ("org.gnome.desktop.interface", "color-scheme", Ty::Str, "'default'"),
    ("org.gnome.desktop.interface", "gtk-theme", Ty::Str, "'Yaru'"),
    ("org.gnome.desktop.interface", "text-scaling-factor", Ty::Double, "1.0"),
    ("org.gnome.desktop.interface", "cursor-size", Ty::Int, "24"),
    ("org.gnome.desktop.interface", "show-battery-percentage", Ty::Bool, "false"),
    ("org.gnome.desktop.notifications", "show-banners", Ty::Bool, "true"),
    ("org.gnome.desktop.notifications", "show-in-lock-screen", Ty::Bool, "true"),
    ("org.gnome.desktop.screensaver", "lock-enabled", Ty::Bool, "true"),
    ("org.gnome.desktop.screensaver", "lock-delay", Ty::U32, "uint32 0"),
    ("org.gnome.desktop.session", "idle-delay", Ty::U32, "uint32 300"),
    ("org.gnome.settings-daemon.plugins.power", "idle-dim", Ty::Bool, "true"),
    ("org.gnome.settings-daemon.plugins.power", "sleep-inactive-ac-type", Ty::Str, "'suspend'"),
    ("org.gnome.settings-daemon.plugins.color", "night-light-enabled", Ty::Bool, "false"),
    ("org.gnome.desktop.sound", "event-sounds", Ty::Bool, "true"),
    ("org.gnome.desktop.sound", "allow-volume-above-100-percent", Ty::Bool, "false"),
    ("org.gnome.desktop.a11y.interface", "high-contrast", Ty::Bool, "false"),
    ("org.gnome.desktop.a11y.applications", "screen-reader-enabled", Ty::Bool, "false"),
    ("org.gnome.desktop.a11y.applications", "screen-magnifier-enabled", Ty::Bool, "false"),
    (
        "org.gnome.shell",
        "favorite-apps",
        Ty::List,
        "['org.gnome.Nautilus.desktop', 'org.gnome.Terminal.desktop', 'org.gnome.TextEditor.desktop', 'org.gnome.Settings.desktop']",
    ),
];
/// Machine state the desktop shows but gsettings does not own.
const EXTRA: &[(&str, &str)] = &[
    ("pactl volume", "40%"),
    ("pactl mute", "no"),
    ("rfkill bluetooth", "off"),
];
pub(super) fn defaults() -> BTreeMap<String, String> {
    KEYS.iter()
        .map(|(schema, key, _, default)| (format!("{schema} {key}"), (*default).to_owned()))
        .chain(
            EXTRA
                .iter()
                .map(|(k, v)| ((*k).to_owned(), (*v).to_owned())),
        )
        .collect()
}
fn unquote(raw: &str) -> &str {
    let raw = raw.trim();
    for quote in ['\'', '"'] {
        if raw.len() >= 2 && raw.starts_with(quote) && raw.ends_with(quote) {
            return &raw[1..raw.len() - 1];
        }
    }
    raw
}
pub(super) fn list_items(value: &str) -> Vec<String> {
    let inner = value.trim().trim_start_matches("@as").trim();
    let inner = inner.strip_prefix('[').unwrap_or(inner);
    let inner = inner.strip_suffix(']').unwrap_or(inner);
    inner
        .split(',')
        .map(|item| unquote(item).to_owned())
        .filter(|item| !item.is_empty())
        .collect()
}
pub(super) fn format_list(items: &[String]) -> String {
    if items.is_empty() {
        return "@as []".into();
    }
    let quoted: Vec<String> = items.iter().map(|i| format!("'{i}'")).collect();
    format!("[{}]", quoted.join(", "))
}
fn normalise(ty: &Ty, raw: &str) -> Option<String> {
    let raw = raw.trim();
    Some(match ty {
        Ty::Bool => match raw {
            "true" | "false" => raw.to_owned(),
            _ => return None,
        },
        Ty::U32 => {
            let n: u32 = raw
                .strip_prefix("uint32")
                .unwrap_or(raw)
                .trim()
                .parse()
                .ok()?;
            format!("uint32 {n}")
        }
        Ty::Int => raw.parse::<i64>().ok()?.to_string(),
        Ty::Double => {
            let x: f64 = raw.parse().ok()?;
            if !x.is_finite() {
                return None;
            }
            if x.fract() == 0.0 {
                format!("{x:.1}")
            } else {
                x.to_string()
            }
        }
        Ty::Str => format!("'{}'", unquote(raw)),
        Ty::List => {
            let trimmed = raw.trim_start_matches("@as").trim();
            if !trimmed.starts_with('[') || !trimmed.ends_with(']') {
                return None;
            }
            format_list(&list_items(trimmed))
        }
    })
}
/// Normalise a configured value when the key is a known gsettings key.
pub(super) fn configured(key: &str, raw: &str) -> String {
    KEYS.iter()
        .find(|(schema, name, _, _)| key == format!("{schema} {name}"))
        .and_then(|(_, _, ty, _)| normalise(ty, raw))
        .unwrap_or_else(|| raw.to_owned())
}
/// `gsettings` over the store: `(stdout, stderr, exit code)`.
pub(super) fn gsettings(
    store: &mut BTreeMap<String, String>,
    args: &[String],
) -> (String, String, i32) {
    let fail = |message: String| (String::new(), format!("{message}\n"), 1);
    let usage = || {
        fail(
            "Usage:\n  gsettings COMMAND [ARGS…]\n\nCommands:\n  list-schemas  list-keys SCHEMA  get SCHEMA KEY  set SCHEMA KEY VALUE  reset SCHEMA KEY"
                .into(),
        )
    };
    let Some(command) = args.first().map(String::as_str) else {
        return usage();
    };
    if command == "list-schemas" {
        let mut schemas: Vec<&str> = KEYS.iter().map(|k| k.0).collect();
        schemas.dedup();
        return (schemas.join("\n") + "\n", String::new(), 0);
    }
    if !matches!(command, "list-keys" | "get" | "set" | "reset") {
        return usage();
    }
    let Some(schema) = args.get(1) else {
        return usage();
    };
    let keys: Vec<&(&str, &str, Ty, &str)> = KEYS.iter().filter(|k| k.0 == schema).collect();
    if keys.is_empty() {
        return fail(format!("No such schema “{schema}”"));
    }
    if command == "list-keys" {
        let names: Vec<&str> = keys.iter().map(|k| k.1).collect();
        return (names.join("\n") + "\n", String::new(), 0);
    }
    let Some(key) = args.get(2) else {
        return usage();
    };
    let Some((_, _, ty, default)) = keys.iter().find(|k| k.1 == key) else {
        return fail(format!("No such key “{key}”"));
    };
    let slot = format!("{schema} {key}");
    match command {
        "get" => (
            format!("{}\n", store.get(&slot).map_or(*default, String::as_str)),
            String::new(),
            0,
        ),
        "reset" => {
            store.insert(slot, (*default).to_owned());
            (String::new(), String::new(), 0)
        }
        _ => {
            if args.len() < 4 {
                return usage();
            }
            match normalise(ty, &args[3..].join(" ")) {
                Some(value) => {
                    store.insert(slot, value);
                    (String::new(), String::new(), 0)
                }
                None => fail(format!(
                    "error: the provided value is outside of the valid range or type for key “{key}”"
                )),
            }
        }
    }
}

pub(super) enum Kind {
    /// Stored values for on and off.
    Switch(&'static str, &'static str),
    /// `(label, stored value)` options.
    Combo(&'static [(&'static str, &'static str)]),
    /// Inclusive range; stored as a percentage.
    Slider(i64, i64),
}
pub(super) struct Control {
    pub panel: &'static str,
    pub label: &'static str,
    pub key: &'static str,
    pub kind: Kind,
    /// Hardware that must be present for the control to exist.
    pub needs: Option<&'static str>,
}
pub(super) const PANELS: &[&str] = &[
    "Appearance",
    "Notifications",
    "Privacy & Screen Lock",
    "Power",
    "Sound",
    "Accessibility",
    "Bluetooth",
];
const ON_OFF: Kind = Kind::Switch("true", "false");
const fn control(
    panel: &'static str,
    label: &'static str,
    key: &'static str,
    kind: Kind,
) -> Control {
    Control {
        panel,
        label,
        key,
        kind,
        needs: None,
    }
}
pub(super) const CONTROLS: &[Control] = &[
    control(
        "Appearance",
        "Dark Mode",
        "org.gnome.desktop.interface color-scheme",
        Kind::Switch("'prefer-dark'", "'default'"),
    ),
    control(
        "Appearance",
        "Night Light",
        "org.gnome.settings-daemon.plugins.color night-light-enabled",
        ON_OFF,
    ),
    control(
        "Notifications",
        "Do Not Disturb",
        "org.gnome.desktop.notifications show-banners",
        Kind::Switch("false", "true"),
    ),
    control(
        "Notifications",
        "Lock Screen Notifications",
        "org.gnome.desktop.notifications show-in-lock-screen",
        ON_OFF,
    ),
    control(
        "Privacy & Screen Lock",
        "Blank Screen Delay",
        "org.gnome.desktop.session idle-delay",
        Kind::Combo(&[
            ("1 minute", "uint32 60"),
            ("2 minutes", "uint32 120"),
            ("3 minutes", "uint32 180"),
            ("4 minutes", "uint32 240"),
            ("5 minutes", "uint32 300"),
            ("8 minutes", "uint32 480"),
            ("10 minutes", "uint32 600"),
            ("12 minutes", "uint32 720"),
            ("15 minutes", "uint32 900"),
            ("Never", "uint32 0"),
        ]),
    ),
    control(
        "Privacy & Screen Lock",
        "Automatic Screen Lock",
        "org.gnome.desktop.screensaver lock-enabled",
        ON_OFF,
    ),
    control(
        "Privacy & Screen Lock",
        "Automatic Screen Lock Delay",
        "org.gnome.desktop.screensaver lock-delay",
        Kind::Combo(&[
            ("Screen Turns Off", "uint32 0"),
            ("30 seconds", "uint32 30"),
            ("1 minute", "uint32 60"),
            ("2 minutes", "uint32 120"),
            ("3 minutes", "uint32 180"),
            ("5 minutes", "uint32 300"),
            ("30 minutes", "uint32 1800"),
            ("1 hour", "uint32 3600"),
        ]),
    ),
    control(
        "Power",
        "Dim Screen",
        "org.gnome.settings-daemon.plugins.power idle-dim",
        ON_OFF,
    ),
    control(
        "Power",
        "Automatic Suspend",
        "org.gnome.settings-daemon.plugins.power sleep-inactive-ac-type",
        Kind::Switch("'suspend'", "'nothing'"),
    ),
    Control {
        panel: "Power",
        label: "Show Battery Percentage",
        key: "org.gnome.desktop.interface show-battery-percentage",
        kind: ON_OFF,
        needs: Some("battery"),
    },
    control(
        "Sound",
        "Output Volume",
        "pactl volume",
        Kind::Slider(0, 100),
    ),
    control("Sound", "Mute", "pactl mute", Kind::Switch("yes", "no")),
    control(
        "Sound",
        "Over-Amplification",
        "org.gnome.desktop.sound allow-volume-above-100-percent",
        ON_OFF,
    ),
    control(
        "Sound",
        "Alert Sounds",
        "org.gnome.desktop.sound event-sounds",
        ON_OFF,
    ),
    control(
        "Accessibility",
        "Large Text",
        "org.gnome.desktop.interface text-scaling-factor",
        Kind::Switch("1.25", "1.0"),
    ),
    control(
        "Accessibility",
        "High Contrast",
        "org.gnome.desktop.a11y.interface high-contrast",
        ON_OFF,
    ),
    control(
        "Accessibility",
        "Screen Reader",
        "org.gnome.desktop.a11y.applications screen-reader-enabled",
        ON_OFF,
    ),
    control(
        "Accessibility",
        "Zoom",
        "org.gnome.desktop.a11y.applications screen-magnifier-enabled",
        ON_OFF,
    ),
    control(
        "Accessibility",
        "Cursor Size",
        "org.gnome.desktop.interface cursor-size",
        Kind::Combo(&[
            ("Default", "24"),
            ("Medium", "32"),
            ("Large", "48"),
            ("Larger", "64"),
            ("Largest", "96"),
        ]),
    ),
    Control {
        panel: "Bluetooth",
        label: "Bluetooth",
        key: "rfkill bluetooth",
        kind: Kind::Switch("on", "off"),
        needs: Some("bluetooth"),
    },
];
/// Whether a switch shows as on for the stored value.
pub(super) fn switched_on(control: &Control, value: &str) -> bool {
    match control.kind {
        Kind::Switch(on, _) if control.label == "Large Text" => {
            value.parse::<f64>().is_ok_and(|x| x >= 1.2) || value == on
        }
        Kind::Switch(on, _) => value == on,
        _ => false,
    }
}
/// Display name of a `.desktop` launcher id.
pub(super) fn app_name(desktop_id: &str) -> String {
    match desktop_id {
        "org.gnome.Nautilus.desktop" => "Files".into(),
        "org.gnome.Terminal.desktop" => "Terminal".into(),
        "org.gnome.TextEditor.desktop" => "Text Editor".into(),
        "org.gnome.Settings.desktop" => "Settings".into(),
        other => other.trim_end_matches(".desktop").to_owned(),
    }
}
