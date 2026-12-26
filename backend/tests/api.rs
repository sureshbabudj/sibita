#![allow(clippy::unwrap_used)]

use axum::{
    body::Body,
    extract::ConnectInfo,
    http::{Method, Request, StatusCode},
};
use http_body_util::BodyExt;
use serde_json::{json, Value};
use sibita::{build_app, db, notifier::Notifier, AppState};
use std::{net::SocketAddr, sync::Arc};
use tower::ServiceExt;

const ADMIN: &str = "admin-test-secret";
const INGEST: &str = "ingest-test-key";

async fn test_app() -> (axum::Router, sqlx::SqlitePool) {
    let pool = db::init_db("sqlite::memory:").await;
    let state = Arc::new(AppState {
        db: pool.clone(),
        notifier: Notifier::disabled(),
        admin_secret: ADMIN.into(),
        app_ingest_key: INGEST.into(),
    });
    (build_app(state).0, pool)
}

fn req_with_ip(mut req: Request<Body>, ip_last_octet: u8) -> Request<Body> {
    req.extensions_mut().insert(ConnectInfo(SocketAddr::from((
        [127, 0, 0, ip_last_octet],
        1234,
    ))));
    req
}

async fn read_json(resp: axum::response::Response) -> Value {
    let bytes = resp.into_body().collect().await.unwrap().to_bytes();
    serde_json::from_slice(&bytes).unwrap()
}

async fn send_admin(
    app: &axum::Router,
    method: Method,
    uri: &str,
    body: Option<Value>,
) -> axum::response::Response {
    let mut builder = Request::builder()
        .method(method)
        .uri(uri)
        .header("x-admin-secret", ADMIN);
    let body = if let Some(json_body) = body {
        builder = builder.header("content-type", "application/json");
        Body::from(json_body.to_string())
    } else {
        Body::empty()
    };
    app.clone()
        .oneshot(builder.body(body).unwrap())
        .await
        .unwrap()
}

async fn post_ingest(
    app: &axum::Router,
    body: Value,
    ip_last_octet: u8,
) -> axum::response::Response {
    app.clone()
        .oneshot(req_with_ip(
            Request::builder()
                .method(Method::POST)
                .uri("/ingest")
                .header("content-type", "application/json")
                .header("x-app-key", INGEST)
                .body(Body::from(body.to_string()))
                .unwrap(),
            ip_last_octet,
        ))
        .await
        .unwrap()
}

async fn global_kind_id(app: &axum::Router, key: &str) -> i64 {
    let globals = read_json(send_admin(app, Method::GET, "/api/kinds", None).await).await;
    globals
        .as_array()
        .unwrap()
        .iter()
        .find(|k| k["key"] == key)
        .unwrap()["id"]
        .as_i64()
        .unwrap()
}

async fn status_id(app: &axum::Router, key: &str) -> i64 {
    let rows = read_json(send_admin(app, Method::GET, "/api/statuses", None).await).await;
    rows.as_array()
        .unwrap()
        .iter()
        .find(|s| s["key"] == key)
        .unwrap()["id"]
        .as_i64()
        .unwrap()
}

#[tokio::test]
async fn seeded_global_kinds_have_names_and_keys() {
    let (app, _) = test_app().await;
    let rows = read_json(send_admin(&app, Method::GET, "/api/kinds", None).await).await;
    let pairs: Vec<(&str, &str)> = rows
        .as_array()
        .unwrap()
        .iter()
        .map(|k| (k["name"].as_str().unwrap(), k["key"].as_str().unwrap()))
        .collect();
    assert_eq!(
        pairs,
        vec![
            ("Bug", "bug"),
            ("Feedback", "feedback"),
            ("Feature Request", "feature"),
            ("Improvement", "improvement"),
            ("Question", "question"),
            ("Support", "support"),
            ("Task", "task"),
            ("Waitlist", "waitlist"),
        ]
    );

    // Duplicate name or duplicate key in global scope -> 409.
    assert_eq!(
        send_admin(
            &app,
            Method::POST,
            "/api/kinds",
            Some(json!({ "name": "Bug", "key": "bug_dup" })),
        )
        .await
        .status(),
        StatusCode::CONFLICT
    );
    assert_eq!(
        send_admin(
            &app,
            Method::POST,
            "/api/kinds",
            Some(json!({ "name": "Bug Copy", "key": "bug" })),
        )
        .await
        .status(),
        StatusCode::CONFLICT
    );
}

