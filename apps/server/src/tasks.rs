//! Paginated public catalog. Reference answers stay in the private task store.
use super::{ApiError, ApiResult, App};
use axum::extract::{Path, Query, State};
use axum::Json;
use geb_runner::Catalog;
use serde::Deserialize;
use serde_json::{json, Value};
use std::collections::BTreeMap;

pub(crate) fn load_source_report(data_dir: &std::path::Path) -> Vec<Value> {
    geb_runner::read_bounded(&data_dir.join("benchmark-import-report.json"), 1024 * 1024)
        .ok()
        .and_then(|bytes| serde_json::from_slice::<Value>(&bytes).ok())
        .and_then(|report| report["sources"].as_array().cloned())
        .unwrap_or_default()
}

#[derive(Default, Deserialize)]
pub(crate) struct TaskQuery {
    pack: Option<String>,
    split: Option<String>,
    q: Option<String>,
    offset: Option<usize>,
    limit: Option<usize>,
}

fn page(catalog: &Catalog, query: TaskQuery, worker_ready: bool) -> Result<Value, ApiError> {
    let limit = query.limit.unwrap_or(24);
    if !(1..=100).contains(&limit) {
        return Err(ApiError(422, "每页题目数必须为 1–100".into()));
    }
    let q = query.q.as_deref().unwrap_or("").trim().to_lowercase();
    if q.len() > 500 {
        return Err(ApiError(422, "搜索内容过长".into()));
    }
    let offset = query.offset.unwrap_or(0);
    let pack = query.pack.as_deref().filter(|s| !s.is_empty());
    let split = query.split.as_deref().filter(|s| !s.is_empty());
    let mut splits: BTreeMap<&str, usize> = BTreeMap::new();
    let mut total = 0;
    let mut tasks = Vec::new();
    for task in catalog.tasks.values() {
        if pack.is_some_and(|p| task.pack != p) {
            continue;
        }
        *splits.entry(&task.provenance.split).or_default() += 1;
        if split.is_some_and(|s| task.provenance.split != s) {
            continue;
        }
        if !q.is_empty()
            && ![&task.id, &task.title, &task.prompt, &task.upstream_task_id]
                .iter()
                .any(|text| text.to_lowercase().contains(&q))
        {
            continue;
        }
        if total >= offset && tasks.len() < limit {
            tasks.push(task.summary());
        }
        total += 1;
    }
    Ok(json!({
        "tasks": tasks, "total": total, "catalog_total": catalog.tasks.len(),
        "offset": offset, "limit": limit, "worker_ready": worker_ready,
        "import_errors": catalog.errors.len(),
        "splits": splits.into_iter().map(|(split,count)|json!({"split":split,"count":count})).collect::<Vec<_>>()
    }))
}

pub(crate) async fn list(State(app): State<App>, Query(query): Query<TaskQuery>) -> ApiResult {
    let mut result = page(&app.catalog, query, app.worker.ready())?;
    result["sources"] = json!(app.source_report.as_ref());
    Ok(Json(result))
}

pub(crate) async fn detail(State(app): State<App>, Path(id): Path<String>) -> ApiResult {
    let task = app
        .catalog
        .tasks
        .get(&id)
        .ok_or_else(|| ApiError(404, "题目不存在".into()))?;
    Ok(Json(
        json!({"task":task.summary(),"prompt":task.prompt,"public_data":task.public_data}),
    ))
}

#[cfg(test)]
mod tests {
    use super::*;
    use geb_runner::{Provenance, Task};

    fn catalog() -> Catalog {
        let mut catalog = Catalog::default();
        for i in 0..145 {
            let task = Task {
                id: format!("test-{i:03}"),
                pack: "gsm8k".into(),
                title: format!("Question {i}"),
                upstream_task_id: format!("source-{i}"),
                kind: "gsm8k".into(),
                prompt: if i == 144 {
                    "A unique final question"
                } else {
                    "A public question"
                }
                .into(),
                public_data: json!({}),
                expected: json!("PRIVATE_REFERENCE #### 12"),
                source_sha256: "a".repeat(64),
                provenance: Provenance {
                    source_url: "https://example.org/task".into(),
                    upstream_version: "v1".into(),
                    license: "fixture".into(),
                    license_url: "https://example.org/license".into(),
                    split: if i < 100 { "training" } else { "test" }.into(),
                    origin: "synthetic_fixture".into(),
                },
            };
            catalog.tasks.insert(task.id.clone(), task);
        }
        catalog
    }

    #[test]
    fn pagination_reaches_every_task_without_exposing_references() {
        let catalog = catalog();
        let mut ids = std::collections::BTreeSet::new();
        for offset in (0..145).step_by(24) {
            let result = page(
                &catalog,
                TaskQuery {
                    offset: Some(offset),
                    ..Default::default()
                },
                true,
            )
            .unwrap();
            assert_eq!(result["total"], 145);
            assert_eq!(result["catalog_total"], 145);
            assert!(result["tasks"].as_array().unwrap().len() <= 24);
            assert!(!result.to_string().contains("PRIVATE_REFERENCE"));
            for task in result["tasks"].as_array().unwrap() {
                assert!(ids.insert(task["id"].as_str().unwrap().to_owned()));
                assert!(task.get("expected").is_none());
            }
        }
        assert_eq!(ids.len(), 145);
        let end = page(
            &catalog,
            TaskQuery {
                offset: Some(usize::MAX),
                ..Default::default()
            },
            false,
        )
        .unwrap();
        assert_eq!(end["tasks"], json!([]));
    }

    #[test]
    fn search_filters_before_pagination_and_counts_splits_for_pack() {
        let catalog = catalog();
        let result = page(
            &catalog,
            TaskQuery {
                pack: Some("gsm8k".into()),
                split: Some("test".into()),
                q: Some("UNIQUE FINAL".into()),
                ..Default::default()
            },
            true,
        )
        .unwrap();
        assert_eq!(result["total"], 1);
        assert_eq!(result["tasks"][0]["id"], "test-144");
        assert_eq!(
            result["splits"],
            json!([{"split":"test","count":45},{"split":"training","count":100}])
        );
        let empty = page(
            &catalog,
            TaskQuery {
                pack: Some("math".into()),
                ..Default::default()
            },
            true,
        )
        .unwrap();
        assert_eq!(empty["total"], 0);
        assert_eq!(empty["catalog_total"], 145);
        assert!(page(
            &catalog,
            TaskQuery {
                limit: Some(0),
                ..Default::default()
            },
            true
        )
        .is_err());
        assert!(page(
            &catalog,
            TaskQuery {
                limit: Some(101),
                ..Default::default()
            },
            true
        )
        .is_err());
    }
}
