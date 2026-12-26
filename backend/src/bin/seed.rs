//! Idempotent seed binary: `cargo run --bin seed`
//! Populates 1,000 users, 50 projects (global + local kinds/statuses, varied
//! owner/editor/viewer memberships), and 100 issues per project (5,000 total).

use sibita::{auth, db, models::TicketPriority};
use std::{
    collections::{HashMap, HashSet},
    env,
    sync::Arc,
};
use tokio::sync::Semaphore;

const USER_COUNT: usize = 1_000;
const PROJECT_COUNT: usize = 50;
const TICKETS_PER_PROJECT: usize = 100;
const SEED_PASSWORD: &str = "SeedPass123!";

const FIRST_NAMES: &[&str] = &[
    "ada", "grace", "linus", "margaret", "alan", "barbara", "ken", "radia", "maya", "sam",
    "noah", "priya", "elena", "devon", "hana", "omar", "chloe", "ravi", "tessa", "diego",
    "zara", "felix", "nina", "liam", "amara", "jules", "soren", "leila", "theo", "iris",
    "mateo", "kiran", "ruby", "oscar", "mina", "axel", "nadia", "hugo", "clara", "ezra",
];

const LAST_NAMES: &[&str] = &[
    "lovelace", "hopper", "torvalds", "hamilton", "turing", "liskov", "thompson", "perlman",
    "patel", "rivera", "kim", "nair", "novak", "chen", "sato", "hassan", "brooks", "mehta",
    "graham", "morales", "foster", "krause", "diaz", "okafor", "berger", "lind", "farah",
    "costa", "brennan", "silva", "sharma", "weber", "ortiz", "walsh", "singh", "holmes",
    "reyes", "keller", "barrett", "yamamoto",
];

const PROJECT_PREFIXES: &[&str] = &[
    "Fit", "Meal", "Invoice", "Pulse", "Note", "Clip", "Cloud", "Ledger", "Metric", "Flow",
    "Beacon", "Craft", "Forge", "Harbor", "Kite", "Loom", "Mint", "Nova", "Orbit", "Pilot",
    "Quill", "Relay", "Spark", "Tempo", "Vault",
];

const PROJECT_SUFFIXES: &[&str] = &[
    "Track", "Loop", "Fox", "Desk", "Garden", "Crate", "Dock", "Sync", "Hub", "Board", "Grid",
    "Wave", "Stack", "Lens", "Works", "Scope", "Kit", "Path", "Shift", "Pulse",
];

const NAMED_PROJECTS: &[&str] = &[
    "FitTrack",
    "MealLoop",
    "OneGoodBit",
    "InvoiceFox",
    "PulseDesk",
    "NoteGarden",
    "ClipCrate",
];

const GLOBAL_KIND_KEYS: &[&str] = &[
    "bug",
    "feedback",
    "feature",
    "improvement",
    "question",
    "support",
    "task",
    "waitlist",
];

const LOCAL_KIND_POOL: &[(&str, &str)] = &[
    ("Workout Sync", "workout_sync"),
    ("Wearable", "wearable"),
    ("Recipe Import", "recipe_import"),
    ("Tax Rule", "tax_rule"),
    ("PDF Export", "pdf_export"),
    ("SLA Alert", "sla_alert"),
    ("Webhook", "webhook"),
    ("Markdown", "markdown"),
    ("Transcode", "transcode"),
    ("Captioning", "captioning"),
    ("Billing", "billing"),
    ("Onboarding", "onboarding"),
    ("API Rate Limit", "api_limit"),
    ("Permissions", "permissions"),
];

const GLOBAL_STATUS_KEYS: &[(&str, i64)] = &[
    ("backlog", 0),
    ("new", 10),
    ("in_progress", 20),
    ("review", 30),
    ("done", 40),
    ("rejected", 50),
];

const LOCAL_STATUS_POOL: &[(&str, &str, i64)] = &[
    ("Triage", "triage", 15),
    ("Device QA", "device_qa", 25),
    ("Taste Test", "taste_test", 25),
    ("Editorial", "editorial", 35),
    ("Accounting Check", "accounting_check", 35),
    ("Escalated", "escalated", 15),
    ("Awaiting Reply", "awaiting_reply", 25),
    ("Design Pass", "design_pass", 25),
    ("Queued Render", "queued_render", 25),
    ("QA Watch", "qa_watch", 35),
];

