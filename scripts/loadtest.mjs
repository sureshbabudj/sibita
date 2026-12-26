#!/usr/bin/env node
/**
 * Zero-dependency 200-VU / 60s load generator for Sibita.
 * Exercises auth login, list, details, create, update/status, assign/unassign,
 * comments, delete, and password updates against a seeded Sibita instance.
 *
 * Usage:
 *   node scripts/loadtest.mjs --url http://127.0.0.1:8080 --fixtures /tmp/bench-fixtures.json --vus 200 --duration 60
 */

import { readFileSync, writeFileSync } from "node:fs";

function parseArgs(argv) {
  const out = {
    url: "http://127.0.0.1:8080",
    fixtures: "/tmp/bench-fixtures.json",
    vus: 200,
    duration: 60,
    password: "SeedPass123!",
    report: "/tmp/bench-report.json",
  };
  for (let i = 2; i < argv.length; i += 2) {
    const k = argv[i]?.replace(/^--/, "");
    const v = argv[i + 1];
    if (!k || v === undefined) continue;
    if (k === "vus" || k === "duration") out[k] = Number(v);
    else out[k] = v;
  }
  return out;
}

const cfg = parseArgs(process.argv);
const fixtures = JSON.parse(readFileSync(cfg.fixtures, "utf8"));
if (!Array.isArray(fixtures.actors) || fixtures.actors.length === 0) {
  console.error("No actors found in fixtures file.");
  process.exit(1);
}

const stats = {
  total: 0,
  networkErrors: 0,
  statuses: new Map(),
  actions: new Map(), // action -> { ok, err, latencies[] }
};

function record(action, status, ms) {
  stats.total++;
  stats.statuses.set(status, (stats.statuses.get(status) ?? 0) + 1);
  let bucket = stats.actions.get(action);
  if (!bucket) {
    bucket = { ok: 0, err: 0, latencies: [] };
    stats.actions.set(action, bucket);
  }
  if (status >= 200 && status < 400) bucket.ok++;
  else bucket.err++;
  bucket.latencies.push(ms);
}

function recordError(action, ms) {
  stats.total++;
  stats.networkErrors++;
  let bucket = stats.actions.get(action);
  if (!bucket) {
    bucket = { ok: 0, err: 0, latencies: [] };
    stats.actions.set(action, bucket);
  }
  bucket.err++;
  bucket.latencies.push(ms);
}

function percentile(sorted, p) {
  if (sorted.length === 0) return 0;
  const idx = Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1);
  return sorted[idx];
}

function ipFor(vu) {
  return `10.1.${Math.floor(vu / 250)}.${(vu % 250) + 1}`;
}

async function req(method, path, { ip, cookie, body, action }) {
  const headers = {
    Origin: cfg.url,
    "X-Forwarded-For": ip,
  };
  if (cookie) headers.Cookie = cookie;
  if (body !== undefined) headers["Content-Type"] = "application/json";

  const t0 = performance.now();
  try {
    const res = await fetch(`${cfg.url}${path}`, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(10_000),
    });
    const text = await res.text();
    const ms = performance.now() - t0;
    record(action, res.status, ms);
    const setCookie = res.headers.get("set-cookie");
    const nextCookie = setCookie ? setCookie.split(";")[0] : cookie;
    let json = null;
    if (text && res.headers.get("content-type")?.includes("application/json")) {
      try {
        json = JSON.parse(text);
      } catch {
        // ignore parse failure
      }
    }
    return { status: res.status, json, cookie: nextCookie };
  } catch {
    recordError(action, performance.now() - t0);
    return { status: 0, json: null, cookie };
  }
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];

async function loginActor(actor, ip, password, deadline) {
  while (Date.now() < deadline) {
    const r = await req("POST", "/api/auth/login", {
      ip,
      body: { email: actor.email, password },
      action: "login",
    });
    if (r.status === 200 && r.cookie) return r.cookie;
    if (r.status === 503 || r.status === 429 || r.status === 0) {
      await sleep(50 + Math.random() * 150);
      continue;
    }
    return null;
  }
  return null;
}

