# AGENTS.md: rules of engagement

Rules for any AI agent (and human) working in this repository. Read before changing anything.
How the system fits together: [.notes/architecture.md](.notes/architecture.md).
Commands and dashboard settings: [.notes/deploy-steps.md](.notes/deploy-steps.md).

## The project in one paragraph

A Cloudflare Worker (`src/`) with D1 (database), R2 (files) and KV (settings), in two fully separate
environments: **production** (branch `main`, public) and **staging** (branch `staging`, behind Cloudflare Access).
Cloudflare deploys automatically when those branches change. GitHub refuses direct pushes to both: every change
arrives through a pull request whose `check` job (syntax, migrations, builds, Playwright tests) has passed.

## Workflow (always)

1. Start from an up-to-date `main`: `git switch main && git pull --ff-only`, then `git switch -c <type>/<name>`
   (`feature/`, `fix/`, `docs/`).
2. **Atomic commits**: one logical change per commit, message in the imperative ("Add …", "Fix …") with a
   body that says *why*. Do not mix refactoring, behaviour changes and docs in one commit.
3. Before pushing: `npm run test:e2e` (and `node --check` on changed files). CI is the safety net, not the
   first check.
4. Push the branch; open a PR **into `staging`**. Wait for `check`. Never try to get around a failing check:
   fix the code with a new commit on the same branch.
5. Merge into `staging` once `check` passes, then confirm the staging deploy succeeded.
6. Open the PR **`staging` → `main`**, and **stop**: merging to `main` deploys production and needs the
   human's explicit go-ahead for this change, unless they have already given it for this change.
7. After merging to `main`: confirm the production build succeeded and the footer shows the new version;
   delete the feature branch (remote and local).

A fix for something already in production goes through the same flow. A bad commit is undone with
`git revert` (a new commit), never by rewriting shared history.

## When production is wrong

Follow [.notes/rollback.md](.notes/rollback.md). In short:
- **Propose** a rollback with the evidence (what is broken, since which version); the human decides.
  With their go-ahead: `npm run rollback -- --url <production URL> --reason "…"`. Never pass `--yes` for production.
- Then freeze `main` (merge nothing else) and revert the bad change through the normal flow.
- Never restore the database (Time Travel) without the human's explicit go-ahead: it discards later writes.
- Rehearsing on staging (`npm run rollback -- --env staging`, then the undo command it prints) is fine at any time.
  Propose a rehearsal whenever a change touches the deploy setup (list in `.notes/rollback.md`).

## Never

- Push to `main` or `staging`, force-push, or delete them. Use `--admin` or any ruleset bypass.
- Deploy by hand (`npm run deploy`, `wrangler deploy`) unless the human asks; Git is the deploy path.
- Delete a Cloudflare resource (bucket, namespace, database) soon after a release: older versions still use it,
  and Cloudflare refuses a rollback to them.
- Write to production data: no `wrangler d1 execute --remote` without `--env staging` that changes data,
  no R2/KV writes to production, and `staging:refresh` must only ever read from production. Reading is allowed
  when needed, and only the columns that are needed.
- Copy personal data (names, e-mails, documents) out of production, into staging, logs, tests, commits,
  PRs or chat. Staging data comes only from `npm run staging:refresh` (anonymized).
- Print, commit or paste secrets: `admin-keys.local`, `.dev.vars`, `ADMIN_KEY`, passwords, tokens.
- Point a staging binding in `wrangler.jsonc` at a production resource ID.
- Change Cloudflare dashboard settings, Access, the GitHub ruleset or tokens. Describe the change and let the
  human make it, then record it in `.notes/deploy-steps.md`.
- Use GitHub access beyond this repository. `origin` stays on HTTPS so the restricted token is used, not an
  SSH key that reaches other repositories or organizations.

## Database changes

- Only through a new file in `migrations/` (`NNNN_description.sql`); never edit an applied migration.
- Prefer additive, backward-compatible changes: the previous code version must still work with the new schema,
  because a rollback undoes code but not migrations. Remove columns in a later release.
- The same for the API between pages and server: add fields, do not rename them, for at least one release
  (open pages may run the previous version for a minute).
- Migrations reach staging on the staging merge and production on the `main` merge. Branch previews do not run
  them, so test a migration locally (`npm run db:migrate:local`, `npm run test:e2e`).
- Before a risky migration, say so in the PR and note a restore point:
  `npx wrangler d1 time-travel info cf-playground-db`.

## Tests

- Behaviour changes come with a test in `e2e/` (Playwright), especially anything about access control.
- Tests run against the local Worker with their own data (`scripts/e2e-server.mjs`); they never touch staging
  or production.
- Do not weaken or delete a test to make a change pass. If a test is wrong, fix it in its own commit and say why.

## Documentation

- A change to environments, bindings, the release flow, data handling or who does what updates
  `.notes/architecture.md` (including its change log) **in the same PR**.
- A new manual action (dashboard, secret, user, token) goes into `.notes/deploy-steps.md`.
- New routes, scripts or commands go into `README.md`.
- Notable events (incidents, decisions) get a short file in `.notes/log/YYYY-MM-DD-topic.md`.

## Commits and pull requests

- Commits made by an agent end with a `Co-Authored-By:` line for that agent.
- PR description: what changes, why, how it was tested, and anything the human must do (secrets, settings).
- Keep PRs small. One topic per PR.
