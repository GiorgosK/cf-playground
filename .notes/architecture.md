# Architecture and workflow

A plain overview of how the pieces fit together and how a change travels from a laptop to production.
Commands and dashboard settings are in [deploy-steps.md](deploy-steps.md); this file explains the *why*.

**Keep this file current.** Any change to the environments, the data flow, the release flow or who does what
updates this file in the same pull request (see `AGENTS.md`). Last reviewed: 2026-12-09.

## 1. The pieces

```mermaid
flowchart LR
  U[Browser] --> W[Worker: src/*.js]
  W --> DB[(D1: guests, users, sessions)]
  W --> R2[(R2: guest documents)]
  W --> KV[(KV: banner text)]
  CRON[Cron 03:00 UTC, production only] --> W
```

- **Worker** (`src/`): one small JavaScript program that answers every request: public home page, sign-in,
  the guest list page and its JSON API. It runs on Cloudflare's network; there is no server to manage.
- **D1**: the SQL database (SQLite). Table changes are files in `migrations/`, applied in order.
- **R2**: file storage for uploaded guest documents.
- **KV**: small settings that change without a deploy (the banner).
- **Secrets** (`ADMIN_KEY`) live in Cloudflare, never in Git. User passwords are stored only as hashes.

Each environment has **its own copy of every one of these**. The code reaches them through names
(`env.DB`, `env.FILES`, `env.SETTINGS`); `wrangler.jsonc` decides which real database or bucket a name points
to in each environment. Staging code therefore *cannot* reach production data: it has no binding to it.

## 2. The four places code runs

| | Local | Branch preview | Staging | Production |
|---|---|---|---|---|
| What code | your working copy | any pushed branch | the `staging` branch | the `main` branch |
| Address | `localhost:8787` (tests: `8788`) | `<branch>-cf-playground-staging.kongeo.workers.dev` | `cf-playground-staging.kongeo.workers.dev` | `cf-playground.kongeo.workers.dev` |
| Data | local copy in `.wrangler/` (seed or tests) | **staging data (shared with staging)** | staging data | production data |
| Runs migrations | by hand (`db:migrate:local`) | **no** | yes, on deploy | yes, on deploy |
| Who can open it | you | Cloudflare Access | Cloudflare Access | everyone |
| Gate before it runs | none | **none: built on every push, tests or not** | PR with passing `check` | PR with passing `check` |

### Is the branch preview a dev environment?

Partly. It is the place to **try a branch on real Cloudflare** before it is merged, and to show it to someone
(a link per branch). But it is *not* a separate environment:

- It **shares the staging database, bucket and settings.** Anything you add or delete there, staging sees.
- It is built on every push, **whether the tests pass or not** (the 2026-12-09 bad change got a preview too).
  The tests gate the *merge*, not the preview. Access keeps previews private, so that is acceptable.
- It does **not** run migrations. A branch that adds a migration will fail on its preview until that migration
  reaches the staging database. Test such branches locally; the migration reaches staging on the staging merge.

The real development environment is **local** (`npm run dev`): your own database, fast, and free to break.
Order of use: local → push → preview (quick look on Cloudflare) → staging (the release candidate) → production.

## 3. Release flow: automated vs manual

```mermaid
flowchart LR
  F[feature branch] -->|push: auto| C[check: tests]
  F -->|push: auto| P[preview URL]
  F -->|PR + human merge| S[staging] -->|auto| SW[staging deploy + migrations]
  S -->|PR + human merge| M[main] -->|auto| PW[production deploy + migrations]
```

| Step | Who | What happens |
|---|---|---|
| Write code, run `npm run test:e2e` | **human / agent** | Local only |
| `git push` a branch | **human / agent** | Starts the next two rows |
| Run `check` (syntax, migrations, builds, 16 browser tests) | automatic, GitHub Actions | Result shown on the commit and PR |
| Upload a branch preview | automatic, Workers Builds | Preview URL, staging data |
| Open PR into `staging` | **human / agent** | |
| Block the PR until `check` passes | automatic, GitHub ruleset | Cannot be skipped (bypass list empty) |
| Merge into `staging` | **human** (or agent when delegated) | |
| Migrate staging database, deploy staging Worker | automatic, Workers Builds | `npm run deploy:staging` |
| Look at staging, decide it is ready | **human** | The release decision |
| Open PR `staging` → `main`, merge once `check` passes | **human** (agent only with explicit go-ahead) | |
| Migrate production database, deploy production Worker | automatic, Workers Builds | `npm run deploy` |
| Label the version with its commit (footer shows version and commit) | automatic, `scripts/deploy.mjs` | |
| Check the footer on production | **human** | |
| Open pages switch to the new version | automatic, version check in every page | Reload, or a notice while the user is typing |
| Decide to roll back | **human** | Agents may propose, not decide |
| Roll back the code | **human / agent** | `npm run rollback` (seconds, code only) |
| Revert in Git, restore data if needed | **human / agent** | Through the normal flow; see `rollback.md` |
| Delete expired sessions, log guest count | automatic, daily cron | Production only |

