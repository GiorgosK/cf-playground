# Deploy steps and manual actions

How this project was set up and how a change reaches production. Everything marked **Manual** is done by hand
(dashboard, terminal or GitHub) and is not in the code. This repository is public: no secret values here.

## One-time setup (manual actions)

### Cloudflare account

| # | Action | Where | Notes |
|---|---|---|---|
| 1 | Create a Cloudflare account | dash.cloudflare.com | Free plan |
| 2 | Add a payment method, subscribe to **R2** and **Zero Trust (Free)** | Dashboard → R2; Dashboard → Zero Trust | Both free at this size, but they ask for a card |
| 3 | Log Wrangler in | Terminal: `npx wrangler login` | Opens the browser; the login is stored in `~/.config/.wrangler/` |

### Cloudflare resources (created once with Wrangler)

Their IDs are written in `wrangler.jsonc`.

```bash
npx wrangler d1 create cf-playground-db
npx wrangler d1 create cf-playground-db-staging
npx wrangler r2 bucket create cf-playground-files
npx wrangler r2 bucket create cf-playground-files-staging
npx wrangler kv namespace create cf-playground-settings
npx wrangler kv namespace create cf-playground-settings-staging
```

### Secrets and settings (manual, per environment)

| Action | Command | Notes |
|---|---|---|
| Admin key, production | `npx wrangler secret put ADMIN_KEY` | Values kept only in `admin-keys.local` (ignored by Git) |
| Admin key, staging | `npx wrangler secret put ADMIN_KEY --env staging` | Different value from production |
| Banner text, production | `npx wrangler kv key put banner "…" --binding SETTINGS --remote` | Changes without a deploy |
| Banner text, staging | same, plus `--env staging` | |
| Users, production | `npm run user:create -- <name>` | After the deploy that added the users table; password kept in `admin-keys.local` |
| Users, staging | `npm run user:create -- <name> --env staging` | Separate users and passwords from production |
| First database migrations | `npm run db:migrate:remote`, `npm run db:migrate:staging` | Only the first time; afterwards the deploy commands run them |

### Workers Builds (manual, Cloudflare dashboard)

| Worker | Setting | Value |
|---|---|---|
| `cf-playground` (production) | Settings → Builds → Connect | Repository `GiorgosK/cf-playground` |
| | Production branch | `main` |
| | Builds for non-production branches | **Off** |
| | Deploy command | `npm run deploy` |
| `cf-playground-staging` | Settings → Builds → Connect | Same repository |
| | Production branch | `staging` |
| | Builds for non-production branches | **On** |
| | Deploy command | `npm run deploy:staging` |
| | Version command (other branches) | `npm run preview:staging` |

### Cloudflare Access on staging (manual, dashboard)

Worker `cf-playground-staging` → Settings → Domains & Routes → Manage Worker access:
- **Scope: All traffic.** "Previews only" leaves the main staging address public.
- **Policy: Cloudflare account → Allow** (only members of this Cloudflare account).
- Never on production.

### GitHub (manual)

| Action | Where | Notes |
|---|---|---|
| Make the repository **public** | Settings → General → Danger Zone | Rulesets are enforced on private repositories only with a paid GitHub Team organization |
| Ruleset `protect-main-staging`, **Active** | Settings → Rules → Rulesets | Targets: **Include default branch** and **`staging`** (without a target it applies to nothing) |
| | Rules | Restrict deletions; Block force pushes; Require a pull request (0 approvals); Require status checks: `check` |
| Fine-grained token for tools | Profile → Settings → Developer settings → Fine-grained tokens | Owner GiorgosK, only `cf-playground`; Contents RW, Pull requests RW, Actions R, Commit statuses R, **Workflows RW** (needed to push changes under `.github/workflows/`); 30 days |
| Give it to `gh` | `gh auth login --with-token`, paste, Enter, **Ctrl+D** | It shows no prompt while waiting for the token |
| Keep `origin` on **HTTPS** | `git remote set-url origin https://github.com/GiorgosK/cf-playground.git` | An SSH remote uses the SSH key, which reaches every repository and organization |

## Releasing a change (every time)

```mermaid
flowchart LR
  F[feature branch] -->|push| C[GitHub check + preview URL]
  F -->|pull request| S[staging] -->|Workers Builds| SW[staging Worker]
  S -->|pull request| M[main] -->|Workers Builds| PW[production Worker]
```

1. `git switch main && git pull`, then `git switch -c feature/<name>`; commit in small steps.
2. `git push -u origin feature/<name>`: GitHub runs `check`; Cloudflare uploads a preview at
   `https://<branch>-cf-playground-staging.kongeo.workers.dev` (staging data, behind Access).
3. Pull request into staging: `gh pr create --base staging --head feature/<name>`. It stays **BLOCKED** until
   `check` passes. Merge: `gh pr merge <n> --merge`. Cloudflare runs staging migrations and deploys staging. Check https://cf-playground-staging.kongeo.workers.dev
   (footer shows the version).
4. Pull request staging → main: `gh pr create --base main --head staging`. It stays **BLOCKED** until `check` passes.
5. Merge: `gh pr merge <n> --merge`. Cloudflare runs production migrations and deploys production. Check the footer
   on https://cf-playground.kongeo.workers.dev.
6. Delete the branch: `git push origin --delete feature/<name> && git branch -d feature/<name>`.

A direct `git push` to `main` or `staging` is refused by GitHub (`GH013: Repository rule violations`).
`staging` does not get the merge commits of `main`; that is expected and harmless, since every change reaches
`main` through `staging`.

## Other operations (manual, on demand)

| Task | Command |
|---|---|
| Refresh staging with anonymized production data | `npm run staging:refresh` (users and sessions are not copied) |
| Reset a password (signs the user out everywhere) | `npm run user:create -- <name> [--env staging]` |
| Roll back production code | `npm run rollback -- --url https://cf-playground.kongeo.workers.dev --reason "…"`, then revert in Git. Code only; procedure in [rollback.md](rollback.md) |
| Live logs | `npx wrangler tail [--env staging]` |
| See what is deployed | `npx wrangler deployments list [--env staging]` |