const TOPICS: &[&str] = &[
    "crashes after switching tabs",
    "takes too long to load on cold start",
    "loses unsaved changes on refresh",
    "needs keyboard shortcut support",
    "shows wrong timezone in timestamps",
    "fails to save preferences in dark mode",
    "cuts off long labels on mobile",
    "should allow bulk export as CSV",
    "sends duplicate email notifications",
    "would love a weekly summary digest",
    "returns 404 when opening archived link",
    "search misses partial hyphenated matches",
    "filters reset when navigating back",
    "would like custom default ordering",
    "avatar uploads fail for large PNGs",
    "webhook retry backs off too aggressively",
    "role badge clips inside narrow table cells",
    "empty state button wraps awkwardly",
    "drag preview lags on Safari",
    "date tooltip displays UTC instead of local time",
];

const LABELS_POOL: &[&str] = &[
    "ui",
    "backend",
    "mobile",
    "perf",
    "security",
    "dx",
    "docs",
    "regression",
    "a11y",
    "good-first-issue",
];

/// Small deterministic PRNG to avoid adding a `rand` dependency.
struct Rng(u64);

impl Rng {
    fn next_usize(&mut self, upper: usize) -> usize {
        self.0 = self
            .0
            .wrapping_mul(6_364_136_223_846_793_005)
            .wrapping_add(1_442_695_040_888_963_407);
        ((self.0 >> 33) as usize) % upper
    }

    fn pick_priority(&mut self) -> TicketPriority {
        match self.next_usize(10) {
            0..=1 => TicketPriority::High,
            2..=6 => TicketPriority::Normal,
            _ => TicketPriority::Low,
        }
    }
}

fn resolve_db_url() -> String {
    if let Some(arg) = env::args().nth(1) {
        return if arg.starts_with("sqlite:") {
            arg
        } else {
            format!("sqlite:{arg}?mode=rwc")
        };
    }
    env::var("DATABASE_URL")
        .ok()
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| "sqlite:tickets.db?mode=rwc".into())
}

fn build_project_names() -> Vec<String> {
    let mut names: Vec<String> = NAMED_PROJECTS.iter().map(|s| (*s).to_string()).collect();
    let mut seen: HashSet<String> = names.iter().map(|s| s.to_lowercase()).collect();

    'outer: for p in PROJECT_PREFIXES {
        for s in PROJECT_SUFFIXES {
            if names.len() >= PROJECT_COUNT {
                break 'outer;
            }
            let candidate = format!("{p}{s}");
            if seen.insert(candidate.to_lowercase()) {
                names.push(candidate);
            }
        }
    }
    names
}