Manual, outside the release flow: creating users and secrets, changing the banner, refreshing staging data,
dashboard settings (Workers Builds, Access, ruleset), renewing the GitHub token. See `deploy-steps.md`.

## 4. Why two pull requests (feature → staging, staging → main)?

They look like the same check twice, and the automated part *is* the same. What differs is what each gate
protects and what has happened between them:

1. **PR into `staging` asks: is this change safe to share?** `check` runs the tests on the change. A failing
   change never touches a shared environment (it stopped the 2026-12-09 bad change here).
2. **Between the two, the change runs for real**: on Cloudflare (not the local simulator), with the real
   migration applied to a real remote database, behind Access, alongside any other changes merged meanwhile.
   Things the tests cannot see show up here: a migration that is slow or fails on existing data, a missing
   secret or binding, a page that works but looks wrong, a feature the owner does not like.
3. **PR `staging` → `main` asks: should production get *this whole set* now?** It is a human release decision,
   it can bundle several features, and `check` runs again on exactly the commit production will get.
   It is also the natural place for a second person (the owner) to approve.

When it is overkill: one developer, tiny changes, no migrations. Then a simpler flow (feature → `main`, with
staging deployed from every PR preview) is fine. It is kept here because the Rocabella setup will have an owner
and AI agents making changes, and production holds personal data: a human look at staging before production is
the cheapest safety step there is. The second `check` costs about one minute.

## 5. Data in staging

### Where staging data comes from

Staging starts empty and is filled by people testing it. To make it realistic, `npm run staging:refresh`
(manual) copies production into staging **anonymized**:

- it reads from production **only** non-personal columns (`id`, `room`, `created_at`, whether a document exists);
- it writes `Guest 12` / `guest12@example.test` instead of names and e-mails;
- every real document becomes one placeholder file;
- users and sessions are **not** copied (staging has its own users).

### Should it be anonymized?

Yes, always. Staging is less protected than production (more people, previews, agents, test scripts, logs),
and for a hotel the data is personal (names, e-mails, possibly passports): under GDPR a staging copy is another
place holding it. Copy the *shape* of the data, never the people.

### Is a refresh essential, and how often?

- Not essential, and **not before every deployment.** Deployments carry code and migrations, not data; staging
  keeps its data between deploys.
- Useful **on demand**: when staging data is stale or too small, before testing a migration on realistic
  volumes, or when a bug in production depends on the data's shape.
- A refresh **replaces** the staging guests, so manual test data there is lost.
- It assumes the staging database schema is at least as new as production's, which is the normal case
  (staging always gets migrations first).

### Can it harm production data?

The Worker itself cannot: each environment's code is bound only to its own database and bucket. The risks are
the tools that hold an **account-wide** login (Wrangler on a laptop, CI, an agent):

| Risk | How it is prevented here |
|---|---|
| A script writes to production by mistake | The refresh script only runs `SELECT` on production; every write has `--env staging`. Commands that touch production are named explicitly (`--remote` without `--env`) and reviewed before running |
| A migration destroys data on deploy | Migrations run on staging first (staging merge); prefer additive changes (add column, copy, remove later in a separate release); `npx wrangler d1 time-travel info cf-playground-db` (note the bookmark) or `npx wrangler d1 export cf-playground-db --remote --output backup.sql` before a risky one |
| Bad code deployed | Tests + two gates; `npx wrangler rollback` for code |
| Data lost anyway | D1 **Time Travel** restores a database to any minute in the last days (7 days on the free plan, 30 paid): `npx wrangler d1 time-travel restore cf-playground-db --timestamp …` (or `--bookmark …`) |
| Staging connected to the live database | Not possible by design: separate databases. Never point a staging binding at a production ID |
| Personal data leaking via staging | Anonymized refresh only; Access on staging and previews |

Rule of thumb: production data is **read, never written**, by anything except the production Worker and its
deploy-time migrations.

## 6. When production is wrong: rollback

Every deploy keeps the previous versions on Cloudflare, each labelled with its Git commit. `npm run rollback`
puts the previous one back in seconds, without a build. It changes the **code only**: database, files, settings
and secrets stay as they are, which is why migrations must be additive. Pages already open in browsers check
`/__version` and reload themselves, and HTML is never cached, so nobody keeps running the bad version.
Git is then brought in line with a normal revert, and `main` is frozen until that is done.
Full procedure, kinds of problems, data restore and porting to another app: [rollback.md](rollback.md).

## 7. Change log of this document

- 2026-12-09: rollback (section 6), version labels and the version check in pages; 16 tests.
- 2026-12-09: first version (environments, previews, automated vs manual, two PRs, staging data).
