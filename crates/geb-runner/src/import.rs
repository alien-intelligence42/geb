use crate::*;
use std::{
    fs::{self, OpenOptions},
    io::{BufRead, BufReader, Read, Write},
    path::{Path, PathBuf},
};
pub fn read_bounded(path: &Path, limit: usize) -> Result<Vec<u8>> {
    let file = fs::File::open(path).map_err(|e| RunnerError(format!("读取文件失败：{e}")))?;
    let mut bytes = vec![];
    file.take((limit + 1) as u64)
        .read_to_end(&mut bytes)
        .map_err(|_| failure("读取失败"))?;
    if bytes.len() > limit {
        return Err(failure("文件超出大小限制"));
    }
    Ok(bytes)
}
pub fn import_gsm8k(bytes: &[u8], provenance: Provenance, limit: usize) -> Result<Vec<Task>> {
    let text = std::str::from_utf8(bytes).map_err(|_| failure("题库必须为 UTF-8"))?;
    let mut tasks = vec![];
    for (index, line) in text
        .lines()
        .enumerate()
        .filter(|(_, l)| !l.trim().is_empty())
        .take(limit)
    {
        let v: Value = serde_json::from_str(line)
            .map_err(|_| failure("GSM8K 需要每行一个 question / answer JSON 对象"))?;
        let question = v["question"]
            .as_str()
            .ok_or_else(|| failure("缺少 question"))?;
        let answer = v["answer"].as_str().ok_or_else(|| failure("缺少 answer"))?;
        let id = format!(
            "gsm8k-{}-{index:05}-{}",
            provenance.split,
            &digest(line)[..8]
        );
        let task = Task {
            id,
            title: format!("GSM8K · {} #{index}", provenance.split),
            pack: "gsm8k".into(),
            upstream_task_id: format!("{}:{index}", provenance.split),
            provenance: provenance.clone(),
            source_sha256: digest(line),
            kind: "gsm8k".into(),
            prompt: question.into(),
            public_data: json!({}),
            expected: json!(answer),
        };
        task.validate()?;
        tasks.push(task);
    }
    if tasks.is_empty() {
        return Err(failure("未导入任何任务"));
    }
    Ok(tasks)
}
pub fn import_arc(bytes: &[u8], source_id: &str, provenance: Provenance) -> Result<Task> {
    let v: Value =
        serde_json::from_slice(bytes).map_err(|_| failure("ARC 需要 train / test JSON"))?;
    let train = v["train"].as_array().ok_or_else(|| failure("缺少 train"))?;
    let test = v["test"].as_array().ok_or_else(|| failure("缺少 test"))?;
    let task=Task{id:format!("arc12-{}-{}-{}",provenance.split,source_id,&digest(bytes)[..8]),pack:"arc12".into(),title:format!("ARC · {source_id}"),upstream_task_id:source_id.into(),provenance,source_sha256:digest(bytes),kind:"arc".into(),prompt:"观察所有示例，为每个测试输入绘制输出。输出尺寸需要自行确定，颜色范围为 0–9。一次提交包含全部测试输出；本地协议采用最多 3 次完整提交，不宣称官方兼容成绩。".into(),public_data:json!({"examples":train,"inputs":test.iter().map(|v|v["input"].clone()).collect::<Vec<_>>()}),expected:json!(test.iter().map(|v|v["output"].clone()).collect::<Vec<_>>())};
    task.validate()?;
    Ok(task)
}
pub fn import_math(bytes: &[u8], source_id: &str, provenance: Provenance) -> Result<Task> {
    let source: Value =
        serde_json::from_slice(bytes).map_err(|_| failure("MATH 需要 problem / solution JSON"))?;
    let prompt = source["problem"]
        .as_str()
        .ok_or_else(|| failure("MATH 缺少 problem"))?;
    let expected = source["solution"]
        .as_str()
        .and_then(extract_math_answer)
        .ok_or_else(|| failure("MATH solution 缺少可提取的最终 boxed 答案"))?;
    let task = Task {
        id: format!(
            "math-{}-{source_id}-{}",
            provenance.split,
            &digest(bytes)[..8]
        ),
        pack: "math".into(),
        title: format!("MATH · {source_id}"),
        upstream_task_id: source_id.into(),
        provenance,
        source_sha256: digest(bytes),
        kind: "math".into(),
        prompt: prompt.into(),
        public_data: json!({}),
        expected: json!(expected),
    };
    task.validate()?;
    Ok(task)
}
/// Import validated task bundles without imposing a hidden dataset-size cap.
/// JSONL is bounded per record, and directory imports are stable by filename.
pub fn import_bundle(input: &Path, limit: usize) -> Result<Vec<Task>> {
    if limit == 0 {
        return Err(failure("导入数量必须大于零"));
    }
    let mut tasks = Vec::new();
    for path in task_files(input, &["json", "jsonl"])? {
        if tasks.len() == limit {
            break;
        }
        if path.extension().is_some_and(|e| e == "jsonl") {
            let mut reader =
                BufReader::new(fs::File::open(&path).map_err(|e| RunnerError(e.to_string()))?);
            loop {
                if tasks.len() == limit {
                    break;
                }
                let mut line = Vec::new();
                let read = (&mut reader)
                    .take((MAX_PAYLOAD + 1) as u64)
                    .read_until(b'\n', &mut line)
                    .map_err(|e| RunnerError(e.to_string()))?;
                if read == 0 {
                    break;
                }
                if line.len() > MAX_PAYLOAD {
                    return Err(failure("JSONL 单条任务超过大小限制"));
                }
                if line.iter().all(u8::is_ascii_whitespace) {
                    continue;
                }
                let task: Task = serde_json::from_slice(&line)
                    .map_err(|_| failure("JSONL 任务不符合 Schema"))?;
                task.validate()?;
                tasks.push(task);
            }
        } else {
            let task: Task = serde_json::from_slice(&read_bounded(&path, MAX_PAYLOAD)?)
                .map_err(|_| failure("任务 JSON 不符合 Schema"))?;
            task.validate()?;
            tasks.push(task);
        }
    }
    if tasks.is_empty() {
        return Err(failure("未导入任何任务"));
    }
    Ok(tasks)
}
/// Enumerate every source file, including subject subdirectories. Directory
/// errors are surfaced, and symlinks are rejected instead of followed in loops.
pub fn task_files(input: &Path, extensions: &[&str]) -> Result<Vec<PathBuf>> {
    let mut pending = vec![input.to_owned()];
    let mut paths = Vec::new();
    while let Some(path) = pending.pop() {
        let file_type = fs::symlink_metadata(&path)
            .map_err(|e| RunnerError(format!("{}: {e}", path.display())))?
            .file_type();
        if file_type.is_symlink() {
            return Err(failure("源任务路径不能为符号链接"));
        }
        if file_type.is_dir() {
            for entry in fs::read_dir(&path).map_err(|e| RunnerError(e.to_string()))? {
                let entry = entry.map_err(|e| RunnerError(e.to_string()))?;
                let child = entry.path();
                let child_type = entry.file_type().map_err(|e| RunnerError(e.to_string()))?;
                if child_type.is_symlink() {
                    return Err(failure("源任务路径不能为符号链接"));
                }
                if child_type.is_dir()
                    || child
                        .extension()
                        .and_then(|e| e.to_str())
                        .is_some_and(|e| extensions.contains(&e))
                {
                    pending.push(child);
                }
            }
        } else if file_type.is_file() {
            paths.push(path);
        } else {
            return Err(failure("源任务必须是普通文件"));
        }
    }
    paths.sort();
    if paths.is_empty() {
        return Err(failure("目录中没有可导入的任务文件"));
    }
    Ok(paths)
}
/// Refuse to replace an existing task with different content. Each file is created atomically.
pub fn save_tasks(tasks: &[Task], directory: &Path) -> Result<usize> {
    for task in tasks {
        task.validate()?;
    }
    fs::create_dir_all(directory).map_err(|e| RunnerError(e.to_string()))?;
    let mut written = 0;
    for task in tasks {
        let path = directory.join(format!("{}.json", task.id));
        let bytes = serde_json::to_vec_pretty(task).map_err(|_| failure("任务编码失败"))?;
        if path.exists() {
            let prior: Task = serde_json::from_slice(&read_bounded(&path, MAX_PAYLOAD)?)
                .map_err(|_| failure("已有任务文件损坏"))?;
            if prior.sha256() != task.sha256() {
                return Err(failure("同名任务内容已变化；请使用新的任务 ID"));
            }
            continue;
        }
        let temp = directory.join(format!(".{}-{}.tmp", task.id, std::process::id()));
        let mut file = OpenOptions::new()
            .write(true)
            .create_new(true)
            .open(&temp)
            .map_err(|e| RunnerError(e.to_string()))?;
        let result = (|| {
            file.write_all(&bytes)?;
            file.sync_all()?;
            fs::hard_link(&temp, &path)
        })();
        let _ = fs::remove_file(&temp);
        result.map_err(|e| RunnerError(format!("保存任务失败：{e}")))?;
        written += 1;
    }
    Ok(written)
}
