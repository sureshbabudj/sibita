#!/usr/bin/env node
/**
 * Exports 200 distinct (user, project, role) actors + pre-seeded opaque session
 * cookies from a seeded SQLite DB so loadtest.mjs can hit steady-state traffic
 * immediately with all 200 concurrent users authenticated.
 */

import { execFileSync } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { writeFileSync } from "node:fs";

const dbPath = process.argv[2] || "/tmp/sibita-bench.db";
const outPath = process.argv[3] || "/tmp/bench-fixtures.json";

function sqlJson(query) {
  const out = execFileSync("sqlite3", ["-json", dbPath, query], {
    encoding: "utf8",
    maxBuffer: 20 * 1024 * 1024,
  });
  return out.trim() ? JSON.parse(out) : [];
}

// Pick 200 distinct users spread across owner/editor/viewer roles.
const allMembers = sqlJson(`
  SELECT pm.user_id, u.email, pm.project_id, pm.role
  FROM project_members pm JOIN users u ON u.id = pm.user_id
  ORDER BY pm.role, pm.project_id, pm.user_id;
`);

const seenUsers = new Set();
const pickedOwners = [];
const pickedEditors = [];
const pickedViewers = [];
for (const row of allMembers) {
  if (seenUsers.has(row.user_id)) continue;
  if (row.role === "owner" && pickedOwners.length < 60) {
    seenUsers.add(row.user_id);
    pickedOwners.push(row);
  } else if (row.role === "editor" && pickedEditors.length < 100) {
    seenUsers.add(row.user_id);
    pickedEditors.push(row);
  } else if (row.role === "viewer" && pickedViewers.length < 40) {
    seenUsers.add(row.user_id);
    pickedViewers.push(row);
  }
  if (
    pickedOwners.length >= 60 &&
    pickedEditors.length >= 100 &&
    pickedViewers.length >= 40
  ) {
    break;
  }
}
const picked = [...pickedOwners, ...pickedEditors, ...pickedViewers];

const projectKinds = new Map();
for (const r of sqlJson(`
  SELECT pgk.project_id, pgk.kind_id FROM project_global_kinds pgk
  UNION ALL
  SELECT k.project_id, k.id AS kind_id FROM kinds k WHERE k.project_id IS NOT NULL;
`)) {
  if (!projectKinds.has(r.project_id)) projectKinds.set(r.project_id, []);
  projectKinds.get(r.project_id).push(r.kind_id);
}

const projectStatuses = new Map();
for (const r of sqlJson(`SELECT project_id, status_id FROM project_statuses;`)) {
  if (!projectStatuses.has(r.project_id)) projectStatuses.set(r.project_id, []);
  projectStatuses.get(r.project_id).push(r.status_id);
}

const projectMembers = new Map();
for (const r of sqlJson(`SELECT project_id, user_id FROM project_members;`)) {
  if (!projectMembers.has(r.project_id)) projectMembers.set(r.project_id, []);
  projectMembers.get(r.project_id).push(r.user_id);
}

const projectTickets = new Map();
for (const r of sqlJson(`SELECT project_id, id FROM tickets;`)) {
  if (!projectTickets.has(r.project_id)) projectTickets.set(r.project_id, []);
  projectTickets.get(r.project_id).push(r.id);
}

// Create opaque session rows matching auth::hash_token (SHA-256 hex) & cookie name.
const now = Math.floor(Date.now() / 1000);
const expires = now + 86400;
const inserts = ["BEGIN IMMEDIATE;"];
const actors = picked.map((row, idx) => {
  const rawToken = randomBytes(32).toString("base64url");
  const tokenHash = createHash("sha256").update(rawToken).digest("hex");
  inserts.push(
    `INSERT INTO sessions (user_id, token_hash, expires_at, created_at) VALUES (${row.user_id}, '${tokenHash}', ${expires}, ${now});`,
  );
  return {
    user_id: row.user_id,
    email: row.email,
    project_id: row.project_id,
    role: row.role,
    cookie: `sibita_session=${rawToken}`,
    // Dedicate 10 users to continuous password churn so they exercise Argon2id without disrupting others.
    can_change_password: idx < 10,
    kind_ids: projectKinds.get(row.project_id) ?? [],
    status_ids: projectStatuses.get(row.project_id) ?? [],
    member_ids: projectMembers.get(row.project_id) ?? [],
    ticket_ids: (projectTickets.get(row.project_id) ?? []).slice(0, 40),
  };
});
inserts.push("COMMIT;");
execFileSync("sqlite3", [dbPath], { input: inserts.join("\n") });

writeFileSync(outPath, JSON.stringify({ actors }, null, 2));
console.log(`Exported ${actors.length} actors with pre-seeded sessions to ${outPath}`);
