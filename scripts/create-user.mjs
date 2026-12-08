#!/usr/bin/env node
// Create a user, or set a new password for an existing one.
// The password is hashed here (same PBKDF2 format as src/auth.js); only the hash reaches the database.
//
//   npm run user:create -- <username> [--env staging] [--local] [--persist-to <dir>]
//
// Password: taken from the USER_PASSWORD environment variable, otherwise a random one is generated and printed once.
import { execFileSync } from "node:child_process";
import { pbkdf2Sync, randomBytes } from "node:crypto";

const args = process.argv.slice(2);
const isOptionValue = (i) => i > 0 && ["--env", "--persist-to"].includes(args[i - 1]);
const username = String(args.find((a, i) => !a.startsWith("--") && !isOptionValue(i)) || "").toLowerCase();
if (!/^[a-z0-9._-]{3,32}$/.test(username)) {
  console.error("Usage: npm run user:create -- <username> [--env staging] [--local] [--persist-to <dir>]");
  console.error("Username: 3-32 characters, a-z 0-9 . _ -");
  process.exit(1);
}

const generated = !process.env.USER_PASSWORD;
const password = process.env.USER_PASSWORD || randomBytes(15).toString("base64url");
if (password.length < 10) {
  console.error("Password must be at least 10 characters.");
  process.exit(1);
}

const ITERATIONS = 100000;
const salt = randomBytes(16);
const hash = pbkdf2Sync(password, salt, ITERATIONS, 32, "sha256");
const stored = `pbkdf2_sha256$${ITERATIONS}$${salt.toString("base64")}$${hash.toString("base64")}`;

const target = [];
for (const opt of ["--env", "--persist-to"]) {
  const i = args.indexOf(opt);
  if (i >= 0) target.push(opt, args[i + 1]);
}
target.push(args.includes("--local") ? "--local" : "--remote");

// username and hash contain only safe characters (checked above / base64), so they can be inlined.
const sql = `INSERT INTO users (username, password_hash) VALUES ('${username}', '${stored}')
  ON CONFLICT(username) DO UPDATE SET password_hash = excluded.password_hash;
  DELETE FROM sessions WHERE user_id = (SELECT id FROM users WHERE username = '${username}');`;
execFileSync("npx", ["wrangler", "d1", "execute", "DB", ...target, "--command", sql, "--yes"], {
  stdio: ["ignore", "ignore", "inherit"],
});

console.log(`User "${username}" saved (${target.join(" ")}). Existing sessions were signed out.`);
if (generated) console.log(`Generated password (shown once): ${password}`);
