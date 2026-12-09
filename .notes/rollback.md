# Rollback: when production is wrong

How to put production back to the last good state quickly, and what it means for people who have the app open.
Written to be reused in other apps (see "Porting" at the end). Rehearsed on this project: see the log entry
of 2026-12-09 in `log/`.

## The idea in three layers

| Layer | What goes back | How | Time |
|---|---|---|---|
| **Code** | the Worker version | `npm run rollback` (Cloudflare keeps every version; no build) | seconds |
| **Open browsers** | pages already loaded with the bad version | they notice the version change and reload | within a minute, or on tab focus |
| **Data** (only if damaged) | the database | D1 Time Travel restore | minutes, loses later writes |

Then **Git is brought in line** with a normal revert through the release flow, so the next deploy does not bring
the bad code back.

## The procedure

| # | Who | Step |
|---|---|---|
| 1 | human | **Decide.** Production is broken after a deploy (errors, wrong behaviour, a leak). Roll back first, investigate after. An agent may *propose* a rollback; a human says go. |
| 2 | human / agent | `npm run rollback -- --url https://cf-playground.kongeo.workers.dev --reason "what is wrong"`. It shows the live version and the one it goes back to (with commits), asks you to type `production`, rolls back, checks Cloudflare and the site. Staging: `--env staging` (no `--url`: Access blocks the check). |
| 3 | automatic | Open pages reload themselves (or show a "new version" notice if the user is typing). New visitors get the old version at once (HTML is never cached). |
| 4 | human | **Freeze `main`**: merge nothing until step 5 is done. Production now differs from Git; the next deploy from `main` would ship the bad code again. |
| 5 | human / agent | **Revert in Git**: `git switch -c fix/revert-<topic> origin/main`, `git revert <bad commit>` (or `git revert -m 1 <merge commit>` to take back a whole release), PR into `staging`, merge, PR into `main`, merge. The deploy makes the rollback permanent with a new version. Open pages reload once more (same content). |
| 6 | human | If data was damaged: see "Data" below. |
| 7 | human / agent | Short note in `.notes/log/` (what broke, why tests missed it, the test that now covers it). |

To undo a rollback (it was a false alarm): run the `npm run rollback -- --to …` command the script printed at the end.

## Which kind of problem?

| Problem | Do |
|---|---|
| Bad code, no database change | Rollback, then revert. The common case. |
| Bad code with an **additive** migration (new table or column) | Rollback is safe: the old code ignores the new column. Revert the code; leave the migration or remove it later with a new migration. |
| Bad code with a **destructive** migration (dropped or renamed column) | Rollback alone may not work: the old code expects the old schema. Restore the database (below) or ship a fix forward. This is why migrations must be additive: drop things only a release later. |
| Bad code that **wrote wrong data** | Rollback first (stop the damage), then repair the rows with a migration or script, or restore the database. |
| Wrong secret or setting (KV, banner) | Not a rollback: set the old value again (`wrangler secret put`, `wrangler kv key put`). |
| A bad branch preview or staging | Nothing urgent: fix through the normal flow. Staging can be rolled back the same way for practice. |

## Data: D1 Time Travel

A rollback never touches data. If data must go back:

```bash
npx wrangler d1 time-travel info cf-playground-db                      # current bookmark (note it before risky deploys)
npx wrangler d1 time-travel restore cf-playground-db --timestamp 2026-12-09T09:00:00Z   # or --bookmark …
```

- Retention: 7 days on Workers Free, 30 days on Workers Paid.
- A restore **throws away every write after that moment** (new guests, sign-ins). Prefer repairing specific rows
  when only some data is wrong. The restore itself prints a bookmark to undo it.
- R2 files and KV values have no Time Travel: bad code must never delete files; keep files until a later cleanup.

## People who already have the bad version open

What they have is the HTML page and its script, loaded before the rollback. Their requests now reach the old
(rolled-back) Worker. Three things keep this safe:

1. **HTML is never cached** (`cache-control: no-store`, set in `src/version.js`). A reload or a new visit always
   gets the live version; there is nothing stale to clear.
2. **Pages check their version** (`versionCheckScript` in `src/pages.js`): on tab focus, on return to the tab and
   every minute they ask `/__version`. If another version is live they reload, or, if the user has typed something,
   show "A new version of this app is live … Reload", so no input is lost. Works the same after a normal deploy.
3. **The API stays compatible for one release.** For a minute or so an old page may call the new server, or a new
   page the old one. Add fields rather than rename them; make the server accept both shapes for one release.

Forcing it harder, if ever needed:
- Lower the check interval, or have the server answer API calls from an outdated page with `409` and a
  "reload" instruction (the `x-app-version` header on every response makes this easy to add).
- `Clear-Site-Data: "cache"` on a response wipes that site's HTTP cache in the browser; `"storage"` also clears
  local storage and **service workers**. Only for emergencies (it also clears things users want kept).
- An app with a **service worker** (PWA, offline mode) needs its own update path: the new worker must call
  `skipWaiting()` and the page reload on `controllerchange`, or the old code can survive reloads. This project has none.
- Static files (CSS, JS bundles) should have content-hashed names and long caching; the old files must stay
  available for a while after a deploy so open pages can still load them. This project has none (everything is inline).