#[tokio::test]
async fn unified_statuses_global_and_local_with_unique_weights_and_names() {
    let (app, _) = test_app().await;
    let bug_id = global_kind_id(&app, "bug").await;
    let new_id = status_id(&app, "new").await;
    let in_prog_id = status_id(&app, "in_progress").await;
    let review_id = status_id(&app, "review").await;
    let done_id = status_id(&app, "done").await;

    // Duplicate global status name -> 409.
    assert_eq!(
        send_admin(
            &app,
            Method::POST,
            "/api/statuses",
            Some(json!({ "name": "Review", "key": "review_2", "default_weight": 9 })),
        )
        .await
        .status(),
        StatusCode::CONFLICT
    );

    // Duplicate weight on project creation -> 409 with exact message.
    let resp = send_admin(
        &app,
        Method::POST,
        "/api/projects",
        Some(json!({
            "name": "BadProject",
            "global_kind_ids": [bug_id],
            "statuses": [
                { "status_id": new_id, "weight": 0 },
                { "status_id": in_prog_id, "weight": 1 },
                { "status_id": review_id, "weight": 1 }
            ]
        })),
    )
    .await;
    assert_eq!(resp.status(), StatusCode::CONFLICT);
    let err = read_json(resp).await["error"].as_str().unwrap().to_string();
    assert!(err.contains("In Progress"));
    assert!(err.contains("Review"));
    assert!(err.contains("(1)"));

    // Create FitTrack with global + local status atomically (gaps allowed).
    let resp = send_admin(
        &app,
        Method::POST,
        "/api/projects",
        Some(json!({
            "name": "FitTrack",
            "global_kind_ids": [bug_id],
            "statuses": [
                { "status_id": new_id, "weight": 0 },
                { "status_id": done_id, "weight": 30 }
            ],
            "local_statuses": [
                { "name": "QA Check", "key": "qa_check", "weight": 20 }
            ]
        })),
    )
    .await;
    assert_eq!(resp.status(), StatusCode::CREATED);
    let ft = read_json(resp).await;
    let ft_id = ft["id"].as_i64().unwrap();
    let names: Vec<&str> = ft["statuses"]
        .as_array()
        .unwrap()
        .iter()
        .map(|s| s["name"].as_str().unwrap())
        .collect();
    assert_eq!(names, vec!["New", "QA Check", "Done"]);

    // Adding local status with colliding weight against global -> 409.
    assert_eq!(
        send_admin(
            &app,
            Method::POST,
            &format!("/api/projects/{ft_id}/statuses"),
            Some(json!({ "name": "Triage", "key": "triage", "weight": 0 })),
        )
        .await
        .status(),
        StatusCode::CONFLICT
    );

    // Adding local status with same name as enabled global -> 409.
    assert_eq!(
        send_admin(
            &app,
            Method::POST,
            &format!("/api/projects/{ft_id}/statuses"),
            Some(json!({ "name": "Done", "key": "done_local", "weight": 40 })),
        )
        .await
        .status(),
        StatusCode::CONFLICT
    );

    // Adding valid local status -> 201 and appears in swimlanes.
    let created = read_json(
        send_admin(
            &app,
            Method::POST,
            &format!("/api/projects/{ft_id}/statuses"),
            Some(json!({ "name": "Triage", "key": "triage", "weight": 10 })),
        )
        .await,
    )
    .await;
    let triage_id = created["id"].as_i64().unwrap();
    assert_eq!(created["scope"], "project");

    // Ingest ticket, move to Done, rename Done -> Completed (key stays "done"), DELETE still works!
    assert_eq!(
        post_ingest(
            &app,
            json!({ "project_id": ft_id, "kind_id": bug_id, "message": "crash" }),
            1,
        )
        .await
        .status(),
        StatusCode::CREATED
    );
    assert_eq!(
        send_admin(&app, Method::DELETE, "/api/tickets/1", None)
            .await
            .status(),
        StatusCode::CONFLICT
    );
    assert_eq!(
        send_admin(
            &app,
            Method::PATCH,
            &format!("/api/statuses/{done_id}"),
            Some(json!({ "name": "Completed" })),
        )
        .await
        .status(),
        StatusCode::OK
    );
    assert_eq!(
        send_admin(
            &app,
            Method::PATCH,
            "/api/tickets/1",
            Some(json!({ "status_id": done_id })),
        )
        .await
        .status(),
        StatusCode::OK
    );
    assert_eq!(
        send_admin(&app, Method::DELETE, "/api/tickets/1", None)
            .await
            .status(),
        StatusCode::NO_CONTENT
    );

    // Update & delete unused local status -> 200 / 204.
    assert_eq!(
        send_admin(
            &app,
            Method::PATCH,
            &format!("/api/projects/{ft_id}/statuses/{triage_id}"),
            Some(json!({ "name": "Needs Triage", "weight": 15 })),
        )
        .await
        .status(),
        StatusCode::OK
    );
    assert_eq!(
        send_admin(
            &app,
            Method::DELETE,
            &format!("/api/projects/{ft_id}/statuses/{triage_id}"),
            None,
        )
        .await
        .status(),
        StatusCode::NO_CONTENT
    );
}

#[tokio::test]
async fn kind_collision_and_dependency_guards() {
    let (app, _) = test_app().await;
    let bug_id = global_kind_id(&app, "bug").await;
    let feedback_id = global_kind_id(&app, "feedback").await;

    // Isolated project with 1 local kind (name + key) -> 201.
    let resp = send_admin(
        &app,
        Method::POST,
        "/api/projects",
        Some(json!({
            "name": "MealLoop",
            "global_kind_ids": [bug_id],
            "local_kinds": [{ "name": "Recipe Issue", "key": "recipe_issue" }]
        })),
    )
    .await;
    assert_eq!(resp.status(), StatusCode::CREATED);
    let ml_id = read_json(resp).await["id"].as_i64().unwrap();

    // Local kind colliding with enabled global kind -> 409.
    assert_eq!(
        send_admin(
            &app,
            Method::POST,
            &format!("/api/projects/{ml_id}/kinds"),
            Some(json!({ "name": "Bug", "key": "bug_local" })),
        )
        .await
        .status(),
        StatusCode::CONFLICT
    );

    // Valid ticket on feedback after enabling feedback; then cannot detach feedback -> 409.
    assert_eq!(
        send_admin(
            &app,
            Method::PATCH,
            &format!("/api/projects/{ml_id}"),
            Some(json!({ "global_kind_ids": [bug_id, feedback_id] })),
        )
        .await
        .status(),
        StatusCode::OK
    );
    assert_eq!(
        post_ingest(
            &app,
            json!({ "project_id": ml_id, "kind_id": feedback_id, "message": "yum" }),
            2,
        )
        .await
        .status(),
        StatusCode::CREATED
    );
    assert_eq!(
        send_admin(
            &app,
            Method::PATCH,
            &format!("/api/projects/{ml_id}"),
            Some(json!({ "global_kind_ids": [bug_id] })),
        )
        .await
        .status(),
        StatusCode::CONFLICT
    );
}
