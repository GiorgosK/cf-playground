#!/usr/bin/env node
// Deploys the Worker, labelling the new version with the Git commit it was built from, so that
// `wrangler deployments list`, the rollback script and the page footer can say which commit is live.
//
//   node scripts/deploy.mjs                    production: migrations, then deploy
//   node scripts/deploy.mjs --env staging      staging: migrations, then deploy
//   node scripts/deploy.mjs --env staging --preview
//                                              branch preview: upload a version only (no migrations, no deploy)
//
// Used by the npm scripts that Workers Builds runs (deploy, deploy:staging, preview:staging).
import { execFileSync } from "node:child_process";

const args = process.argv.slice(2);
const env = args.includes("--env") ? args[args.indexOf("--env") + 1] : null;
const preview = args.includes("--preview");
const envArgs = env ? ["--env", env] : [];

const git = (...a) => {
  try { return execFileSync("git", a, { encoding: "utf8" }).trim(); } catch { return ""; }
};
const sha = process.env.WORKERS_CI_COMMIT_SHA?.slice(0, 7) || git("rev-parse", "--short", "HEAD") || "unknown";
// GitHub merge commits say "Merge pull request #N from …"; the pull request title is the first line of the body.
let subject = git("log", "-1", "--format=%s") || "no commit message";
if (subject.startsWith("Merge pull request")) subject = `${subject.split(" from ")[0]}: ${git("log", "-1", "--format=%b").split("\n")[0]}`;
subject = subject.slice(0, 100);
const label = ["--tag", sha, "--message", `${sha} ${subject}`];

const wrangler = (a) => execFileSync("npx", ["wrangler", ...a], { stdio: "inherit" });

if (preview) {
  wrangler(["versions", "upload", ...envArgs, ...label]);
} else {
  wrangler(["d1", "migrations", "apply", "DB", "--remote", ...envArgs]);
  wrangler(["deploy", ...envArgs, ...label]);
}
