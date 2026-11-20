use crate::*;
use std::{
    fs::{self, OpenOptions},
    io::{Read, Write},
    path::Path,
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
