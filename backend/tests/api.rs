#![allow(clippy::unwrap_used)]

use axum::{
    body::Body,
    extract::ConnectInfo,
    http::{header, Method, Request, StatusCode},
};
use http_body_util::BodyExt;
use serde_json::{json, Value};
use sibita::{
    auth,
    build_app, db,
    notifier::Notifier,
    settings::{AppSettings, RuntimeSettings},
    AppState,
};
use std::{net::SocketAddr, sync::Arc};
use tokio::sync::Semaphore;
use tower::ServiceExt;

const INGEST: &str = "ingest-test-key";
const ORIGIN: &str = "https://sibita.test";
const ADMIN_EMAIL: &str = "admin@example.com";
const ADMIN_PASS: &str = "correct-horse-battery-staple";

struct TestEnv {
    app: axum::Router,
    pool: sqlx::SqlitePool,
    admin_cookie: String,
    admin_id: i64,
}

async fn setup() -> TestEnv {
    let pools = db::init_pools("sqlite::memory:").await;
    let sem = Arc::new(Semaphore::new(1));
    let hash = auth::hash_password(Arc::clone(&sem), ADMIN_PASS.into())
        .await
        .unwrap();
    let admin_id = sqlx::query(
        "INSERT INTO users (email, username, password_hash, is_active, is_superadmin, created_at)
         VALUES (?, 'admin', ?, 1, 1, ?)",
    )
    .bind(ADMIN_EMAIL)
    .bind(&hash)
    .bind(auth::unix_now())
    .execute(&pools.write)
    .await
    .unwrap()
    .last_insert_rowid();

    let state = Arc::new(AppState {
        write_db: pools.write.clone(),
        read_db: pools.read.clone(),
        notifier: Notifier::disabled(),
        app_ingest_key: Some(INGEST.into()),
        cookie_secure: false,
        allowed_origins: vec![ORIGIN.into()],
        trust_proxy_headers: false,
        password_hash_limit: sem,
        dummy_password_hash: auth::compute_dummy_hash(),
        settings: RuntimeSettings::new(AppSettings::from_defaults(6, 10)),
    });
    let app = build_app(state).0;
    let admin_cookie = login_cookie(&app, ADMIN_EMAIL, ADMIN_PASS, 10).await;

    TestEnv {
        app,
        pool: pools.write,
        admin_cookie,
        admin_id,
    }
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

fn extract_set_cookie(resp: &axum::response::Response) -> String {
    resp.headers()
        .get(header::SET_COOKIE)
        .unwrap()
        .to_str()
        .unwrap()
        .split(';')
        .next()
        .unwrap()
        .to_string()
}

async fn send(
    app: &axum::Router,
    method: Method,
    uri: &str,
    cookie: Option<&str>,
    origin: Option<&str>,
    body: Option<Value>,
) -> axum::response::Response {
    let mut builder = Request::builder().method(method).uri(uri);
    if let Some(c) = cookie {
        builder = builder.header(header::COOKIE, c);
    }
    if let Some(o) = origin {
        builder = builder.header(header::ORIGIN, o);
    }
    let body = if let Some(json_body) = body {
        builder = builder.header(header::CONTENT_TYPE, "application/json");
        Body::from(json_body.to_string())
    } else {
        Body::empty()
    };
    app.clone()
        .oneshot(req_with_ip(builder.body(body).unwrap(), 1))
        .await
        .unwrap()
}

async fn send_admin(
    app: &axum::Router,
    cookie: &str,
    method: Method,
    uri: &str,
    body: Option<Value>,
) -> axum::response::Response {
    let origin = if method == Method::GET {
        None
    } else {
        Some(ORIGIN)
    };
    send(app, method, uri, Some(cookie), origin, body).await
}

async fn login_cookie(app: &axum::Router, email: &str, password: &str, ip: u8) -> String {
    let req = req_with_ip(
        Request::builder()
            .method(Method::POST)
            .uri("/api/auth/login")
            .header(header::ORIGIN, ORIGIN)
            .header(header::CONTENT_TYPE, "application/json")
            .body(Body::from(
                json!({ "email": email, "password": password }).to_string(),
            ))
            .unwrap(),
        ip,
    );
    let resp = app.clone().oneshot(req).await.unwrap();
    assert_eq!(resp.status(), StatusCode::OK);
    extract_set_cookie(&resp)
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
                .header(header::CONTENT_TYPE, "application/json")
                .header("x-app-key", INGEST)
                .body(Body::from(body.to_string()))
                .unwrap(),
            ip_last_octet,
        ))
        .await
        .unwrap()
}

async fn global_kind_id(env: &TestEnv, key: &str) -> i64 {
    let globals =
        read_json(send_admin(&env.app, &env.admin_cookie, Method::GET, "/api/kinds", None).await)
            .await;
    globals
        .as_array()
        .unwrap()
        .iter()
        .find(|k| k["key"] == key)
        .unwrap()["id"]
        .as_i64()
        .unwrap()
}

async fn status_id(env: &TestEnv, key: &str) -> i64 {
    let rows = read_json(
        send_admin(
            &env.app,
            &env.admin_cookie,
            Method::GET,
            "/api/statuses",
            None,
        )
        .await,
    )
    .await;
    rows.as_array()
        .unwrap()
        .iter()
        .find(|s| s["key"] == key)
        .unwrap()["id"]
        .as_i64()
        .unwrap()
}

