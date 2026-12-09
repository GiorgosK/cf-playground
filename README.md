# CF Playground

A practice project to learn Cloudflare Workers, D1, R2, KV and a Git-based staging → production workflow,
with the same building blocks as the Rocabella app. All data is invented.

## What is in it

| Path | What it is |
|---|---|
| `src/index.js` | Entry point: routing (below) and the daily cron |
| `src/auth.js` | Sign-in: PBKDF2 password hashes, sessions in D1, HttpOnly cookie |
| `src/guests.js` | Guests API: D1 rows, documents in R2, delete with the admin key |
| `src/pages.js`, `src/http.js` | HTML pages and response helpers |
| `src/version.js` | `/__version`, the `x-app-version` header and no caching of HTML, so open pages follow deploys and rollbacks |
| `wrangler.jsonc` | Settings for **production** (top level) and **staging** (`env.staging`), each with its own bindings |
| `migrations/` | Database changes, applied in order with `wrangler d1 migrations apply` |
| `seed.sql` | Sample rows for a local database |
| `scripts/deploy.mjs` | Deploy (or branch preview) that labels the version with its Git commit; run by Workers Builds |
| `scripts/rollback.mjs` | `npm run rollback`: put the previous version back live, with checks |
| `scripts/create-user.mjs` | Creates a user or resets a password; only the hash reaches the database |
| `scripts/refresh-staging.mjs` | Copies production to staging with names, e-mails and documents replaced |
| `.github/workflows/checks.yml` | Checks on every push and pull request: syntax, migrations, build for both environments, end-to-end tests |
| `e2e/`, `playwright.config.js` | End-to-end tests (Playwright, Chromium) against the Worker running locally |
| `scripts/e2e-server.mjs` | Starts the Worker for the tests with a fresh local database, a test user and a banner |
| `.dev.vars.example` | Local secrets template; copy to `.dev.vars` (never committed) |
| `AGENTS.md` (`CLAUDE.md`) | Rules of engagement and workflow for AI agents and humans |
| `.notes/` | Architecture overview, deploy steps and manual actions, log of notable events |

## Pages and access

| Path | Who | What |
|---|---|---|
| `/` | everyone | Public home page with a banner from KV |
| `/login`, `/logout` | everyone | Sign in with username and password; sign out |
| `/app` | signed-in users | Guest list, add guests, upload documents |
| `/__version` | everyone | Which version is live (JSON); open pages use it to reload after a deploy or rollback |
| `/api/guests…` | signed-in users | JSON API (DELETE also with the `x-admin-key` header, for scripts) |

POST, PUT and DELETE from another site's page are refused (Origin check), and the session cookie is
`HttpOnly; Secure; SameSite=Lax`. Users and sessions are per environment: staging users are not production users.

## Two environments, nothing shared

|  | Production | Staging |
|---|---|---|
| Worker | `cf-playground` | `cf-playground-staging` |
| Database (D1, `env.DB`) | `cf-playground-db` | `cf-playground-db-staging` |
| Files (R2, `env.FILES`) | `cf-playground-files` | `cf-playground-files-staging` |
| Settings (KV, `env.SETTINGS`) | `cf-playground-settings` | `cf-playground-settings-staging` |
| Secret `ADMIN_KEY` | its own value | its own value |
| Cron | daily 03:00 UTC | off |
| Preview URLs | off (would use production data) | on |
| Who can open it | public | Cloudflare Access (named e-mails) |
| Deployed from Git branch | `main` | `staging` |

## The workflow

```mermaid
flowchart LR
  A[Feature branch] -->|push| C{GitHub checks}
  A -->|push| P[Preview URL on staging Worker]
  A -->|pull request| S[staging branch]
  S -->|Workers Builds| SW[Staging Worker + staging data]
  S -->|pull request| M[main branch]
  M -->|Workers Builds| PW[Production Worker]
```

1. Work on a branch: `git switch -c my-change`, commit, push. GitHub runs the checks; Cloudflare uploads a
   **preview version** of the staging Worker with its own URL (protected by Access). The preview shares the
   staging data and is built whether the tests pass or not.
