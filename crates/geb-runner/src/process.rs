use crate::*;
use std::{
    path::{Path, PathBuf},
    process::Stdio,
    sync::Arc,
    time::Duration,
};
use tokio::{
    io::{AsyncReadExt, AsyncWriteExt},
    process::Command,
    sync::Semaphore,
};
#[derive(Clone)]
pub struct WorkerClient {
    pub executable: PathBuf,
    permits: Arc<Semaphore>,
    timeout: Duration,
}
impl WorkerClient {
    pub fn new(executable: PathBuf) -> Self {
        Self {
            executable,
            permits: Arc::new(Semaphore::new(4)),
            timeout: Duration::from_secs(3),
        }
    }
    pub fn with_timeout(mut self, timeout: Duration) -> Self {
        self.timeout = timeout;
        self
    }
    pub fn discover() -> Self {
        let path = std::env::var_os("GEB_WORKER_BINARY")
            .map(PathBuf::from)
            .unwrap_or_else(|| {
                std::env::current_exe()
                    .unwrap_or_default()
                    .parent()
                    .unwrap_or(Path::new("."))
                    .join(if cfg!(windows) {
                        "geb-worker.exe"
                    } else {
                        "geb-worker"
                    })
            });
        Self::new(path)
    }
    pub fn ready(&self) -> bool {
        self.executable.is_file()
    }
    pub async fn evaluate(&self, task: &Task, answer: &Value) -> Result<Evaluation> {
        task.validate()?;
        if !task.is_playable() {
            return Err(failure("源任务已收录，但原生执行环境或官方验证器尚未接入"));
        }
        let payload = serde_json::to_vec(&WorkerRequest {
            protocol_version: "1".into(),
            task: task.clone(),
            answer: answer.clone(),
        })
        .map_err(|_| failure("任务编码失败"))?;
        if payload.len() > MAX_PAYLOAD {
            return Err(failure("任务请求超过 2 MiB"));
        }
        let _permit = tokio::time::timeout(Duration::from_secs(5), self.permits.acquire())
            .await
            .map_err(|_| failure("INFRA_ERROR: Worker 队列等待超时"))?
            .map_err(|_| failure("INFRA_ERROR: Worker 已关闭"))?;
        // No shell, arbitrary command, user code, inherited model key or filesystem path from the task.
        let mut child = Command::new(&self.executable)
            .arg("evaluate")
            .env_clear()
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::null())
            .kill_on_drop(true)
            .spawn()
            .map_err(|_| failure("INFRA_ERROR: 无法启动静态 Worker，请先编译 geb-worker"))?;
        let operation = async {
            let mut stdin = child
                .stdin
                .take()
                .ok_or_else(|| failure("INFRA_ERROR: Worker stdin 缺失"))?;
            let mut stdout = child
                .stdout
                .take()
                .ok_or_else(|| failure("INFRA_ERROR: Worker stdout 缺失"))?;
            // Concurrent I/O avoids deadlock if a faulty executable writes before consuming stdin.
            let writer = async {
                stdin
                    .write_all(&payload)
                    .await
                    .map_err(|_| failure("INFRA_ERROR: Worker 请求发送失败"))?;
                drop(stdin);
                Ok::<_, RunnerError>(())
            };
            let reader = async {
                let mut bytes = vec![];
                (&mut stdout)
                    .take(65537)
                    .read_to_end(&mut bytes)
                    .await
                    .map_err(|_| failure("INFRA_ERROR: Worker 响应读取失败"))?;
                if bytes.len() > 65536 {
                    return Err(failure("INFRA_ERROR: Worker 响应过大"));
                }
                Ok::<_, RunnerError>(bytes)
            };
            let (_, bytes) = tokio::try_join!(writer, reader)?;
            if !child
                .wait()
                .await
                .map_err(|_| failure("INFRA_ERROR: Worker 退出异常"))?
                .success()
            {
                return Err(failure("INFRA_ERROR: Worker 拒绝任务或执行失败"));
            }
            let result: Evaluation = serde_json::from_slice(&bytes)
                .map_err(|_| failure("INFRA_ERROR: Worker 返回无效 JSON"))?;
            if result.protocol_version != "1"
                || result.task_id != task.id
                || result.task_sha256 != task.sha256()
                || result.submission_sha256 != digest(serde_json::to_vec(answer).unwrap())
                || result.evaluator_version != EVALUATOR_VERSION
                || result.evaluation_label != "UNVERIFIED"
                || result.total
                    != if task.kind == "arc" {
                        task.public_data["inputs"].as_array().unwrap().len()
                    } else {
                        1
                    }
                || result.passed > result.total
                || result.success != (result.passed == result.total)
            {
                return Err(failure("INFRA_ERROR: Worker 结果与请求不匹配"));
            }
            Ok(result)
        };
        match tokio::time::timeout(self.timeout, operation).await {
            Ok(Ok(result)) => Ok(result),
            outcome => {
                let _ = child.kill().await;
                let _ = child.wait().await;
                match outcome {
                    Ok(Err(e)) => Err(e),
                    _ => Err(failure("INFRA_ERROR: Worker 超时并已回收")),
                }
            }
        }
    }
}
