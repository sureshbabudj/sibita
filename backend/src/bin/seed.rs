//! Idempotent seed binary: `cargo run --bin seed`
//! Populates 7 projects (inherited + local kinds/statuses) and 50 tickets each.

use sibita::{db, models::TicketPriority};
use std::{collections::HashMap, env};

struct ProjectSeed {
    name: &'static str,
    global_kinds: &'static [&'static str],
    local_kinds: &'static [(&'static str, &'static str)],
    global_statuses: &'static [(&'static str, i64)],
    local_statuses: &'static [(&'static str, &'static str, i64)],
}

const PROJECTS: &[ProjectSeed] = &[
    ProjectSeed {
        name: "FitTrack",
        global_kinds: &["bug", "feature", "improvement", "feedback"],
        local_kinds: &[("Workout Sync", "workout_sync"), ("Wearable", "wearable")],
        global_statuses: &[
            ("new", 0),
            ("in_progress", 20),
            ("review", 30),
            ("done", 40),
        ],
        local_statuses: &[("Device QA", "device_qa", 10)],
    },
    ProjectSeed {
        name: "MealLoop",
        global_kinds: &["bug", "feedback", "question", "waitlist"],
        local_kinds: &[
            ("Recipe Import", "recipe_import"),
            ("Grocery List", "grocery_list"),
        ],
        global_statuses: &[
            ("backlog", 0),
            ("new", 10),
            ("in_progress", 20),
            ("done", 40),
        ],
        local_statuses: &[("Taste Test", "taste_test", 30)],
    },
    ProjectSeed {
        name: "OneGoodBit",
        global_kinds: &["feature", "improvement", "support", "task"],
        local_kinds: &[("Content Edit", "content_edit"), ("Digest", "digest")],
        global_statuses: &[
            ("new", 0),
            ("backlog", 10),
            ("in_progress", 20),
            ("done", 40),
            ("rejected", 50),
        ],
        local_statuses: &[("Editorial", "editorial", 30)],
    },
    ProjectSeed {
        name: "InvoiceFox",
        global_kinds: &["bug", "support", "question", "feature"],
        local_kinds: &[("Tax Rule", "tax_rule"), ("PDF Export", "pdf_export")],
        global_statuses: &[
            ("new", 0),
            ("in_progress", 20),
            ("review", 30),
            ("done", 50),
        ],
        local_statuses: &[
            ("Triage", "triage", 10),
            ("Accounting Check", "accounting_check", 40),
        ],
    },
    ProjectSeed {
        name: "PulseDesk",
        global_kinds: &["bug", "support", "task", "improvement"],
        local_kinds: &[("SLA Alert", "sla_alert"), ("Webhook", "webhook")],
        global_statuses: &[
            ("new", 0),
            ("in_progress", 20),
            ("done", 40),
            ("rejected", 50),
        ],
        local_statuses: &[
            ("Escalated", "escalated", 10),
            ("Awaiting Reply", "awaiting_reply", 30),
        ],
    },
    ProjectSeed {
        name: "NoteGarden",
        global_kinds: &["feedback", "feature", "question", "waitlist"],
        local_kinds: &[("Markdown", "markdown"), ("Sync Conflict", "sync_conflict")],
        global_statuses: &[
            ("backlog", 0),
            ("new", 10),
            ("in_progress", 20),
            ("review", 30),
            ("done", 40),
        ],
        local_statuses: &[("Design Pass", "design_pass", 25)],
    },
    ProjectSeed {
        name: "ClipCrate",
        global_kinds: &["bug", "improvement", "feedback", "task"],
        local_kinds: &[("Transcode", "transcode"), ("Captioning", "captioning")],
        global_statuses: &[
            ("new", 0),
            ("in_progress", 10),
            ("done", 40),
            ("rejected", 50),
        ],
        local_statuses: &[
            ("Queued Render", "queued_render", 20),
            ("QA Watch", "qa_watch", 30),
        ],
    },
];

const REPORTERS: &[(&str, &str)] = &[
    ("Ada Lovelace", "ada@example.com"),
    ("Grace Hopper", "grace@example.com"),
    ("Linus Torvalds", "linus@example.com"),
    ("Margaret Hamilton", "margaret@example.com"),
    ("Alan Turing", "alan@example.com"),
    ("Barbara Liskov", "barbara@example.com"),
    ("Ken Thompson", "ken@example.com"),
    ("Radia Perlman", "radia@example.com"),
    ("Maya Patel", "maya@example.com"),
    ("Sam Rivera", "sam@example.com"),
    ("Noah Kim", "noah@example.com"),
    ("Priya Nair", "priya@example.com"),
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
];