async function runVu(vuIndex, endAt) {
  const actor = fixtures.actors[vuIndex % fixtures.actors.length];
  const ip = ipFor(vuIndex);
  let password = cfg.password;

  // Use pre-seeded session cookie if present so all 200 VUs start hot; otherwise login via HTTP.
  let cookie = actor.cookie || null;
  if (!cookie) {
    await sleep(Math.random() * 2000);
    cookie = await loginActor(actor, ip, password, endAt);
    if (!cookie) return;
  }

  const createdIds = [];
  const createdCommentIds = []; // { ticketId, commentId }
  const ticketPool = [...actor.ticket_ids];
  // Ensure only one VU rotates password per shared actor when vus > actors.length.
  const canRotatePassword = actor.can_change_password && vuIndex < fixtures.actors.length;

  while (Date.now() < endAt) {
    const roll = Math.random();

    if (roll < 0.20) {
      const r = await req("GET", `/api/tickets?project_id=${actor.project_id}&limit=100`, {
        ip,
        cookie,
        action: "list_tickets",
      });
      if (r.status === 401) {
        cookie = await loginActor(actor, ip, password, endAt);
        if (!cookie) break;
      }
    } else if (roll < 0.30 && ticketPool.length > 0) {
      const tid = pick(ticketPool);
      await req("GET", `/api/tickets/${tid}/details`, {
        ip,
        cookie,
        action: "ticket_details",
      });
    } else if (roll < 0.44 && (actor.role === "owner" || actor.role === "editor")) {
      const r = await req("POST", "/api/tickets", {
        ip,
        cookie,
        action: "create_ticket",
        body: {
          project_id: actor.project_id,
          kind_id: pick(actor.kind_ids),
          title: `Load #${vuIndex}-${Math.floor(Math.random() * 1e6)}`,
          description: "**Automated load test**\n\n- step 1\n- `code snippet`",
          priority: pick(["low", "normal", "high"]),
        },
      });
      if (r.status === 201 && r.json?.id) {
        createdIds.push(r.json.id);
        ticketPool.push(r.json.id);
        if (createdIds.length > 25) createdIds.shift();
      }
    } else if (
      roll < 0.58 &&
      (actor.role === "owner" || actor.role === "editor") &&
      ticketPool.length > 0
    ) {
      const tid = pick(ticketPool);
      await req("PATCH", `/api/tickets/${tid}`, {
        ip,
        cookie,
        action: "update_status",
        body: {
          status_id: pick(actor.status_ids),
          priority: pick(["low", "normal", "high"]),
          labels: pick(["", "ui,perf", "backend", "regression,mobile"]),
        },
      });
    } else if (
      roll < 0.64 &&
      (actor.role === "owner" || actor.role === "editor") &&
      ticketPool.length > 0
    ) {
      const tid = pick(ticketPool);
      await req("PATCH", `/api/tickets/${tid}`, {
        ip,
        cookie,
        action: "edit_issue",
        body: {
          title: `Edited by VU ${vuIndex} @ ${Date.now() % 10000}`,
          description: `Updated **description** with [link](https://example.com) and \`v${vuIndex}\`.`,
        },
      });
    } else if (
      roll < 0.72 &&
      (actor.role === "owner" || actor.role === "editor") &&
      ticketPool.length > 0
    ) {
      const tid = pick(ticketPool);
      const body =
        Math.random() < 0.25
          ? { clear_assignee: true }
          : { assignee_id: pick(actor.member_ids) };
      await req("PATCH", `/api/tickets/${tid}`, {
        ip,
        cookie,
        action: "assign_user",
        body,
      });
    } else if (roll < 0.80 && ticketPool.length > 0) {
      const tid = pick(ticketPool);
      const r = await req("POST", `/api/tickets/${tid}/comments`, {
        ip,
        cookie,
        action: "add_comment",
        body: { body: `Comment from **VU ${vuIndex}** with \`tag-${vuIndex % 9}\`` },
      });
      if (r.status === 201 && r.json?.id) {
        createdCommentIds.push({ ticketId: tid, commentId: r.json.id });
        if (createdCommentIds.length > 10) createdCommentIds.shift();
      }
    } else if (roll < 0.83 && createdCommentIds.length > 0) {
      const { ticketId, commentId } = pick(createdCommentIds);
      await req("PATCH", `/api/tickets/${ticketId}/comments/${commentId}`, {
        ip,
        cookie,
        action: "edit_comment",
        body: { body: `Edited comment from VU ${vuIndex}` },
      });
    } else if (
      roll < 0.87 &&
      (actor.role === "owner" || actor.role === "editor") &&
      ticketPool.length > 0
    ) {
      const tid = pick(ticketPool);
      await req("POST", `/api/tickets/${tid}/work-logs`, {
        ip,
        cookie,
        action: "log_work",
        body: { minutes: 15 + (vuIndex % 60), note: `Investigated issue (VU ${vuIndex})` },
      });
    } else if (roll < 0.91 && ticketPool.length > 0) {
      const tid = pick(ticketPool);
      await req("POST", `/api/tickets/${tid}/vote`, {
        ip,
        cookie,
        action: "toggle_vote",
      });
    } else if (roll < 0.94 && ticketPool.length > 0) {
      const tid = pick(ticketPool);
      await req("POST", `/api/tickets/${tid}/watch`, {
        ip,
        cookie,
        action: "toggle_watch",
      });
    } else if (roll < 0.98 && actor.role === "owner" && createdIds.length > 0) {
      const tid = createdIds.pop();
      await req("DELETE", `/api/tickets/${tid}`, {
        ip,
        cookie,
        action: "delete_ticket",
      });
    } else if (canRotatePassword) {
      const nextPass = password === cfg.password ? "SeedPass456!" : cfg.password;
      const r = await req("POST", "/api/auth/password", {
        ip,
        cookie,
        action: "change_password",
        body: { current_password: password, new_password: nextPass },
      });
      if (r.status === 204) {
        password = nextPass;
        cookie = await loginActor(actor, ip, password, endAt);
        if (!cookie) break;
      }
    } else {
      await req("GET", `/api/tickets?project_id=${actor.project_id}&limit=50`, {
        ip,
        cookie,
        action: "list_tickets",
      });
    }

    await sleep(50 + Math.random() * 150);
  }
}

