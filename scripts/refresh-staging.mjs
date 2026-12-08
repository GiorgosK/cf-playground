#!/usr/bin/env node
// Refresh staging with an anonymized copy of production.
//
// 1. Reads ONLY non-personal columns from production (never names, e-mails or documents).
// 2. Writes invented names and e-mails; every real document becomes one placeholder file.
// 3. Replaces all guests in the staging database, and uploads the placeholder to the staging bucket.
//
// Usage: npm run staging:refresh
import { execFileSync } from "node:child_process";
import { mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const PLACEHOLDER_KEY = "placeholders/document.txt";
const STAGING_BUCKET = "cf-playground-files-staging";

const wrangler = (args) =>
  execFileSync("npx", ["wrangler", ...args], { encoding: "utf8", stdio: ["ignore", "pipe", "inherit"] });
const sql = (v) => (v === null || v === undefined ? "NULL" : typeof v === "number" ? String(v) : `'${String(v).replace(/'/g, "''")}'`);

// 1. Production: non-personal columns only
const out = wrangler(["d1", "execute", "DB", "--remote", "--json",
  "--command", "SELECT id, room, created_at, document_key IS NOT NULL AS has_document FROM guests ORDER BY id"]);
const rows = JSON.parse(out)[0].results;
console.log(`Production: ${rows.length} guests read (no personal columns).`);

// 2. Anonymized rows
const inserts = rows.map((r) =>
  `INSERT INTO guests (id, name, email, room, created_at, document_key) VALUES (${[
    r.id, `Guest ${r.id}`, `guest${r.id}@example.test`, r.room, r.created_at, r.has_document ? PLACEHOLDER_KEY : null,
  ].map(sql).join(", ")});`);

const dir = mkdtempSync(join(tmpdir(), "staging-refresh-"));
try {
  const sqlFile = join(dir, "staging.sql");
  writeFileSync(sqlFile, ["DELETE FROM guests;", ...inserts].join("\n") + "\n");

  // 3. Staging: replace data, upload the placeholder document
  wrangler(["d1", "execute", "DB", "--remote", "--env", "staging", "--file", sqlFile, "--yes"]);
  const placeholder = join(dir, "document.txt");
  writeFileSync(placeholder, "Placeholder document (staging). The real document stays in production.\n");
  wrangler(["r2", "object", "put", `${STAGING_BUCKET}/${PLACEHOLDER_KEY}`, "--file", placeholder,
    "--content-type", "text/plain", "--remote"]);
  console.log(`Staging: ${rows.length} anonymized guests written, placeholder document uploaded.`);
} finally {
  rmSync(dir, { recursive: true, force: true });
}
