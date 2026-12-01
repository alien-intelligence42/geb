//! Runs actor-written Python for the code levels (LiveCodeBench, SWE-bench).
//!
//! The harness executes inside a throwaway work directory with a cleared
//! environment, per-test timeouts and resource limits. On macOS the whole
//! harness additionally runs under `sandbox-exec` with networking denied,
//! writes confined to the work directory and the home directory unreadable
//! apart from the interpreter. This is a process sandbox on the local machine,
//! not the container isolation of the official harnesses.
use crate::{failure, Result, RunnerError};
use serde_json::Value;
use std::{
    path::{Path, PathBuf},
    process::Stdio,
    sync::{
        atomic::{AtomicU64, Ordering},
        Arc,
    },
    time::Duration,
};
use tokio::{
    io::{AsyncReadExt, AsyncWriteExt},
    process::Command,
    sync::Semaphore,
};

const HARNESS: &str = include_str!("harness.py");
const MAX_REQUEST: usize = 1024 * 1024;
const MAX_REPORT: u64 = 512 * 1024;
static COUNTER: AtomicU64 = AtomicU64::new(0);

#[derive(Clone)]
pub struct Sandbox {
    python: Option<PathBuf>,
    /// Interpreter install roots that stay readable under `sandbox-exec`.
    prefixes: Vec<PathBuf>,
    confined: bool,
    permits: Arc<Semaphore>,
}
fn quoted(path: &Path) -> String {
    format!(
        "\"{}\"",
        path.to_string_lossy()
            .replace('\\', "\\\\")
            .replace('"', "\\\"")
    )
}
impl Sandbox {
    /// `GEB_PYTHON`, else the first `python3` on `PATH`. Needs Python 3.8+.
    pub fn discover() -> Self {
        let candidates: Vec<PathBuf> = match std::env::var_os("GEB_PYTHON") {
            Some(path) => vec![PathBuf::from(path)],
            None => std::env::var_os("PATH")
                .map(|paths| {
                    std::env::split_paths(&paths)
                        .map(|dir| dir.join("python3"))
                        .collect()
                })
                .unwrap_or_default(),
        };
        let probe =
            "import sys;assert sys.version_info>=(3,8);print(sys.prefix);print(sys.base_prefix)";
        let mut sandbox = Self {
            python: None,
            prefixes: vec![],
            confined: false,
            permits: Arc::new(Semaphore::new(2)),
        };
        for candidate in candidates {
            let Ok(output) = std::process::Command::new(&candidate)
                .args(["-I", "-c", probe])
                .env_clear()
                .output()
            else {
                continue;
            };
            if !output.status.success() {
                continue;
            }
            sandbox.prefixes = String::from_utf8_lossy(&output.stdout)
                .lines()
                .filter_map(|line| std::fs::canonicalize(line.trim()).ok())
                .collect();
            if let Ok(resolved) = std::fs::canonicalize(&candidate) {
                sandbox
                    .prefixes
                    .extend(resolved.parent().and_then(Path::parent).map(PathBuf::from));
            }
            sandbox.python = Some(candidate);
            break;
        }
        sandbox.confined = sandbox.python.is_some() && sandbox.probe_confinement();
        sandbox
    }
    pub fn ready(&self) -> bool {
        self.python.is_some()
    }
    pub fn isolation(&self) -> &'static str {
        if self.confined {
            "sandbox-exec"
        } else {
            "rlimit"
        }
    }
    fn profile(&self, work: &Path) -> String {
        let mut profile =
            String::from("(version 1)\n(allow default)\n(deny network*)\n(deny file-write*)\n");
        profile += &format!(
            "(allow file-write* (subpath {}) (literal \"/dev/null\") (literal \"/dev/dtracehelper\"))\n",
            quoted(work)
        );
        if let Some(home) = std::env::var_os("HOME").and_then(|h| std::fs::canonicalize(h).ok()) {
            profile += &format!("(deny file-read* (subpath {}))\n", quoted(&home));
            profile += "(allow file-read-metadata)\n";
            for prefix in &self.prefixes {
                profile += &format!("(allow file-read* (subpath {}))\n", quoted(prefix));
            }
            profile += &format!("(allow file-read* (subpath {}))\n", quoted(work));
        }
        profile
    }
    fn probe_confinement(&self) -> bool {
        let wrapper = Path::new("/usr/bin/sandbox-exec");
        if !cfg!(target_os = "macos") || !wrapper.is_file() {
            return false;
        }
        let Ok(work) = Self::work_dir() else {
            return false;
        };
        let ok = std::process::Command::new(wrapper)
            .arg("-p")
            .arg(self.profile(&work))
            .arg(self.python.as_ref().unwrap())
            .args([
                "-I",
                "-c",
                "import json,decimal,subprocess,resource;print('ok')",
            ])
            .env_clear()
            .output()
            .is_ok_and(|o| o.status.success() && o.stdout.starts_with(b"ok"));
        let _ = std::fs::remove_dir_all(&work);
        ok
    }
    fn work_dir() -> std::io::Result<PathBuf> {
        let dir = std::env::temp_dir().join(format!(
            "geb-sandbox-{}-{}",
            std::process::id(),
            COUNTER.fetch_add(1, Ordering::Relaxed)
        ));
        std::fs::create_dir_all(&dir)?;
        std::fs::canonicalize(dir)
    }
    /// Execute one request from a level engine and return the harness report.
    pub async fn run(&self, request: &Value) -> Result<Value> {
        let python = self.python.as_ref().ok_or_else(|| {
            failure("INFRA_ERROR: 未找到 Python 3.8+；请安装 python3 或设置 GEB_PYTHON")
        })?;
        let payload = serde_json::to_vec(request).map_err(|_| failure("执行请求编码失败"))?;
        if payload.len() > MAX_REQUEST {
            return Err(failure("执行请求超过 1 MiB"));
        }
        let tests = request["tests"].as_array().map_or(8, Vec::len).max(1) as u64;
        let limit = request["time_limit_ms"]
            .as_u64()
            .unwrap_or(2000)
            .clamp(200, 10_000);
        // Every test may use its full limit; the harness also needs start-up time.
        let deadline = Duration::from_millis((tests * (limit + 400) + 5_000).min(120_000));
        let _permit = tokio::time::timeout(Duration::from_secs(20), self.permits.acquire())
            .await
            .map_err(|_| failure("INFRA_ERROR: 代码执行队列等待超时"))?
            .map_err(|_| failure("INFRA_ERROR: 代码执行器已关闭"))?;
        let work = Self::work_dir().map_err(|_| failure("INFRA_ERROR: 无法创建执行目录"))?;
        let mut command = if self.confined {
            let mut c = Command::new("/usr/bin/sandbox-exec");
            c.arg("-p").arg(self.profile(&work)).arg(python);
            c
        } else {
            Command::new(python)
        };
        command
            .args(["-I", "-B", "-c", HARNESS])
            .arg(&work)
            .arg(self.isolation())
            .current_dir(&work)
            .env_clear()
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::null())
            .kill_on_drop(true);
        let outcome = async {
            let mut child = command
                .spawn()
                .map_err(|_| failure("INFRA_ERROR: 无法启动代码执行器"))?;
            let mut stdin = child.stdin.take().expect("piped stdin");
            let mut stdout = child.stdout.take().expect("piped stdout");
            let writer = async {
                stdin
                    .write_all(&payload)
                    .await
                    .map_err(|_| failure("INFRA_ERROR: 执行请求发送失败"))?;
                drop(stdin);
                Ok::<_, RunnerError>(())
            };
            let reader = async {
                let mut bytes = vec![];
                (&mut stdout)
                    .take(MAX_REPORT + 1)
                    .read_to_end(&mut bytes)
                    .await
                    .map_err(|_| failure("INFRA_ERROR: 执行报告读取失败"))?;
                Ok::<_, RunnerError>(bytes)
            };
            let exchange = async {
                let (_, bytes) = tokio::try_join!(writer, reader)?;
                let _ = child.wait().await;
                if bytes.len() as u64 > MAX_REPORT {
                    return Err(failure("INFRA_ERROR: 执行报告过大"));
                }
                serde_json::from_slice::<Value>(&bytes)
                    .map_err(|_| failure("INFRA_ERROR: 代码执行器返回了无效报告"))
            };
            match tokio::time::timeout(deadline, exchange).await {
                Ok(result) => result,
                Err(_) => Err(failure("INFRA_ERROR: 代码执行超时并已终止")),
            }
        }
        .await;
        let _ = std::fs::remove_dir_all(&work);
        outcome
    }
}
