use geb_runner::{WorkerRequest, MAX_PAYLOAD};
use std::io::{Read, Write};
fn main() {
    if std::env::args().nth(1).as_deref() != Some("evaluate") {
        eprintln!("Usage: geb-worker evaluate < private-request.json");
        std::process::exit(2);
    }
    let result = (|| -> Result<(), String> {
        let mut bytes = vec![];
        std::io::stdin()
            .take((MAX_PAYLOAD + 1) as u64)
            .read_to_end(&mut bytes)
            .map_err(|_| "stdin unavailable")?;
        if bytes.len() > MAX_PAYLOAD {
            return Err("request too large".into());
        }
        let request: WorkerRequest =
            serde_json::from_slice(&bytes).map_err(|_| "invalid request")?;
        let result = geb_runner::evaluate(request).map_err(|_| "evaluation failed")?;
        std::io::stdout()
            .write_all(&serde_json::to_vec(&result).map_err(|_| "encode failed")?)
            .map_err(|_| "stdout unavailable")?;
        Ok(())
    })();
    if let Err(message) = result {
        eprintln!("{message}");
        std::process::exit(1);
    }
}
