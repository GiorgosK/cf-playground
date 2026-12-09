#!/usr/bin/env node
// Start the Worker for end-to-end tests: a fresh local database, a test user, a banner, then `wrangler dev`.
// Everything lives in .wrangler/e2e, separate from your own local data. Playwright starts this script.
import { execFileSync, spawn } from "node:child_process";
import { rmSync } from "node:fs";

const PERSIST = ".wrangler/e2e";
const PORT = process.env.E2E_PORT || "8788";
const run = (args, env = {}) =>
  execFileSync("npx", args, { stdio: ["ignore", "ignore", "inherit"], env: { ...process.env, ...env } });

rmSync(PERSIST, { recursive: true, force: true });
run(["wrangler", "d1", "migrations", "apply", "DB", "--local", "--persist-to", PERSIST]);
run(["node", "scripts/create-user.mjs", "e2e", "--local", "--persist-to", PERSIST],
  { USER_PASSWORD: process.env.E2E_PASSWORD || "e2e-password-123" });
run(["wrangler", "kv", "key", "put", "banner", "E2E banner", "--binding", "SETTINGS", "--local", "--persist-to", PERSIST]);

const dev = spawn("npx", ["wrangler", "dev", "--port", PORT, "--persist-to", PERSIST,
  "--var", `ADMIN_KEY:${process.env.E2E_ADMIN_KEY || "e2e-admin-key"}`], { stdio: "inherit" });
for (const sig of ["SIGINT", "SIGTERM"]) process.on(sig, () => dev.kill(sig));
dev.on("exit", (code) => process.exit(code ?? 0));
