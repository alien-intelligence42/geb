use geb_protocol::{ActionRequest, SessionConfig};
fn main() {
    if std::env::args().nth(1).as_deref() == Some("import") {
        if let Err(e) = import_tasks() {
            eprintln!("Import failed: {e}");
            std::process::exit(1);
        }
        return;
    }
    let world = std::env::args().nth(1).unwrap_or("guild".into());
    let mut game = geb_core::Game::new(
        "headless-run".into(),
        SessionConfig {
            actor: "agent".into(),
            world,
            ..Default::default()
        },
    )
    .expect("valid world");
    while let Some(action) = geb_agent::decide(&game.observe()) {
        let result = game
            .step(ActionRequest {
                observation_seq: game.seq,
                action,
            })
            .expect("valid baseline action");
        for event in result.events {
            eprintln!("{:03} {} {}", result.seq, event.kind, event.message);
        }
    }
    println!(
        "{}",
        serde_json::to_string_pretty(&geb_eval::evaluate(
            &game.observe(),
            "builtin-rule-agent-v1",
            &Default::default(),
            0
        ))
        .unwrap()
    );
    if game.status != "FINISHED" {
        std::process::exit(1);
    }
}

fn import_tasks() -> Result<(), Box<dyn std::error::Error>> {
    use geb_runner::*;
    use std::path::Path;
    let args: Vec<String> = std::env::args().skip(2).collect();
    if args.len() < 2 {
        return Err("Usage: geb-cli import gsm8k|arc12|bundle INPUT --output DIRECTORY [--provenance FILE] [--limit 5]".into());
    }
    let flag = |key: &str| {
        args.iter()
            .position(|a| a == key)
            .and_then(|i| args.get(i + 1))
            .cloned()
    };
    let output = flag("--output").ok_or("--output is required")?;
    let input = Path::new(&args[1]);
    let limit: usize = flag("--limit").unwrap_or("10000".into()).parse()?;
    if !(1..=10000).contains(&limit) {
        return Err("limit must be 1..10000".into());
    }
    let tasks = if args[0] == "bundle" {
        let bytes = read_bounded(input, MAX_PAYLOAD)?;
        let task: Task = serde_json::from_slice(&bytes)?;
        task.validate()?;
        vec![task]
    } else {
        let meta = flag("--provenance").ok_or("--provenance is required")?;
        let provenance: Provenance =
            serde_json::from_slice(&read_bounded(Path::new(&meta), 16384)?)?;
        match args[0].as_str() {
            "gsm8k" => import_gsm8k(&read_bounded(input, 64 * 1024 * 1024)?, provenance, limit)?,
            "arc12" => {
                let mut paths = if input.is_dir() {
                    std::fs::read_dir(input)?
                        .filter_map(|f| f.ok().map(|f| f.path()))
                        .filter(|p| p.extension().is_some_and(|e| e == "json"))
                        .collect::<Vec<_>>()
                } else {
                    vec![input.to_owned()]
                };
                paths.sort();
                let mut tasks = vec![];
                for path in paths.into_iter().take(limit) {
                    let bytes = read_bounded(&path, MAX_PAYLOAD)?;
                    tasks.push(import_arc(
                        &bytes,
                        path.file_stem()
                            .and_then(|s| s.to_str())
                            .ok_or("invalid ARC filename")?,
                        provenance.clone(),
                    )?);
                }
                tasks
            }
            _ => return Err("unsupported import format".into()),
        }
    };
    let count = save_tasks(&tasks, Path::new(&output))?;
    println!(
        "Imported {count} new tasks ({} validated). Restart the server to reload the catalog.",
        tasks.len()
    );
    Ok(())
}
