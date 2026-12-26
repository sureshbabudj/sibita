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

async fn global_kind_id(app: &axum::Router, name: &str) -> i64 {
    let globals = read_json(send_admin(app, Method::GET, "/api/kinds", None).await).await;
    globals
        .as_array()
        .unwrap()
        .iter()
        .find(|k| k["name"] == name)
        .unwrap()["id"]
        .as_i64()
        .unwrap()
}

#[tokio::test]
async fn health_returns_ok() {
    let (app, _) = test_app().await;
    let resp = app
        .oneshot(
            Request::builder()
                .uri("/health")
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(resp.status(), StatusCode::OK);
}

#[tokio::test]
async fn selectable_global_kinds_and_min_one_validation() {
    let (app, _) = test_app().await;
    let bug_id = global_kind_id(&app, "bug").await;
    let feedback_id = global_kind_id(&app, "feedback").await;

    // 0 global + 0 local kinds -> 400.
    let resp = send_admin(
        &app,
        Method::POST,
        "/api/apps",
        Some(json!({ "name": "Empty" })),
    )
    .await;
    assert_eq!(resp.status(), StatusCode::BAD_REQUEST);

    // Invalid global kind ID -> 400.
    let resp = send_admin(
        &app,
        Method::POST,
        "/api/apps",
        Some(json!({ "name": "Bad", "global_kind_ids": [9999] })),
    )
    .await;
    assert_eq!(resp.status(), StatusCode::BAD_REQUEST);

    // Create app selecting only 1 global kind (bug) + 0 local kinds -> 201.
    let resp = send_admin(
        &app,
        Method::POST,
        "/api/apps",
        Some(json!({ "name": "FitTrack", "global_kind_ids": [bug_id] })),
    )
    .await;
    assert_eq!(resp.status(), StatusCode::CREATED);
    let fittrack = read_json(resp).await;
    let fittrack_id = fittrack["id"].as_i64().unwrap();
    assert_eq!(fittrack["global_kind_ids"], json!([bug_id]));
    assert_eq!(fittrack["kinds"].as_array().unwrap().len(), 1);

    // Unselected global kind rejected on /ingest; selected accepted.
    assert_eq!(
        post_ingest(
            &app,
            json!({ "app_id": fittrack_id, "kind_id": feedback_id }),
            1,
        )
        .await
        .status(),
        StatusCode::BAD_REQUEST
    );
    assert_eq!(
        post_ingest(
            &app,
            json!({ "app_id": fittrack_id, "kind_id": bug_id, "message": "crash" }),
            2,
        )
        .await
        .status(),
        StatusCode::CREATED
    );

    // Removing the only global kind from FitTrack -> 400.
    let resp = send_admin(
        &app,
        Method::PATCH,
        &format!("/api/apps/{fittrack_id}"),
        Some(json!({ "global_kind_ids": [] })),
    )
    .await;
    assert_eq!(resp.status(), StatusCode::BAD_REQUEST);

    // Deleting global `bug` while it is FitTrack's only kind -> 409.
    assert_eq!(
        send_admin(&app, Method::DELETE, &format!("/api/kinds/{bug_id}"), None)
            .await
            .status(),
        StatusCode::CONFLICT
    );

    // Add a local kind overriding `Bug` (same name); effective list stays 1 row (app wins).
    let resp = send_admin(
        &app,
        Method::POST,
        &format!("/api/apps/{fittrack_id}/kinds"),
        Some(json!({ "name": "Bug" })),
    )
    .await;
    assert_eq!(resp.status(), StatusCode::CREATED);
    let fittrack_bug_id = read_json(resp).await["id"].as_i64().unwrap();

    let effective = read_json(
        send_admin(
            &app,
            Method::GET,
            &format!("/api/apps/{fittrack_id}/kinds?effective=true"),
            None,
        )
        .await,
    )
    .await;
    assert_eq!(effective.as_array().unwrap().len(), 1);
    assert_eq!(effective[0]["id"], fittrack_bug_id);
    assert_eq!(effective[0]["scope"], "app");

    // Clearing global_kind_ids while ticket #1 still uses global `bug_id` -> 409.
    assert_eq!(
        send_admin(
            &app,
            Method::PATCH,
            &format!("/api/apps/{fittrack_id}"),
            Some(json!({ "global_kind_ids": [] })),
        )
        .await
        .status(),
        StatusCode::CONFLICT
    );

    // Deleting ticket #1 while it is still `new` -> 409.
    assert_eq!(
        send_admin(&app, Method::DELETE, "/api/tickets/1", None)
            .await
            .status(),
        StatusCode::CONFLICT
    );

    // Mark ticket #1 done, then deleting it succeeds -> 204, and clearing global_kind_ids succeeds.
    assert_eq!(
        send_admin(
            &app,
            Method::PATCH,
            "/api/tickets/1",
            Some(json!({ "status": "done" })),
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
    assert_eq!(
        send_admin(
            &app,
            Method::PATCH,
            &format!("/api/apps/{fittrack_id}"),
            Some(json!({ "global_kind_ids": [] })),
        )
        .await
        .status(),
        StatusCode::OK
    );

    // Deleting that last remaining local kind -> 400.
    assert_eq!(
        send_admin(
            &app,
            Method::DELETE,
            &format!("/api/apps/{fittrack_id}/kinds/{fittrack_bug_id}"),
            None,
        )
        .await
        .status(),
        StatusCode::BAD_REQUEST
    );

    // Create isolated app atomically with 0 globals and 1 local kind.
    let resp = send_admin(
        &app,
        Method::POST,
        "/api/apps",
        Some(json!({ "name": "MealLoop", "global_kind_ids": [], "local_kinds": ["recipe"] })),
    )
    .await;
    assert_eq!(resp.status(), StatusCode::CREATED);
    let mealloop = read_json(resp).await;
    let mealloop_id = mealloop["id"].as_i64().unwrap();
    let recipe_id = mealloop["kinds"][0]["id"].as_i64().unwrap();
    assert_eq!(mealloop["global_kind_ids"], json!([]));
    assert_eq!(mealloop["kinds"][0]["scope"], "app");

    // Duplicate app name (case-insensitive) -> 409.
    assert_eq!(
        send_admin(
            &app,
            Method::POST,
            "/api/apps",
            Some(json!({ "name": "mealloop", "global_kind_ids": [bug_id] })),
        )
        .await
        .status(),
        StatusCode::CONFLICT
    );

    // Cross-app delete -> 404.
    assert_eq!(
        send_admin(
            &app,
            Method::DELETE,
            &format!("/api/apps/{fittrack_id}/kinds/{recipe_id}"),
            None,
        )
        .await
        .status(),
        StatusCode::NOT_FOUND
    );

    // Empty app delete cascades its local kind -> 204.
    assert_eq!(
        send_admin(
            &app,
            Method::DELETE,
            &format!("/api/apps/{mealloop_id}"),
            None
        )
        .await
        .status(),
        StatusCode::NO_CONTENT
    );
}

#[tokio::test]
async fn ingest_crud_rename_and_prune() {
    let (app, pool) = test_app().await;
    let bug_id = global_kind_id(&app, "bug").await;
    let feedback_id = global_kind_id(&app, "feedback").await;

    let app_id = read_json(
        send_admin(
            &app,
            Method::POST,
            "/api/apps",
            Some(json!({ "name": "FitTrack", "global_kind_ids": [bug_id, feedback_id] })),
        )
        .await,
    )
    .await["id"]
        .as_i64()
        .unwrap();

    // Missing ingest key -> 401.
    let resp = app
        .clone()
        .oneshot(req_with_ip(
            Request::builder()
                .method(Method::POST)
                .uri("/ingest")
                .header("content-type", "application/json")
                .body(Body::from(
                    json!({ "app_id": app_id, "kind_id": bug_id }).to_string(),
                ))
                .unwrap(),
            1,
        ))
        .await
        .unwrap();
    assert_eq!(resp.status(), StatusCode::UNAUTHORIZED);

    // Valid ingest -> 201; duplicate -> 429; honeypot -> silent 201.
    let body = json!({
        "app_id": app_id,
        "kind_id": bug_id,
        "name": "Ada",
        "email": "ada@example.com",
        "message": "Crash on launch"
    });
    assert_eq!(
        post_ingest(&app, body.clone(), 2).await.status(),
        StatusCode::CREATED
    );
    assert_eq!(
        post_ingest(&app, body, 3).await.status(),
        StatusCode::TOO_MANY_REQUESTS
    );
    assert_eq!(
        post_ingest(
            &app,
            json!({ "app_id": app_id, "kind_id": bug_id, "website": "https://spam.example" }),
            4,
        )
        .await
        .status(),
        StatusCode::CREATED
    );

    // Two blank anonymous submissions should not collide globally.
    for octet in [5u8, 6u8] {
        assert_eq!(
            post_ingest(
                &app,
                json!({ "app_id": app_id, "kind_id": feedback_id }),
                octet
            )
            .await
            .status(),
            StatusCode::CREATED
        );
    }

    // Rename app & global kind -> reflected automatically on joined ticket list.
    assert_eq!(
        send_admin(
            &app,
            Method::PATCH,
            &format!("/api/apps/{app_id}"),
            Some(json!({ "name": "FitTrack Pro" })),
        )
        .await
        .status(),
        StatusCode::OK
    );
    assert_eq!(
        send_admin(
            &app,
            Method::PATCH,
            &format!("/api/kinds/{bug_id}"),
            Some(json!({ "name": "crash_report" })),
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
            Some(json!({ "status": "in_progress", "priority": "high" })),
        )
        .await
        .status(),
        StatusCode::OK
    );

    let rows = read_json(
        send_admin(
            &app,
            Method::GET,
            &format!("/api/tickets?app_id={app_id}"),
            None,
        )
        .await,
    )
    .await;
    let arr = rows.as_array().unwrap();
    assert_eq!(arr.len(), 3);
    assert_eq!(arr[0]["app_name"], "FitTrack Pro");
    assert_eq!(arr[0]["kind_name"], "crash_report");
    assert_eq!(arr[0]["priority"], "high");

    // Moving ticket to an app without that kind -> 400.
    let isolated_id = read_json(
        send_admin(
            &app,
            Method::POST,
            "/api/apps",
            Some(json!({ "name": "PrivateApp", "local_kinds": ["custom"] })),
        )
        .await,
    )
    .await["id"]
        .as_i64()
        .unwrap();
    assert_eq!(
        send_admin(
            &app,
            Method::PATCH,
            "/api/tickets/1",
            Some(json!({ "app_id": isolated_id })),
        )
        .await
        .status(),
        StatusCode::BAD_REQUEST
    );

    // Prune & DELETE.
    sqlx::query("UPDATE tickets SET created_at = datetime('now', '-60 days') WHERE id = 2")
        .execute(&pool)
        .await
        .unwrap();
    assert_eq!(db::prune_old_tickets(&pool, 30).await.unwrap(), 1);

    // Deleting ticket #1 while `in_progress` -> 409.
    assert_eq!(
        send_admin(&app, Method::DELETE, "/api/tickets/1", None)
            .await
            .status(),
        StatusCode::CONFLICT
    );

    // Mark ticket #1 done, then DELETE succeeds -> 204; deleting again -> 404.
    assert_eq!(
        send_admin(
            &app,
            Method::PATCH,
            "/api/tickets/1",
            Some(json!({ "status": "done" })),
        )
        .await
        .status(),
        StatusCode::OK
    );
    for expected in [StatusCode::NO_CONTENT, StatusCode::NOT_FOUND] {
        assert_eq!(
            send_admin(&app, Method::DELETE, "/api/tickets/1", None)
                .await
                .status(),
            expected
        );
    }

    // Deleting referenced global kind -> 409.
    assert_eq!(
        send_admin(
            &app,
            Method::DELETE,
            &format!("/api/kinds/{feedback_id}"),
            None
        )
        .await
        .status(),
        StatusCode::CONFLICT
    );

    // Detaching a global kind from an app that still has a ticket using it -> 409.
    assert_eq!(
        send_admin(
            &app,
            Method::PATCH,
            &format!("/api/apps/{app_id}"),
            Some(json!({ "global_kind_ids": [bug_id] })),
        )
        .await
        .status(),
        StatusCode::CONFLICT
    );

    // Same global kind can still be detached from another app with no tickets using it -> 200.
    let other_app_id = read_json(
        send_admin(
            &app,
            Method::POST,
            "/api/apps",
            Some(json!({ "name": "OtherApp", "global_kind_ids": [bug_id, feedback_id] })),
        )
        .await,
    )
    .await["id"]
        .as_i64()
        .unwrap();
    assert_eq!(
        send_admin(
            &app,
            Method::PATCH,
            &format!("/api/apps/{other_app_id}"),
            Some(json!({ "global_kind_ids": [bug_id] })),
        )
        .await
        .status(),
        StatusCode::OK
    );

    // Local kind assigned to a ticket cannot be deleted even when another kind exists -> 409.
    let local_kind_id = read_json(
        send_admin(
            &app,
            Method::POST,
            &format!("/api/apps/{other_app_id}/kinds"),
            Some(json!({ "name": "vip" })),
        )
        .await,
    )
    .await["id"]
        .as_i64()
        .unwrap();
    assert_eq!(
        post_ingest(
            &app,
            json!({ "app_id": other_app_id, "kind_id": local_kind_id, "message": "vip req" }),
            20,
        )
        .await
        .status(),
        StatusCode::CREATED
    );
    assert_eq!(
        send_admin(
            &app,
            Method::DELETE,
            &format!("/api/apps/{other_app_id}/kinds/{local_kind_id}"),
            None,
        )
        .await
        .status(),
        StatusCode::CONFLICT
    );
}
