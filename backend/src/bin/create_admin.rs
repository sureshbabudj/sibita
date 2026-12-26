//! Bootstrap CLI to create the initial superadmin (and make them owner of any existing unowned projects).
//! Usage: `cargo run --bin create_admin -- <email> <username> <password>`

use sibita::{
    audit::{self, AuditEntry, AuditOutcome},
    auth, db,
};
use std::{env, sync::Arc};
use tokio::sync::Semaphore;

fn resolve_db_url() -> String {
    env::var("DATABASE_URL")
        .ok()
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| "sqlite:tickets.db?mode=rwc".into())
}

#[tokio::main(flavor = "current_thread")]
async fn main() -> Result<(), Box<dyn std::error::Error>> {
    dotenvy::from_filename("../.env").ok();
    dotenvy::dotenv().ok();

    let args: Vec<String> = env::args().skip(1).collect();
    if args.len() != 3 {
        return Err("usage: cargo run --bin create_admin -- <email> <username> <password>".into());
    }

    let email = auth::canonical_email(&args[0])?;
    let username = auth::clean_username(&args[1])?;
    auth::validate_password(&args[2])?;

    let db_url = resolve_db_url();
    let pool = db::init_db(&db_url).await;
    let sem = Arc::new(Semaphore::new(1));
    let password_hash = auth::hash_password(sem, args[2].clone()).await?;
    let now = auth::unix_now();

    let mut tx = db::begin_immediate(&pool).await?;
    let user_id = sqlx::query(
        "INSERT INTO users (email, username, password_hash, is_active, is_superadmin, created_at)
         VALUES (?, ?, ?, 1, 1, ?)",
    )
    .bind(&email)
    .bind(&username)
    .bind(&password_hash)
    .bind(now)
    .execute(&mut *tx)
    .await?
    .last_insert_rowid();

    // Ensure any pre-existing projects created before auth get an active owner.
    let unowned: Vec<(i64,)> = sqlx::query_as(
        "SELECT p.id
         FROM projects p
         WHERE NOT EXISTS (
             SELECT 1 FROM project_members pm
             JOIN users u ON u.id = pm.user_id
             WHERE pm.project_id = p.id AND pm.role = 'owner' AND u.is_active = 1
         )",
    )
    .fetch_all(&mut *tx)
    .await?;

    for (project_id,) in &unowned {
        sqlx::query(
            "INSERT INTO project_members (project_id, user_id, role)
             VALUES (?, ?, 'owner')
             ON CONFLICT(project_id, user_id) DO UPDATE SET role = 'owner'",
        )
        .bind(*project_id)
        .bind(user_id)
        .execute(&mut *tx)
        .await?;
    }

    audit::record(
        &mut *tx,
        AuditEntry {
            actor_user_id: None,
            target_user_id: Some(user_id),
            project_id: None,
            action: "user.superadmin.grant",
            outcome: AuditOutcome::Allowed,
            request_id: Some("bootstrap"),
            detail: Some(serde_json::json!({ "source": "create_admin_cli" })),
        },
    )
    .await?;
    tx.commit().await?;
    pool.close().await;

    println!(
        "created superadmin #{user_id} ({email}) and assigned owner on {} existing project(s)",
        unowned.len()
    );
    Ok(())
}