2. Open a pull request into `staging`. GitHub blocks it until `check` (including the end-to-end tests) passes.
   Merge it: Cloudflare runs migrations on the staging database and deploys the staging Worker.
3. When staging looks right, open a pull request `staging` → `main`. It is blocked the same way. Merge it:
   Cloudflare runs migrations on the production database and deploys production.
4. Something wrong in production? `npm run rollback` puts the previous version back in seconds; then revert in Git
   through the same flow. Procedure: [.notes/rollback.md](.notes/rollback.md).

`main` and `staging` both refuse direct pushes; every change goes through a pull request with a passing `check`.

How it all fits together, what is automated and what is manual, and how staging data is handled:
[.notes/architecture.md](.notes/architecture.md). Full setup, manual actions and the release checklist:
[.notes/deploy-steps.md](.notes/deploy-steps.md). Rules for agents: [AGENTS.md](AGENTS.md).

## Run locally

```bash
npm install
cp .dev.vars.example .dev.vars
npm run db:migrate:local   # create the tables in a local copy of D1 (.wrangler/)
npm run db:seed:local      # add sample rows
USER_PASSWORD=local-pass-123 npm run user:create -- demo --local   # a user to sign in with
npm run dev                # http://localhost:8787, local D1, R2 and KV, no account needed
```

Trigger the cron locally: `npx wrangler dev --test-scheduled`, then open `http://localhost:8787/__scheduled?cron=0+3+*+*+*`.

## Tests

```bash
npx playwright install chromium   # once
npm run test:e2e                  # starts the Worker on port 8788 with its own data in .wrangler/e2e
npx playwright test --ui          # the same, with a window to watch and step through the tests
```

The tests click through the real pages in a browser: public page, sign-in and sign-out, adding guests,
uploading a document, name escaping, and that the API refuses anonymous and cross-site requests. They run in
GitHub Actions as part of `check`, so a pull request to `staging` or `main` cannot be merged while a test fails. On failure,
the HTML report is attached to the Actions run (`playwright-report`).

## Everyday commands

| Task | Command |
|---|---|
| Deploy staging by hand | `npm run deploy:staging` |
| Deploy production by hand (prefer Git) | `npm run deploy` |
| Create a user or reset a password | `npm run user:create -- <name> [--env staging]` (prints a generated password once) |
| Refresh staging with anonymized production data | `npm run staging:refresh` (users and sessions are not copied) |
| Change the banner without a deploy | `npx wrangler kv key put banner "Text" --binding SETTINGS --remote [--env staging]` |
| Set a secret | `npx wrangler secret put ADMIN_KEY [--env staging]` |
| Delete a guest | `curl -X DELETE -H "x-admin-key: …" https://…/api/guests/ID` |
| See versions and deployments | `npx wrangler deployments list [--env staging]` |
| Roll back production | `npm run rollback -- --url https://cf-playground.kongeo.workers.dev --reason "…"` (see [.notes/rollback.md](.notes/rollback.md)) |
| Rehearse a rollback on staging | `npm run rollback -- --env staging`, then the undo command it prints (see [.notes/rollback.md](.notes/rollback.md#rehearse-it-on-staging)) |
| Live logs | `npx wrangler tail [--env staging]` |
| Query a database | `npx wrangler d1 execute DB --remote [--env staging] --command "SELECT …"` |

Rollback changes the code only. Database migrations are not undone: write a new migration instead.

## Cloudflare dashboard settings (not in code)

- **Workers Builds, production** (`cf-playground`): production branch `main`, deploy command `npm run deploy`,
  builds for other branches **off**.
- **Workers Builds, staging** (`cf-playground-staging`): production branch `staging`, deploy command
  `npm run deploy:staging`, builds for other branches **on** with `npm run preview:staging`.
- **Access on staging**: Worker `cf-playground-staging` → Settings → Domains & Routes → enable Cloudflare Access
  for workers.dev and preview URLs.