## Limits to know

- Cloudflare keeps the **last 100 versions**; versions older than 30 days may be deleted and cannot be rolled back to.
- A rollback is **refused** if the old version uses an R2 bucket, KV namespace or queue that no longer exists
  (so do not delete resources right after a release), or across Durable Object class changes.
- A rollback goes back to the old version's code *with today's resources*: data structure changes since then
  are the risk (see the table above).
- During a gradual deployment (two versions at once) the rollback replaces both with the chosen version.

## Rehearse it (on staging)

A rollback is used when production is broken and people are waiting: the worst moment to find out that the
script or the setup no longer works. A rehearsal is a fire drill: the same rollback, done calmly on staging,
then undone. It takes about five minutes and changes no data.

### When

1. **After changing the deploy setup.** The rollback depends on how versions are built, labelled and connected.
   "Deploy setup" means any of these:

   | Change | What it can break |
   |---|---|
   | The deploy scripts: `scripts/deploy.mjs`, or the npm scripts `deploy`, `deploy:staging`, `preview:staging` | Versions without a commit label: the rollback can no longer tell you which commit you go back to |
   | Workers Builds settings in the dashboard (build or deploy command, branch) | Same; or deploys that skip the labelling |
   | Bindings in `wrangler.jsonc`: a database, bucket or namespace added, renamed or removed | Cloudflare refuses a rollback to a version whose bucket or namespace no longer exists |
   | The rollback script itself, or a Wrangler upgrade | The script reads Wrangler's `--json` output; a format change breaks it |
   | Who is logged in to Wrangler (account, token) | The rollback fails for lack of permission |
   | The version check in pages (`src/version.js`, `versionCheckScript`) | Open pages no longer follow a rollback |

   Rehearse once the change has reached staging, before it goes to production.
2. **Before relying on it in a new project** (for example Rocabella): the first rehearsal proves that the pieces
   were ported correctly.
3. **Otherwise every few months**, so that whoever has to do it for real has done it once.

### Steps

| # | Do | You should see |
|---|---|---|
| 0 | `git switch staging && git pull` | The scripts you rehearse with are the ones staging (and the next release) has, not an older copy from `main` |
| 1 | Open https://cf-playground-staging.kongeo.workers.dev (Access login) and note the footer | `staging · version aaaaaaaa · commit 1111111` (the latest staging deploy) |
| 2 | `npm run rollback -- --env staging --reason "Rehearsal"` | `Live now:` and `Go back to:` with their commits. Then type `staging` |
| 3 | Wait for the script to finish | `Cloudflare: bbbbbbbb is live at 100%.` and, at the end, `To undo this rollback: npm run rollback -- --env staging --to aaaaaaaa-…` |
| 4 | Look at the staging tab from step 1, without touching it | Within a minute it reloads by itself; the footer shows the older version and commit |
| 5 | Copy the undo command the script printed and run it **exactly as printed** (no variables, no editing). Check that the first line says `Environment: staging` before you type `staging` | `Cloudflare: aaaaaaaa is live at 100%.` |
| 6 | Look at the staging tab again | It reloads once more; the footer is back to step 1 |

If any step does not look like this, fix it before the next production release, and note it in `.notes/log/`.
Typical failures: "(no message)" next to recent versions (labelling broke: check the deploy scripts),
"Rollback did not take" or a Cloudflare refusal (bindings or permissions), the tab not reloading (version check).

Side effect: for a few minutes staging runs the older code. Tell anyone testing on staging at that moment.

Safety built into the script: it stops on any argument it does not understand (it never falls back to
production), and production always asks you to type `production`; `--yes` only works on staging.
Why: see `log/2026-12-09-accidental-production-rollback.md`.

## Porting to another app (e.g. Rocabella)

Generic pieces, in the order to add them:

| Piece | Here | Needed for |
|---|---|---|
| Version identity: `version_metadata` binding (`CF_VERSION`) | `wrangler.jsonc` | everything below |
| Label versions with the Git commit on deploy | `scripts/deploy.mjs`, npm scripts `deploy`, `deploy:staging`, `preview:staging` | knowing what to roll back to |
| `/__version` endpoint, `x-app-version` header, HTML `no-store` | `src/version.js`, wrapped around the router in `src/index.js` | open pages and checks |
| Page snippet that compares versions and reloads | `versionCheckScript` in `src/pages.js` | people with the app open |
| Tests for the snippet (simulated new version) | `e2e/version.spec.js` | keeping it working |
| Rollback script | `scripts/rollback.mjs`, `npm run rollback` | the procedure |
| This document, plus rules in `AGENTS.md` | `.notes/rollback.md` | the people |

Adapting:
- **Not a Worker** (a VPS, Pages, a PHP host): the same three layers apply. Code: keep the previous build and switch
  back (symlinked release folders, the host's "redeploy previous", or `git revert` + deploy). Version identity:
  write the commit hash into the build (an env var or a `version.txt`) and serve it at `/__version`.
- **App with a framework or bundler**: put the snippet in the main layout; make sure HTML is not cached by the CDN
  and assets have hashed names.
- **Staff app open all day** (likely for a hotel): the "do not reload while typing" rule matters most; keep it.
- **Several Workers or a separate API**: give each its own version and roll back together, newest dependency last.