#[tokio::main(flavor = "current_thread")]
async fn main() -> Result<(), Box<dyn std::error::Error>> {
    dotenvy::from_filename("../.env").ok();
    dotenvy::dotenv().ok();

    let db_url = resolve_db_url();
    let pool = db::init_db(&db_url).await;

    let global_kinds: HashMap<String, i64> =
        sqlx::query_as::<_, (i64, String)>("SELECT id, key FROM kinds WHERE project_id IS NULL")
            .fetch_all(&pool)
            .await?
            .into_iter()
            .map(|(id, key)| (key, id))
            .collect();

    let global_statuses: HashMap<String, i64> =
        sqlx::query_as::<_, (i64, String)>("SELECT id, key FROM statuses WHERE project_id IS NULL")
            .fetch_all(&pool)
            .await?
            .into_iter()
            .map(|(id, key)| (key, id))
            .collect();

    let mut rng = Rng(20_261_226);

    // 1. Hash the shared seed password ONCE so creating 1,000 users finishes in < 1s.
    let shared_hash =
        auth::hash_password(Arc::new(Semaphore::new(1)), SEED_PASSWORD.to_string()).await?;
    let now = auth::unix_now();

    let mut tx = pool.begin().await?;
    let mut seed_users: Vec<(i64, String, String)> = Vec::with_capacity(USER_COUNT);
    let mut inserted_users = 0usize;

    for i in 1..=USER_COUNT {
        let first = FIRST_NAMES[(i - 1) % FIRST_NAMES.len()];
        let last = LAST_NAMES[((i - 1) / FIRST_NAMES.len()) % LAST_NAMES.len()];
        let username = format!("{first}_{last}_{i:04}");
        let email = format!("{username}@seed.local");

        let existing: Option<(i64,)> = sqlx::query_as("SELECT id FROM users WHERE email = ?")
            .bind(&email)
            .fetch_optional(&mut *tx)
            .await?;

        let user_id = if let Some((id,)) = existing {
            id
        } else {
            inserted_users += 1;
            sqlx::query(
                "INSERT INTO users (email, username, password_hash, is_active, is_superadmin, created_at)
                 VALUES (?, ?, ?, 1, 0, ?)",
            )
            .bind(&email)
            .bind(&username)
            .bind(&shared_hash)
            .bind(now - (rng.next_usize(90 * 86_400) as i64))
            .execute(&mut *tx)
            .await?
            .last_insert_rowid()
        };
        seed_users.push((user_id, username, email));
    }
    tx.commit().await?;
    println!("users  +{inserted_users} inserted ({} total seed users; password: {SEED_PASSWORD})", seed_users.len());

    // 2. Seed 50 projects with varied kinds, statuses, memberships, and 100 issues each.
    let project_names = build_project_names();
    let mut seeded_projects = 0usize;
    let mut seeded_members = 0usize;
    let mut seeded_tickets = 0usize;

    let mut tx = pool.begin().await?;
    for (p_idx, proj_name) in project_names.iter().enumerate() {
        let existing: Option<(i64,)> = sqlx::query_as("SELECT id FROM projects WHERE name = ?")
            .bind(proj_name)
            .fetch_optional(&mut *tx)
            .await?;
        if existing.is_some() {
            continue;
        }

        let project_id = sqlx::query("INSERT INTO projects (name) VALUES (?)")
            .bind(proj_name)
            .execute(&mut *tx)
            .await?
            .last_insert_rowid();

        // Pick 4-6 global kinds + 1-2 project-local kinds.
        let mut kind_ids: Vec<(i64, &str)> = Vec::new();
        let g_count = 4 + rng.next_usize(3);
        let mut g_used = HashSet::new();
        while g_used.len() < g_count {
            let key = GLOBAL_KIND_KEYS[rng.next_usize(GLOBAL_KIND_KEYS.len())];
            if g_used.insert(key) {
                let kid = *global_kinds
                    .get(key)
                    .ok_or_else(|| format!("missing global kind key '{key}'"))?;
                sqlx::query("INSERT INTO project_global_kinds (project_id, kind_id) VALUES (?, ?)")
                    .bind(project_id)
                    .bind(kid)
                    .execute(&mut *tx)
                    .await?;
                kind_ids.push((kid, key));
            }
        }
        let l_kind_count = 1 + rng.next_usize(2);
        let mut lk_used = HashSet::new();
        while lk_used.len() < l_kind_count {
            let (name, key) = LOCAL_KIND_POOL[rng.next_usize(LOCAL_KIND_POOL.len())];
            if lk_used.insert(key) {
                let kid = sqlx::query("INSERT INTO kinds (project_id, name, key) VALUES (?, ?, ?)")
                    .bind(project_id)
                    .bind(name)
                    .bind(key)
                    .execute(&mut *tx)
                    .await?
                    .last_insert_rowid();
                kind_ids.push((kid, key));
            }
        }

        // Pick 4-6 global statuses + 1 local status with unique weights.
        let mut status_ids: Vec<i64> = Vec::new();
        let mut used_weights = HashSet::new();
        let mut chosen_globals: Vec<(&str, i64)> = GLOBAL_STATUS_KEYS.to_vec();
        if p_idx % 3 == 0 {
            chosen_globals.retain(|(k, _)| *k != "rejected");
        } else if p_idx % 3 == 1 {
            chosen_globals.retain(|(k, _)| *k != "backlog");
        }
        for (key, weight) in chosen_globals {
            let sid = *global_statuses
                .get(key)
                .ok_or_else(|| format!("missing global status key '{key}'"))?;
            sqlx::query(
                "INSERT INTO project_statuses (project_id, status_id, weight) VALUES (?, ?, ?)",
            )
            .bind(project_id)
            .bind(sid)
            .bind(weight)
            .execute(&mut *tx)
            .await?;
            status_ids.push(sid);
            used_weights.insert(weight);
        }
        let (ls_name, ls_key, ls_weight) = LOCAL_STATUS_POOL[p_idx % LOCAL_STATUS_POOL.len()];
        if !used_weights.contains(&ls_weight) {
            let sid = sqlx::query(
                "INSERT INTO statuses (project_id, name, key, default_weight) VALUES (?, ?, ?, ?)",
            )
            .bind(project_id)
            .bind(ls_name)
            .bind(ls_key)
            .bind(ls_weight)
            .execute(&mut *tx)
            .await?
            .last_insert_rowid();
            sqlx::query(
                "INSERT INTO project_statuses (project_id, status_id, weight) VALUES (?, ?, ?)",
            )
            .bind(project_id)
            .bind(sid)
            .bind(ls_weight)
            .execute(&mut *tx)
            .await?;
            status_ids.push(sid);
        }

        // Assign distinct owner / editor / viewer memberships.
        // Give the first project 120 members to stress-test the searchable assignee combobox.
        let (n_owners, n_editors, n_viewers) = if p_idx == 0 {
            (4, 56, 60)
        } else {
            (2, 10 + rng.next_usize(15), 10 + rng.next_usize(20))
        };
        let mut member_ids: Vec<i64> = Vec::with_capacity(n_owners + n_editors + n_viewers);
        let mut used_member_uids = HashSet::new();

        for (role, count) in [
            ("owner", n_owners),
            ("editor", n_editors),
            ("viewer", n_viewers),
        ] {
            let mut added = 0usize;
            while added < count {
                let (uid, _, _) = seed_users[rng.next_usize(seed_users.len())];
                if !used_member_uids.insert(uid) {
                    continue;
                }
                sqlx::query(
                    "INSERT INTO project_members (project_id, user_id, role) VALUES (?, ?, ?)",
                )
                .bind(project_id)
                .bind(uid)
                .bind(role)
                .execute(&mut *tx)
                .await?;
                member_ids.push(uid);
                seeded_members += 1;
                added += 1;
            }
        }

        // Seed 100 issues across kinds, statuses, priorities, reporters, and assignees.
        for i in 0..TICKETS_PER_PROJECT {
            let (kind_id, kind_key) = kind_ids[rng.next_usize(kind_ids.len())];
            let status_id = status_ids[rng.next_usize(status_ids.len())];
            let priority = rng.pick_priority();
            let (_, reporter_name, reporter_email) = &seed_users[rng.next_usize(seed_users.len())];
            let assignee_id: Option<i64> = if rng.next_usize(4) == 0 {
                None
            } else {
                Some(member_ids[rng.next_usize(member_ids.len())])
            };

            let topic = TOPICS[rng.next_usize(TOPICS.len())];
            let kind_label = kind_key.replace('_', " ");
            let title = format!("[{proj_name}] {kind_label} #{}: {topic}", i + 1);
            let description = if i % 5 == 0 {
                String::new()
            } else {
                format!(
                    "**Summary:** {topic}\n\n- Project: `{proj_name}`\n- Kind: `{kind_key}`\n- Reported by: {reporter_name}"
                )
            };
            let labels = if rng.next_usize(3) == 0 {
                String::new()
            } else {
                let l1 = LABELS_POOL[rng.next_usize(LABELS_POOL.len())];
                let l2 = LABELS_POOL[rng.next_usize(LABELS_POOL.len())];
                if l1 == l2 {
                    l1.to_string()
                } else {
                    format!("{l1},{l2}")
                }
            };
            let hours_ago = 1 + rng.next_usize(24 * 90) as i64;
            let offset = format!("-{hours_ago} hours");

            sqlx::query(
                "INSERT INTO tickets
                    (project_id, kind_id, status_id, name, email, title, description,
                     priority, priority_rank, assignee_id, labels, created_at)
                 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now', ?))",
            )
            .bind(project_id)
            .bind(kind_id)
            .bind(status_id)
            .bind(reporter_name)
            .bind(reporter_email)
            .bind(title)
            .bind(description)
            .bind(priority)
            .bind(priority.rank())
            .bind(assignee_id)
            .bind(labels)
            .bind(offset)
            .execute(&mut *tx)
            .await?;
            seeded_tickets += 1;
        }

        seeded_projects += 1;
    }

    tx.commit().await?;
    pool.close().await;
    println!(
        "done   seeded {seeded_projects} project(s), {seeded_members} membership(s), {seeded_tickets} ticket(s) into {db_url}"
    );
    Ok(())
}