#[tokio::test]
async fn ingest_duplicate_is_idempotent_response() {
    let env = setup().await;
    let project_id = sqlx::query("INSERT INTO projects (name) VALUES ('Ingest Test')")
        .execute(&env.pool)
        .await
        .unwrap()
        .last_insert_rowid();
    let kind_id = global_kind_id(&env, "bug").await;
    let status_id = status_id(&env, "new").await;
    sqlx::query("INSERT INTO project_global_kinds (project_id, kind_id) VALUES (?, ?)")
        .bind(project_id)
        .bind(kind_id)
        .execute(&env.pool)
        .await
        .unwrap();
    sqlx::query("INSERT INTO project_statuses (project_id, status_id, weight) VALUES (?, ?, 0)")
        .bind(project_id)
        .bind(status_id)
        .execute(&env.pool)
        .await
        .unwrap();

    let body = json!({
        "project_id": project_id,
        "kind_id": kind_id,
        "name": "Ada Lovelace",
        "email": "ada@example.com",
        "title": "Idempotent ingest",
        "description": "This submission is sent twice.",
        "website": ""
    });
    let first = post_ingest(&env.app, body.clone(), 91).await;
    assert_eq!(first.status(), StatusCode::CREATED);
    assert_eq!(read_json(first).await["stored"], true);

    let second = post_ingest(&env.app, body, 91).await;
    assert_eq!(second.status(), StatusCode::CREATED);
    let second_json = read_json(second).await;
    assert_eq!(second_json["status"], "duplicate");
    assert_eq!(second_json["stored"], false);
}

#[tokio::test]
async fn seeded_global_kinds_have_names_and_keys() {
    let env = setup().await;
    // Unauthenticated request rejected.
    assert_eq!(
        send(&env.app, Method::GET, "/api/kinds", None, None, None)
            .await
            .status(),
        StatusCode::UNAUTHORIZED
    );

    let rows =
        read_json(send_admin(&env.app, &env.admin_cookie, Method::GET, "/api/kinds", None).await)
            .await;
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

    assert_eq!(
        send_admin(
            &env.app,
            &env.admin_cookie,
            Method::POST,
            "/api/kinds",
            Some(json!({ "name": "Bug", "key": "bug_dup" })),
        )
        .await
        .status(),
        StatusCode::CONFLICT
    );
}

