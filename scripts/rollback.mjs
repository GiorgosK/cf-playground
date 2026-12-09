#!/usr/bin/env node
// Emergency rollback: put the previously deployed version of the Worker back live, in seconds, without a build.
//
//   npm run rollback -- [--env staging] [--to <version-id>] [--reason "text"] [--url https://…] [--yes]
//   (--yes skips the confirmation on staging only; unknown arguments stop the script)
//
// 1. Shows what is live and what it will go back to (the last deployed version that differs from the live one,
//    or --to). Versions carry their Git commit, see scripts/deploy.mjs.
// 2. Asks for confirmation (type the environment name); on staging --yes skips it, on production never.
// 3. Runs `wrangler rollback`, then checks the deployment, and with --url also /__version on the live site.
// 4. Prints what to do next: the rollback changes the code only, Git still holds the bad change.
//
// Generic: needs only Wrangler, a wrangler config and (for --url) a /__version endpoint.
import { execFileSync } from "node:child_process";
import { createInterface } from "node:readline/promises";

// Strict arguments: anything unknown stops the script. A typo or a mangled option must never fall back to the
// defaults, because the default environment is production (2026-12-09: "--env staging --to …" arrived as one
// argument and rolled back production).
const WITH_VALUE = ["--env", "--to", "--reason", "--url"];
const options = {};
for (let i = 2; i < process.argv.length; i++) {
  const a = process.argv[i];
  if (a === "--yes") options.yes = true;
  else if (WITH_VALUE.includes(a) && process.argv[i + 1] && !process.argv[i + 1].startsWith("--")) options[a] = process.argv[++i];
  else {
    console.error(`Unknown or incomplete argument: ${JSON.stringify(a)}\nUsage: npm run rollback -- [--env staging] [--to <version-id>] [--reason "text"] [--url https://…] [--yes]`);
    process.exit(2);
  }
}
const opt = (name) => options[name] ?? null;
const env = opt("--env");
const envName = env || "production";
const envArgs = env ? ["--env", env] : [];
const wranglerJson = (a) =>
  JSON.parse(execFileSync("npx", ["wrangler", ...a, ...envArgs, "--json"], { encoding: "utf8", stdio: ["ignore", "pipe", "inherit"] }));

// What has been deployed, newest first, and what each version is
const deployments = wranglerJson(["deployments", "list"])
  .filter((d) => d.versions.length === 1) // skip split (gradual) deployments when choosing a target
  .sort((a, b) => b.created_on.localeCompare(a.created_on));
const versions = new Map(wranglerJson(["versions", "list"]).map((v) => [v.id, v]));
const describe = (id) => {
  if (!versions.has(id)) versions.set(id, wranglerJson(["versions", "view", id])); // older than the list
  const a = versions.get(id).annotations || {};
  return `${id.slice(0, 8)}  ${a["workers/message"] || "(no message)"}`;
};

const status = wranglerJson(["deployments", "status"]);
const live = status.versions.find((v) => v.percentage === 100)?.version_id || status.versions[0].version_id;
const target = opt("--to") || deployments.map((d) => d.versions[0].version_id).find((id) => id !== live);
if (!target) {
  console.error("No earlier deployed version found. Use --to <version-id> (see: npx wrangler versions list).");
  process.exit(1);
}

console.log(`\nEnvironment: ${envName}`);
console.log(`Live now:    ${describe(live)}  (deployed ${status.created_on.slice(0, 16).replace("T", " ")} UTC)`);
console.log(`Go back to:  ${describe(target)}`);
console.log("\nOnly the code goes back. Database, files, settings and secrets stay as they are now.");

// Production always asks: --yes is accepted for other environments only.
if (options.yes && !env) {
  console.error("\n--yes is not accepted for production: type the confirmation.");
}
if (!options.yes || !env) {
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  const answer = await rl.question(`Type "${envName}" to roll back: `);
  rl.close();
  if (answer.trim() !== envName) {
    console.log("Cancelled, nothing changed.");
    process.exit(1);
  }
}

const reason = opt("--reason") || "Rollback";
execFileSync("npx", ["wrangler", "rollback", target, "--message", reason.slice(0, 100), "--yes", ...envArgs], { stdio: "inherit" });

// Check: Cloudflare says the target is live …
const after = wranglerJson(["deployments", "status"]);
const nowLive = after.versions.find((v) => v.percentage === 100)?.version_id;
if (nowLive !== target) {
  console.error(`\nRollback did not take: live version is ${nowLive}.`);
  process.exit(1);
}
console.log(`\nCloudflare: ${target.slice(0, 8)} is live at 100%.`);

// … and the site answers with it (it takes a few seconds to reach every location)
const url = opt("--url");
if (url) {
  let seen = null;
  for (let i = 0; i < 20 && seen !== target; i++) {
    if (i) await new Promise((r) => setTimeout(r, 3000));
    try { seen = (await (await fetch(new URL("/__version", url), { cache: "no-store" })).json()).version; } catch { /* retry */ }
  }
  console.log(seen === target ? `Site: ${url} answers with ${target.slice(0, 8)}.` : `Site: still answering ${seen}; check again in a minute.`);
}

console.log(`
Next steps
  1. Freeze: merge nothing into main until step 2 is done. The next deploy from main would ship the bad code again.
  2. Revert the bad change in Git through the normal flow (fix/ branch, git revert, PR into staging, PR into main).
     That deploy makes the rollback permanent.
  3. If data was damaged, restore the database with D1 Time Travel (see .notes/rollback.md).
  4. Write a short note in .notes/log/.
Open pages reload by themselves within a minute or when their tab is focused (see src/version.js).

To undo this rollback (false alarm, or the end of a rehearsal):
  npm run rollback -- ${env ? `--env ${env} ` : ""}--to ${live}`);