const TICKETS_PER_PROJECT: usize = 50;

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

    let mut rng = Rng(42);
    let mut seeded_projects = 0usize;
    let mut seeded_tickets = 0usize;

    let mut tx = pool.begin().await?;
    for proj in PROJECTS {
        let existing: Option<(i64,)> = sqlx::query_as("SELECT id FROM projects WHERE name = ?")
            .bind(proj.name)
            .fetch_optional(&mut *tx)
            .await?;
        if existing.is_some() {
            println!("skip  {} (already exists)", proj.name);
            continue;
        }

        let project_id = sqlx::query("INSERT INTO projects (name) VALUES (?)")
            .bind(proj.name)
            .execute(&mut *tx)
            .await?
            .last_insert_rowid();

        let mut kind_ids: Vec<(i64, &str)> = Vec::new();
        for key in proj.global_kinds {
            let kid = *global_kinds
                .get(*key)
                .ok_or_else(|| format!("missing global kind key '{key}'"))?;
            sqlx::query("INSERT INTO project_global_kinds (project_id, kind_id) VALUES (?, ?)")
                .bind(project_id)
                .bind(kid)
                .execute(&mut *tx)
                .await?;
            kind_ids.push((kid, key));
        }

        for (name, key) in proj.local_kinds {
            let kid = sqlx::query("INSERT INTO kinds (project_id, name, key) VALUES (?, ?, ?)")
                .bind(project_id)
                .bind(name)
                .bind(key)
                .execute(&mut *tx)
                .await?
                .last_insert_rowid();
            kind_ids.push((kid, key));
        }

        let mut status_ids: Vec<i64> = Vec::new();
        for (key, weight) in proj.global_statuses {
            let sid = *global_statuses
                .get(*key)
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
        }

        for (name, key, weight) in proj.local_statuses {
            let sid = sqlx::query(
                "INSERT INTO statuses (project_id, name, key, default_weight) VALUES (?, ?, ?, ?)",
            )
            .bind(project_id)
            .bind(name)
            .bind(key)
            .bind(weight)
            .execute(&mut *tx)
            .await?
            .last_insert_rowid();
            sqlx::query(
                "INSERT INTO project_statuses (project_id, status_id, weight) VALUES (?, ?, ?)",
            )
            .bind(project_id)
            .bind(sid)
            .bind(weight)
            .execute(&mut *tx)
            .await?;
            status_ids.push(sid);
        }

        for i in 0..TICKETS_PER_PROJECT {
            let (kind_id, kind_key) = kind_ids[rng.next_usize(kind_ids.len())];
            let status_id = status_ids[rng.next_usize(status_ids.len())];
            let priority = rng.pick_priority();
            let (reporter_name, email) = REPORTERS[rng.next_usize(REPORTERS.len())];
            let topic = TOPICS[i % TOPICS.len()];
            let label = kind_key.replace('_', " ");
            let title = format!("[{}] {} #{}", proj.name, label, i + 1);
            let description = format!("Details for **{}**: {topic}.", label);
            let hours_ago = 1 + rng.next_usize(24 * 45) as i64;
            let offset = format!("-{hours_ago} hours");

            sqlx::query(
                "INSERT INTO tickets
                    (project_id, kind_id, status_id, name, email, title, description, priority, priority_rank, created_at)
                 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now', ?))",
            )
            .bind(project_id)
            .bind(kind_id)
            .bind(status_id)
            .bind(reporter_name)
            .bind(email)
            .bind(title)
            .bind(description)
            .bind(priority)
            .bind(priority.rank())
            .bind(offset)
            .execute(&mut *tx)
            .await?;
            seeded_tickets += 1;
        }

        seeded_projects += 1;
        println!(
            "seed  {} — {} kinds, {} statuses, {TICKETS_PER_PROJECT} tickets",
            proj.name,
            kind_ids.len(),
            status_ids.len()
        );
    }

    tx.commit().await?;
    pool.close().await;
    println!("done  seeded {seeded_projects} project(s), {seeded_tickets} ticket(s) into {db_url}");
    Ok(())
}
