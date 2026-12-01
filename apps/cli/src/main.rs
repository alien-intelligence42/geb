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
            max_actions: 1000,
            ..Default::default()
        },
    )
    .expect("valid world");
    // The demonstration baseline: rule-based walking plus each level's scripted
    // reference solution. Levels that run code use the local sandbox.
    let sandbox = geb_runner::Sandbox::discover();
    let runtime = tokio::runtime::Runtime::new().expect("async runtime");
    while let Some(action) = game
        .reference_action()
        .or_else(|| geb_agent::decide(&game.observe()))
    {
        let request = ActionRequest {
            observation_seq: game.seq,
            action,
        };
        let result = match game
            .execution_request(&request)
            .expect("valid baseline action")
        {
            Some(execution) => {
                let report = runtime
                    .block_on(sandbox.run(&execution))
                    .unwrap_or_else(|e| {
                        eprintln!("Code sandbox unavailable: {}", e.0);
                        std::process::exit(1);
                    });
                game.step_executed(request, report)
            }
            None => game.step(request),
        }
        .expect("valid baseline action");
        for event in result.events {
            eprintln!("{:03} {} {}", result.seq, event.kind, event.message);
        }
    }
    println!(
        "{}",
        serde_json::to_string_pretty(&geb_eval::evaluate(
            &game.observe(),
            "reference-demonstration-v1",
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
        return Err("Usage: geb-cli import gsm8k|arc12|math|bundle INPUT --output DIRECTORY [--provenance FILE] [--limit COUNT] (default: all tasks; bundle accepts JSON, JSONL or a directory)".into());
    }
    let flag = |key: &str| {
        args.iter()
            .position(|a| a == key)
            .and_then(|i| args.get(i + 1))
            .cloned()
    };
    let output = flag("--output").ok_or("--output is required")?;
    let input = Path::new(&args[1]);
    let limit: usize = flag("--limit")
        .map(|value| value.parse())
        .transpose()?
        .unwrap_or(usize::MAX);
    if limit == 0 {
        return Err("limit must be greater than zero".into());
    }
    let tasks = if args[0] == "bundle" {
        import_bundle(input, limit)?
    } else {
        let meta = flag("--provenance").ok_or("--provenance is required")?;
        let provenance: Provenance =
            serde_json::from_slice(&read_bounded(Path::new(&meta), 16384)?)?;
        match args[0].as_str() {
            "gsm8k" => import_gsm8k(&read_bounded(input, 64 * 1024 * 1024)?, provenance, limit)?,
            "arc12" | "math" => {
                let mut tasks = vec![];
                for path in task_files(input, &["json"])?.into_iter().take(limit) {
                    let bytes = read_bounded(&path, MAX_PAYLOAD)?;
                    let source_path = if input.is_dir() {
                        path.strip_prefix(input)?
                    } else {
                        path.file_name()
                            .map(Path::new)
                            .ok_or("invalid task filename")?
                    };
                    let source_id = source_path
                        .with_extension("")
                        .components()
                        .map(|part| part.as_os_str().to_str().ok_or("invalid task filename"))
                        .collect::<std::result::Result<Vec<_>, _>>()?
                        .join("-");
                    tasks.push(if args[0] == "math" {
                        import_math(&bytes, &source_id, provenance.clone())?
                    } else {
                        import_arc(&bytes, &source_id, provenance.clone())?
                    });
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