#[tokio::test]
async fn unified_statuses_and_dependency_guards() {
    let env = setup().await;
    let bug_id = global_kind_id(&env, "bug").await;
    let new_id = status_id(&env, "new").await;
    let in_prog_id = status_id(&env, "in_progress").await;
    let review_id = status_id(&env, "review").await;
    let done_id = status_id(&env, "done").await;

    // Duplicate weight -> 409 naming conflicting statuses.
    let resp = send_admin(
        &env.app,
        &env.admin_cookie,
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

    // Create FitTrack with local status and ingest ticket.
    let ft = read_json(
        send_admin(
            &env.app,
            &env.admin_cookie,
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
        .await,
    )
    .await;
    let ft_id = ft["id"].as_i64().unwrap();

    assert_eq!(
        post_ingest(
            &env.app,
            json!({ "project_id": ft_id, "kind_id": bug_id, "title": "crash", "description": "crash" }),
            1,
        )
        .await
        .status(),
        StatusCode::CREATED
    );
    // Project owner (admin) can delete an issue regardless of status.
    assert_eq!(
        send_admin(
            &env.app,
            &env.admin_cookie,
            Method::DELETE,
            "/api/tickets/1",
            None
        )
        .await
        .status(),
        StatusCode::NO_CONTENT
    );
}

#[tokio::test]
async fn auth_origin_guards_invitations_disable_and_cross_project_scoping() {
    let env = setup().await;
    let bug_id = global_kind_id(&env, "bug").await;

    // Missing Origin on mutation -> 403 Forbidden.
    assert_eq!(
        send(
            &env.app,
            Method::POST,
            "/api/auth/logout",
            Some(&env.admin_cookie),
            None,
            None,
        )
        .await
        .status(),
        StatusCode::FORBIDDEN
    );

    // Last active superadmin cannot be disabled, demoted, or deleted -> 409.
    assert_eq!(
        send_admin(
            &env.app,
            &env.admin_cookie,
            Method::POST,
            &format!("/api/users/{}/disable", env.admin_id),
            None,
        )
        .await
        .status(),
        StatusCode::CONFLICT
    );
    assert_eq!(
        send_admin(
            &env.app,
            &env.admin_cookie,
            Method::PATCH,
            &format!("/api/users/{}/superadmin", env.admin_id),
            Some(json!({ "is_superadmin": false })),
        )
        .await
        .status(),
        StatusCode::CONFLICT
    );

    // Create two projects (admin becomes owner of both).
    let p1 = read_json(
        send_admin(
            &env.app,
            &env.admin_cookie,
            Method::POST,
            "/api/projects",
            Some(json!({ "name": "Alpha", "global_kind_ids": [bug_id] })),
        )
        .await,
    )
    .await["id"]
        .as_i64()
        .unwrap();
    let p2 = read_json(
        send_admin(
            &env.app,
            &env.admin_cookie,
            Method::POST,
            "/api/projects",
            Some(json!({ "name": "Beta", "global_kind_ids": [bug_id] })),
        )
        .await,
    )
    .await["id"]
        .as_i64()
        .unwrap();

    // Seed 1 ticket in each project.
    assert_eq!(
        post_ingest(
            &env.app,
            json!({ "project_id": p1, "kind_id": bug_id, "title": "alpha bug" }),
            2
        )
        .await
        .status(),
        StatusCode::CREATED
    );
    assert_eq!(
        post_ingest(
            &env.app,
            json!({ "project_id": p2, "kind_id": bug_id, "title": "beta bug" }),
            3
        )
        .await
        .status(),
        StatusCode::CREATED
    );

    // Expired invite does not block re-invite before cleanup tick.
    let created = read_json(
        send_admin(
            &env.app,
            &env.admin_cookie,
            Method::POST,
            &format!("/api/projects/{p1}/invitations"),
            Some(json!({ "email": "alice@example.com", "role": "editor" })),
        )
        .await,
    )
    .await;
    let first_id = created["invitation"]["id"].as_i64().unwrap();
    sqlx::query("UPDATE invitations SET expires_at = 1 WHERE id = ?")
        .bind(first_id)
        .execute(&env.pool)
        .await
        .unwrap();

    let created2 = read_json(
        send_admin(
            &env.app,
            &env.admin_cookie,
            Method::POST,
            &format!("/api/projects/{p1}/invitations"),
            Some(json!({ "email": "alice@example.com", "role": "editor" })),
        )
        .await,
    )
    .await;
    let token = created2["invite_token"].as_str().unwrap().to_string();

    // Branch A accept creates user + editor membership; replay fails.
    assert_eq!(
        send(
            &env.app,
            Method::POST,
            "/api/invitations/accept",
            None,
            Some(ORIGIN),
            Some(json!({ "token": token, "username": "alice", "password": "alice-password-123" })),
        )
        .await
        .status(),
        StatusCode::CREATED
    );
    assert_eq!(
        send(
            &env.app,
            Method::POST,
            "/api/invitations/accept",
            None,
            Some(ORIGIN),
            Some(json!({ "token": token, "username": "alice2", "password": "alice-password-123" })),
        )
        .await
        .status(),
        StatusCode::NOT_FOUND
    );

    // Alice logs in: only sees Alpha tickets, NOT Beta tickets!
    let alice_cookie = login_cookie(&env.app, "alice@example.com", "alice-password-123", 4).await;
    let alice_tickets = read_json(
        send(
            &env.app,
            Method::GET,
            "/api/tickets",
            Some(&alice_cookie),
            None,
            None,
        )
        .await,
    )
    .await;
    assert_eq!(alice_tickets.as_array().unwrap().len(), 1);
    assert_eq!(alice_tickets[0]["project_name"], "Alpha");

    // Directly assign Alice to Beta as viewer; duplicate assignment -> 409; she now sees both projects.
    assert_eq!(
        send_admin(
            &env.app,
            &env.admin_cookie,
            Method::POST,
            &format!("/api/projects/{p2}/members"),
            Some(json!({ "email": "alice@example.com", "role": "viewer" })),
        )
        .await
        .status(),
        StatusCode::CREATED
    );
    assert_eq!(
        send_admin(
            &env.app,
            &env.admin_cookie,
            Method::POST,
            &format!("/api/projects/{p2}/members"),
            Some(json!({ "email": "alice@example.com", "role": "editor" })),
        )
        .await
        .status(),
        StatusCode::CONFLICT
    );
    let alice_tickets_both = read_json(
        send(
            &env.app,
            Method::GET,
            "/api/tickets",
            Some(&alice_cookie),
            None,
            None,
        )
        .await,
    )
    .await;
    assert_eq!(alice_tickets_both.as_array().unwrap().len(), 2);

    // Disable Alice -> mandatorily deletes sessions; re-enabling does NOT revive old cookie!
    let alice_id = read_json(
        send(
            &env.app,
            Method::GET,
            "/api/auth/me",
            Some(&alice_cookie),
            None,
            None,
        )
        .await,
    )
    .await["id"]
        .as_i64()
        .unwrap();
    assert_eq!(
        send_admin(
            &env.app,
            &env.admin_cookie,
            Method::POST,
            &format!("/api/users/{alice_id}/disable"),
            None,
        )
        .await
        .status(),
        StatusCode::NO_CONTENT
    );
    assert_eq!(
        send(
            &env.app,
            Method::GET,
            "/api/auth/me",
            Some(&alice_cookie),
            None,
            None
        )
        .await
        .status(),
        StatusCode::UNAUTHORIZED
    );
    assert_eq!(
        send_admin(
            &env.app,
            &env.admin_cookie,
            Method::POST,
            &format!("/api/users/{alice_id}/enable"),
            None,
        )
        .await
        .status(),
        StatusCode::NO_CONTENT
    );
    assert_eq!(
        send(
            &env.app,
            Method::GET,
            "/api/auth/me",
            Some(&alice_cookie),
            None,
            None
        )
        .await
        .status(),
        StatusCode::UNAUTHORIZED
    );

    // Promote Alice to Owner of Alpha, add a 2nd superadmin so we can test last-active-owner guard!
    assert_eq!(
        send_admin(
            &env.app,
            &env.admin_cookie,
            Method::PATCH,
            &format!("/api/projects/{p1}/members/{alice_id}"),
            Some(json!({ "role": "owner" })),
        )
        .await
        .status(),
        StatusCode::NO_CONTENT
    );
    assert_eq!(
        send_admin(
            &env.app,
            &env.admin_cookie,
            Method::PATCH,
            &format!("/api/users/{alice_id}/superadmin"),
            Some(json!({ "is_superadmin": true })),
        )
        .await
        .status(),
        StatusCode::NO_CONTENT
    );
    // Admin is still the ONLY active owner of Beta -> cannot disable OR delete admin!
    assert_eq!(
        send_admin(
            &env.app,
            &env.admin_cookie,
            Method::POST,
            &format!("/api/users/{}/disable", env.admin_id),
            None,
        )
        .await
        .status(),
        StatusCode::CONFLICT
    );
    assert_eq!(
        send_admin(
            &env.app,
            &env.admin_cookie,
            Method::DELETE,
            &format!("/api/users/{}", env.admin_id),
            None,
        )
        .await
        .status(),
        StatusCode::CONFLICT
    );

    // Superadmin (Alice) who is NOT owner/editor of Beta cannot create a ticket via POST /api/tickets -> 403.
    let alice_cookie_2 = login_cookie(&env.app, "alice@example.com", "alice-password-123", 5).await;
    assert_eq!(
        send_admin(
            &env.app,
            &alice_cookie_2,
            Method::POST,
            "/api/tickets",
            Some(json!({ "project_id": p2, "kind_id": bug_id, "title": "blocked" })),
        )
        .await
        .status(),
        StatusCode::FORBIDDEN
    );
    // Owner of Alpha CAN create a ticket directly; name & email default to the signed-in user.
    let created_ticket = read_json(
        send_admin(
            &env.app,
            &alice_cookie_2,
            Method::POST,
            "/api/tickets",
            Some(json!({ "project_id": p1, "kind_id": bug_id, "title": "allowed" })),
        )
        .await,
    )
    .await;
    assert_eq!(created_ticket["name"], "alice");
    assert_eq!(created_ticket["email"], "alice@example.com");

    // Denied audit events persisted AFTER rollback!
    let audit =
        read_json(send_admin(&env.app, &env.admin_cookie, Method::GET, "/api/audit", None).await)
            .await;
    assert!(audit
        .as_array()
        .unwrap()
        .iter()
        .any(|e| e["action"] == "user.disable" && e["outcome"] == "denied"));
}

#[tokio::test]
async fn global_and_project_integrations_support_inheritance() {
    let env = setup().await;
    let project_id = sqlx::query("INSERT INTO projects (name) VALUES ('Integration Project')")
        .execute(&env.pool)
        .await
        .unwrap()
        .last_insert_rowid();
    sqlx::query("INSERT INTO project_members (project_id, user_id, role) VALUES (?, ?, 'owner')")
        .bind(project_id)
        .bind(env.admin_id)
        .execute(&env.pool)
        .await
        .unwrap();

    let global = send_admin(
        &env.app,
        &env.admin_cookie,
        Method::PUT,
        "/api/integrations/slack",
        Some(json!({
            "enabled": true,
            "mode": "inherit",
            "config": { "webhook_url": "https://hooks.slack.test/services/test" }
        })),
    )
    .await;
    assert_eq!(global.status(), StatusCode::NO_CONTENT);

    let project = send_admin(
        &env.app,
        &env.admin_cookie,
        Method::PUT,
        &format!("/api/projects/{project_id}/integrations/slack"),
        Some(json!({
            "enabled": true,
            "mode": "override",
            "config": { "webhook_url": "https://hooks.slack.test/services/project" }
        })),
    )
    .await;
    assert_eq!(project.status(), StatusCode::NO_CONTENT);

    let list = send_admin(
        &env.app,
        &env.admin_cookie,
        Method::GET,
        &format!("/api/projects/{project_id}/integrations"),
        None,
    )
    .await;
    assert_eq!(list.status(), StatusCode::OK);
    let data = read_json(list).await;
    let slack = data
        .as_array()
        .unwrap()
        .iter()
        .find(|item| item["provider"] == "slack")
        .unwrap();
    assert_eq!(slack["mode"], "override");
    assert_eq!(slack["enabled"], true);
    assert_eq!(
        slack["config"]["webhook_url"],
        "https://hooks.slack.test/services/project"
    );
}

#[tokio::test]
async fn sqlite_foreign_keys_and_session_query_plan() {
    let db_path = std::env::temp_dir().join(format!("sibita_fk_qp_{}.db", std::process::id()));
    let db_url = format!("sqlite:{}?mode=rwc", db_path.display());
    let pools = db::init_pools(&db_url).await;

    let (w_fk,): (i64,) = sqlx::query_as("PRAGMA foreign_keys")
        .fetch_one(&pools.write)
        .await
        .unwrap();
    assert_eq!(w_fk, 1, "writer must enforce PRAGMA foreign_keys=ON");

    // Acquire multiple reader connections concurrently to confirm every reader enforces foreign_keys=ON.
    let mut r_conns = Vec::new();
    for _ in 0..2 {
        r_conns.push(pools.read.acquire().await.unwrap());
    }
    for conn in &mut r_conns {
        let (r_fk,): (i64,) = sqlx::query_as("PRAGMA foreign_keys")
            .fetch_one(&mut **conn)
            .await
            .unwrap();
        assert_eq!(r_fk, 1, "reader must enforce PRAGMA foreign_keys=ON");
    }
    drop(r_conns);

    let plan: Vec<(i64, i64, i64, String)> = sqlx::query_as(
        "EXPLAIN QUERY PLAN
         SELECT u.id, u.email, u.username, u.is_active, u.is_superadmin
         FROM sessions s
         JOIN users u ON u.id = s.user_id
         WHERE s.token_hash = 'abc' AND s.expires_at > 0",
    )
    .fetch_all(&pools.read)
    .await
    .unwrap();
    let details: Vec<&str> = plan.iter().map(|r| r.3.as_str()).collect();
    assert!(
        details
            .iter()
            .all(|line| !line.contains("SCAN") && line.contains("SEARCH")),
        "expected pure index SEARCH plan for session lookup, got: {details:?}"
    );

    pools.read.close().await;
    pools.write.close().await;
    let _ = std::fs::remove_file(&db_path);
    let _ = std::fs::remove_file(format!("{}-wal", db_path.display()));
    let _ = std::fs::remove_file(format!("{}-shm", db_path.display()));
}

#[tokio::test]
async fn settings_hot_reload_and_validation() {
    let env = setup().await;

    // GET /api/settings returns seeded defaults for superadmin.
    let resp = send_admin(&env.app, &env.admin_cookie, Method::GET, "/api/settings", None).await;
    assert_eq!(resp.status(), StatusCode::OK);
    let initial = read_json(resp).await;
    assert_eq!(initial["ingest_rate_burst_size"], 10);
    assert_eq!(initial["ingest_dedupe_minutes"], 5);

    // Invalid bounds rejected with 400.
    let mut bad = initial.clone();
    bad["ingest_rate_burst_size"] = json!(0);
    let resp = send_admin(
        &env.app,
        &env.admin_cookie,
        Method::PUT,
        "/api/settings",
        Some(bad),
    )
    .await;
    assert_eq!(resp.status(), StatusCode::BAD_REQUEST);

    // Update ingest burst to 1 and verify hot-reload takes effect immediately without restart.
    let mut updated = initial.clone();
    updated["ingest_rate_period_seconds"] = json!(60);
    updated["ingest_rate_burst_size"] = json!(1);
    updated["max_list_limit"] = json!(250);
    let resp = send_admin(
        &env.app,
        &env.admin_cookie,
        Method::PUT,
        "/api/settings",
        Some(updated),
    )
    .await;
    assert_eq!(resp.status(), StatusCode::OK);
    let saved = read_json(resp).await;
    assert_eq!(saved["ingest_rate_burst_size"], 1);
    assert_eq!(saved["max_list_limit"], 250);

    // First honeypot ingest from IP consumes the single burst token; second returns 429.
    let first = post_ingest(
        &env.app,
        json!({"project_id": 1, "kind_id": 1, "website": "bot", "title": "spam"}),
        42,
    )
    .await;
    assert_eq!(first.status(), StatusCode::CREATED);
    let second = post_ingest(
        &env.app,
        json!({"project_id": 1, "kind_id": 1, "website": "bot", "title": "spam"}),
        42,
    )
    .await;
    assert_eq!(second.status(), StatusCode::TOO_MANY_REQUESTS);

    // Non-superadmin cannot read or update global settings.
    let bug_id = global_kind_id(&env, "bug").await;
    let resp = send_admin(
        &env.app,
        &env.admin_cookie,
        Method::POST,
        "/api/projects",
        Some(json!({"name": "SettingsProj", "global_kind_ids": [bug_id]})),
    )
    .await;
    assert_eq!(resp.status(), StatusCode::CREATED);
    let pid = read_json(resp).await["id"].as_i64().unwrap();

    let resp = send_admin(
        &env.app,
        &env.admin_cookie,
        Method::POST,
        &format!("/api/projects/{pid}/invitations"),
        Some(json!({"email": "viewer@example.com", "role": "viewer"})),
    )
    .await;
    let token = read_json(resp).await["invite_token"]
        .as_str()
        .unwrap()
        .to_string();

    let resp = send(
        &env.app,
        Method::POST,
        "/api/invitations/accept",
        None,
        Some(ORIGIN),
        Some(json!({"token": token, "username": "viewer1", "password": "a-very-safe-password"})),
    )
    .await;
    assert_eq!(resp.status(), StatusCode::CREATED);

    let viewer_cookie = login_cookie(&env.app, "viewer@example.com", "a-very-safe-password", 20).await;
    let resp = send(&env.app, Method::GET, "/api/settings", Some(&viewer_cookie), None, None).await;
    assert_eq!(resp.status(), StatusCode::FORBIDDEN);
}

#[tokio::test]
async fn project_cards_paginate_and_aggregate() {
    let env = setup().await;
    let bug_id = global_kind_id(&env, "bug").await;
    let mut created_ids = Vec::new();
    for name in ["AlphaProj", "BetaProj", "GammaProj"] {
        let resp = send_admin(
            &env.app,
            &env.admin_cookie,
            Method::POST,
            "/api/projects",
            Some(json!({ "name": name, "global_kind_ids": [bug_id] })),
        )
        .await;
        assert_eq!(resp.status(), StatusCode::CREATED);
        created_ids.push(read_json(resp).await["id"].as_i64().unwrap());
    }

    // Add 1 ticket (New, High) to GammaProj and verify aggregation + recent_ids ordering.
    let gamma_id = created_ids[2];
    let resp = send_admin(
        &env.app,
        &env.admin_cookie,
        Method::POST,
        "/api/tickets",
        Some(json!({
            "project_id": gamma_id,
            "kind_id": bug_id,
            "status_id": 1,
            "title": "Urgent bug",
            "priority": "high"
        })),
    )
    .await;
    assert_eq!(resp.status(), StatusCode::CREATED);

    let resp = send_admin(
        &env.app,
        &env.admin_cookie,
        Method::GET,
        &format!("/api/projects/cards?limit=2&offset=0&recent_ids={gamma_id}"),
        None,
    )
    .await;
    assert_eq!(resp.status(), StatusCode::OK);
    let page1 = read_json(resp).await;
    assert_eq!(page1["total"], 3);
    assert_eq!(page1["has_more"], true);
    assert_eq!(page1["portfolio"]["total_projects"], 3);
    assert_eq!(page1["portfolio"]["high_priority"], 1);
    assert_eq!(page1["items"][0]["id"], gamma_id);
    assert_eq!(page1["items"][0]["new_count"], 1);
    assert_eq!(page1["items"][0]["open_count"], 1);
    assert_eq!(page1["items"][0]["health"], "high");
    assert_eq!(page1["items"][0]["member_count"], 1);
    assert_eq!(page1["items"][0]["member_samples"][0], "admin");

    let resp = send_admin(
        &env.app,
        &env.admin_cookie,
        Method::GET,
        &format!("/api/projects/cards?limit=2&offset=2&recent_ids={gamma_id}"),
        None,
    )
    .await;
    assert_eq!(resp.status(), StatusCode::OK);
    let page2 = read_json(resp).await;
    assert_eq!(page2["items"].as_array().unwrap().len(), 1);
    assert_eq!(page2["has_more"], false);
}

#[tokio::test]
async fn forgot_and_reset_password_flow() {
    let env = setup().await;

    // 1. Without global SMTP, forgot-password returns 503 uniformly.
    let resp = send(
        &env.app,
        Method::POST,
        "/api/auth/forgot-password",
        None,
        Some(ORIGIN),
        Some(json!({ "email": "nobody@example.com" })),
    )
    .await;
    assert_eq!(resp.status(), StatusCode::SERVICE_UNAVAILABLE);

    // 2. Configure global SMTP (local unroutable port so background send logs a warning without hitting the network).
    let smtp = send_admin(
        &env.app,
        &env.admin_cookie,
        Method::PUT,
        "/api/integrations/email",
        Some(json!({
            "enabled": true,
            "mode": "inherit",
            "config": {
                "smtp_host": "127.0.0.1",
                "smtp_port": 1,
                "tls_mode": "none",
                "from_email": "sibita@example.com"
            }
        })),
    )
    .await;
    assert_eq!(smtp.status(), StatusCode::NO_CONTENT);

    // 3. Unknown and known emails both return uniform 202.
    let unknown = send(
        &env.app,
        Method::POST,
        "/api/auth/forgot-password",
        None,
        Some(ORIGIN),
        Some(json!({ "email": "missing@example.com" })),
    )
    .await;
    assert_eq!(unknown.status(), StatusCode::ACCEPTED);
    let unknown_body = read_json(unknown).await;

    let known = send(
        &env.app,
        Method::POST,
        "/api/auth/forgot-password",
        None,
        Some(ORIGIN),
        Some(json!({ "email": "admin@example.com" })),
    )
    .await;
    assert_eq!(known.status(), StatusCode::ACCEPTED);
    let known_body = read_json(known).await;
    assert_eq!(unknown_body, known_body);

    let (token_count,): (i64,) =
        sqlx::query_as("SELECT COUNT(*) FROM password_reset_tokens WHERE user_id = ?")
            .bind(env.admin_id)
            .fetch_one(&env.pool)
            .await
            .unwrap();
    assert_eq!(token_count, 1);

    // 4. Insert a known raw token hash to exercise reset-password end-to-end.
    let raw_token = "known-reset-token-for-test-0123456789";
    let token_hash = auth::hash_token(raw_token);
    let now = auth::unix_now();
    sqlx::query("DELETE FROM password_reset_tokens WHERE user_id = ?")
        .bind(env.admin_id)
        .execute(&env.pool)
        .await
        .unwrap();
    sqlx::query(
        "INSERT INTO password_reset_tokens (user_id, token_hash, expires_at, created_at)
         VALUES (?, ?, ?, ?)",
    )
    .bind(env.admin_id)
    .bind(&token_hash)
    .bind(now + 3600)
    .bind(now)
    .execute(&env.pool)
    .await
    .unwrap();

    // Short password rejected.
    let short_pw = send(
        &env.app,
        Method::POST,
        "/api/auth/reset-password",
        None,
        Some(ORIGIN),
        Some(json!({ "token": raw_token, "new_password": "short" })),
    )
    .await;
    assert_eq!(short_pw.status(), StatusCode::BAD_REQUEST);

    // Valid reset succeeds and revokes all existing sessions.
    let ok = send(
        &env.app,
        Method::POST,
        "/api/auth/reset-password",
        None,
        Some(ORIGIN),
        Some(json!({ "token": raw_token, "new_password": "a-brand-new-password-123" })),
    )
    .await;
    assert_eq!(ok.status(), StatusCode::NO_CONTENT);

    // Replay of the same token fails.
    let replay = send(
        &env.app,
        Method::POST,
        "/api/auth/reset-password",
        None,
        Some(ORIGIN),
        Some(json!({ "token": raw_token, "new_password": "another-new-password-123" })),
    )
    .await;
    assert_eq!(replay.status(), StatusCode::BAD_REQUEST);

    // Old session cookie is revoked.
    let me = send(
        &env.app,
        Method::GET,
        "/api/auth/me",
        Some(&env.admin_cookie),
        None,
        None,
    )
    .await;
    assert_eq!(me.status(), StatusCode::UNAUTHORIZED);

    // New password logs in cleanly.
    let new_cookie = login_cookie(
        &env.app,
        "admin@example.com",
        "a-brand-new-password-123",
        99,
    )
    .await;
    assert!(!new_cookie.is_empty());

    // Prune removes the used token row.
    db::prune_expired_auth(&env.pool, None).await.unwrap();
    let (remaining,): (i64,) = sqlx::query_as("SELECT COUNT(*) FROM password_reset_tokens")
        .fetch_one(&env.pool)
        .await
        .unwrap();
    assert_eq!(remaining, 0);
}

#[tokio::test]
async fn project_ingest_keys_rotate_and_revoke() {
    let env = setup().await;
    let kind_id = global_kind_id(&env, "bug").await;
    let status_id = status_id(&env, "new").await;
    let mut projects = Vec::new();
    for name in ["Keys A", "Keys B"] {
        let id = sqlx::query("INSERT INTO projects (name) VALUES (?)")
            .bind(name)
            .execute(&env.pool)
            .await
            .unwrap()
            .last_insert_rowid();
        sqlx::query("INSERT INTO project_global_kinds (project_id, kind_id) VALUES (?, ?)")
            .bind(id)
            .bind(kind_id)
            .execute(&env.pool)
            .await
            .unwrap();
        sqlx::query(
            "INSERT INTO project_statuses (project_id, status_id, weight) VALUES (?, ?, 0)",
        )
        .bind(id)
        .bind(status_id)
        .execute(&env.pool)
        .await
        .unwrap();
        projects.push(id);
    }
    let base = format!("/api/projects/{}/ingest-keys", projects[0]);
    let admin = |method: Method, uri: String| {
        let env = &env;
        async move { send_admin(&env.app, &env.admin_cookie, method, &uri, None).await }
    };
    let ingest = |key: String, project_id: i64, ip: u8| {
        let app = env.app.clone();
        async move {
            let body = json!({ "project_id": project_id, "kind_id": kind_id, "title": "hi" });
            let req = Request::builder()
                .method(Method::POST)
                .uri("/ingest")
                .header(header::CONTENT_TYPE, "application/json")
                .header("x-app-key", key)
                .body(Body::from(body.to_string()))
                .unwrap();
            app.oneshot(req_with_ip(req, ip)).await.unwrap().status()
        }
    };

    let anonymous = send(&env.app, Method::GET, &base, None, None, None).await;
    assert_eq!(anonymous.status(), StatusCode::UNAUTHORIZED);

    for expected in [StatusCode::CREATED, StatusCode::CREATED, StatusCode::CONFLICT] {
        assert_eq!(admin(Method::POST, base.clone()).await.status(), expected);
    }
    let keys = read_json(admin(Method::GET, base.clone()).await).await;
    let secret = |i: usize| keys[i]["secret"].as_str().unwrap().to_string();
    let (current, old) = (secret(0), secret(1));
    assert_ne!(current, old);
    assert!(keys[0]["last_used_at"].is_null());

    assert_eq!(ingest(current.clone(), projects[0], 21).await, StatusCode::CREATED);
    assert_eq!(ingest(old.clone(), projects[0], 22).await, StatusCode::CREATED);
    assert_eq!(
        ingest(current.clone(), projects[1], 23).await,
        StatusCode::UNAUTHORIZED
    );
    let used = read_json(admin(Method::GET, base.clone()).await).await;
    assert!(used[0]["last_used_at"].is_string());

    let old_id = keys[1]["id"].as_i64().unwrap();
    let revoked = admin(Method::DELETE, format!("{base}/{old_id}")).await;
    assert_eq!(revoked.status(), StatusCode::NO_CONTENT);
    assert_eq!(ingest(old, projects[0], 24).await, StatusCode::UNAUTHORIZED);
    assert_eq!(ingest(current, projects[0], 25).await, StatusCode::CREATED);
}

#[tokio::test]
async fn ticket_search_and_assignee_filters() {
    let env = setup().await;
    let kind_id = global_kind_id(&env, "bug").await;
    let status_id = status_id(&env, "new").await;
    let project_id = sqlx::query("INSERT INTO projects (name) VALUES ('Search')")
        .execute(&env.pool)
        .await
        .unwrap()
        .last_insert_rowid();
    sqlx::query("INSERT INTO project_members (project_id, user_id, role) VALUES (?, ?, 'owner')")
        .bind(project_id)
        .bind(env.admin_id)
        .execute(&env.pool)
        .await
        .unwrap();
    for (title, assignee) in [
        ("Crash on Launch", Some(env.admin_id)),
        ("100% CPU", None),
        ("Dark mode", None),
    ] {
        sqlx::query(
            "INSERT INTO tickets (project_id, kind_id, status_id, title, assignee_id)
             VALUES (?, ?, ?, ?, ?)",
        )
        .bind(project_id)
        .bind(kind_id)
        .bind(status_id)
        .bind(title)
        .bind(assignee)
        .execute(&env.pool)
        .await
        .unwrap();
    }
    let get = |uri: String| {
        let env = &env;
        async move {
            read_json(send_admin(&env.app, &env.admin_cookie, Method::GET, &uri, None).await).await
        }
    };
    let found = |query: &str| {
        let rows = get(format!("/api/tickets?{query}"));
        async move { rows.await.as_array().unwrap().len() }
    };

    assert_eq!(found("q=launch%20crash").await, 1);
    assert_eq!(found("q=crash%20dark").await, 0);
    assert_eq!(found("q=%25").await, 1);
    assert_eq!(found("q=_").await, 0);
    assert_eq!(found("q=%232").await, 1);
    assert_eq!(found(&format!("assignee_id={}", env.admin_id)).await, 1);
    assert_eq!(get("/api/tickets/counts?q=dark".into()).await["all"], 1);
    let assignees = get(format!("/api/tickets/assignees?project_id={project_id}")).await;
    assert_eq!(assignees[0]["username"], "admin");
}

#[tokio::test]
async fn ticket_pages_cover_every_row_in_each_order() {
    let env = setup().await;
    let kind_id = global_kind_id(&env, "bug").await;
    let open = status_id(&env, "new").await;
    let done = status_id(&env, "done").await;
    let mut projects = Vec::new();
    for name in ["zeta", "Alpha"] {
        let id = sqlx::query("INSERT INTO projects (name) VALUES (?)")
            .bind(name)
            .execute(&env.pool)
            .await
            .unwrap()
            .last_insert_rowid();
        projects.push(id);
    }
    // Priority deliberately runs against ID order.
    for i in 0..11_i64 {
        sqlx::query(
            "INSERT INTO tickets (project_id, kind_id, status_id, title, priority, priority_rank)
             VALUES (?, ?, ?, 't', ?, ?)",
        )
        .bind(projects[(i % 2) as usize])
        .bind(kind_id)
        .bind(if i % 3 == 0 { done } else { open })
        .bind(["low", "high", "normal"][(i % 3) as usize])
        .bind([3, 1, 2][(i % 3) as usize])
        .execute(&env.pool)
        .await
        .unwrap();
    }

    let walk = |query: String| {
        let env = &env;
        async move {
            let mut ids = Vec::new();
            let mut cursor = String::new();
            loop {
                let uri = format!("/api/tickets?{query}&limit=3{cursor}");
                let resp =
                    send_admin(&env.app, &env.admin_cookie, Method::GET, &uri, None).await;
                assert_eq!(resp.status(), StatusCode::OK);
                let next = resp
                    .headers()
                    .get("x-next-cursor")
                    .map(|v| v.to_str().unwrap().to_string());
                let rows = read_json(resp).await;
                ids.extend(rows.as_array().unwrap().iter().map(|t| t["id"].as_i64().unwrap()));
                match next {
                    Some(next) => cursor = format!("&cursor={next}"),
                    None => return ids,
                }
            }
        }
    };

    for sort in ["priority", "newest", "oldest", "project"] {
        let paged = walk(format!("sort={sort}")).await;
        let uri = format!("/api/tickets?sort={sort}");
        let all = read_json(
            send_admin(&env.app, &env.admin_cookie, Method::GET, &uri, None).await,
        )
        .await;
        let expected: Vec<i64> = all
            .as_array()
            .unwrap()
            .iter()
            .map(|t| t["id"].as_i64().unwrap())
            .collect();
        assert_eq!(expected.len(), 11, "{sort}");
        assert_eq!(paged, expected, "{sort}");
    }
    assert_eq!(walk("view=triage&sort=priority".into()).await.len(), 7);

    let bad = send_admin(
        &env.app,
        &env.admin_cookie,
        Method::GET,
        "/api/tickets?cursor=nope",
        None,
    )
    .await;
    assert_eq!(bad.status(), StatusCode::BAD_REQUEST);
}
