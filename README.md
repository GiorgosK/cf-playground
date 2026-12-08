# CF Playground

A practice project to learn Cloudflare Workers, D1 and the Git-based deploy workflow,
with the same building blocks as the Rocabella app. All data is invented.

## What is in it

| Path | What it is |
|---|---|
| `src/index.js` | The Worker: an HTML page, a JSON API (`/api/guests`) and a daily scheduled task |
| `wrangler.jsonc` | Worker settings: name, D1 binding (`env.DB`), cron schedule, variables |
| `migrations/` | Database changes, applied in order with `wrangler d1 migrations apply` |
| `seed.sql` | Sample rows for a local database |

## Run locally

```bash
npm install
npm run db:migrate:local   # create the tables in a local copy of D1 (.wrangler/)
npm run db:seed:local      # add sample rows
npm run dev                # http://localhost:8787
```

To trigger the scheduled task locally: `npx wrangler dev --test-scheduled`, then open
`http://localhost:8787/__scheduled?cron=0+3+*+*+*`.

## Deploy

Deploys run from GitHub through Cloudflare Workers Builds: every push to `main` builds and deploys.
The deploy command applies pending database migrations first, then deploys the Worker:

```bash
npm run deploy   # wrangler d1 migrations apply DB --remote && wrangler deploy
```

## Roadmap

1. Worker, D1 and local development
2. Deploys from GitHub (Workers Builds)
3. Staging and production environments from the same code
4. Pull request previews, rollback
5. Anonymized copy of production data into staging
6. Optional: R2 files, Cloudflare Access on staging