console.log(
  `Starting load test: ${cfg.vus} VUs for ${cfg.duration}s against ${cfg.url} (${fixtures.actors.length} actors)`,
);
const startAt = Date.now();
const endAt = startAt + cfg.duration * 1000;

await Promise.all(Array.from({ length: cfg.vus }, (_, i) => runVu(i, endAt)));

const elapsedSec = (Date.now() - startAt) / 1000;
const actionsSummary = {};
for (const [name, b] of [...stats.actions.entries()].sort()) {
  const sorted = [...b.latencies].sort((a, z) => a - z);
  actionsSummary[name] = {
    count: b.ok + b.err,
    ok: b.ok,
    err: b.err,
    p50_ms: Number(percentile(sorted, 50).toFixed(1)),
    p95_ms: Number(percentile(sorted, 95).toFixed(1)),
    p99_ms: Number(percentile(sorted, 99).toFixed(1)),
    max_ms: Number((sorted[sorted.length - 1] ?? 0).toFixed(1)),
  };
}

const report = {
  url: cfg.url,
  vus: cfg.vus,
  duration_s: Number(elapsedSec.toFixed(2)),
  total_requests: stats.total,
  rps: Number((stats.total / elapsedSec).toFixed(1)),
  network_errors: stats.networkErrors,
  status_codes: Object.fromEntries([...stats.statuses.entries()].sort((a, b) => a[0] - b[0])),
  actions: actionsSummary,
};

writeFileSync(cfg.report, JSON.stringify(report, null, 2));
console.log(JSON.stringify(report, null, 2));
