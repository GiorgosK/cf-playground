# 2026-12-09: rollback of a bad production release (rehearsal)

A deliberate bad release, to test the procedure in [../rollback.md](../rollback.md) end to end.

## What went wrong

- Commit ec4dfcf "Greet visitors with the hotel name" changed the home heading to `Welcome to {{hotel_name}}`.
  There is no hotel name setting, so every visitor saw the raw placeholder.
- **All 16 tests passed**: the test only checked that the heading contains "Welcome". It went through
  PR #12 (staging) and PR #13 (main) and became production version `420313fd` (commit `bb7a0ed`).

## What happened, with times

Two browser tabs were open on production with the bad version: tab A on the home page, tab B on the login page
with a username typed but not sent.

| Time | Event |
|---|---|
| 0 s | `npm run rollback -- --url https://cf-playground.kongeo.workers.dev --reason "…"`; confirmation typed: `production` |
| 15 s | Script: Cloudflare has `06ccb61d` (commit `5b3fd03`, PR #11) live at 100%, and the site answers with it |
| +45 s | Tab A, untouched, reloaded by itself (once-a-minute check): heading "Welcome", footer version `06ccb61d` |
| on focus | Tab B showed "A new version of this app is live. Save what you are typing, then Reload"; the typed username was kept |

New visitors got the good version as soon as the rollback was done (HTML is never cached).

## Afterwards

1. `main` frozen (nothing merged) until the revert.
2. Branch `fix/revert-home-greeting`: `git revert ec4dfcf`, a new test (no `{{`/`}}` on public pages; it fails on the
   bad change), this note. Through PR into staging and PR into main as usual.
3. The deploy made the rollback permanent with a new version; open pages reloaded once more.
4. No data was involved, so no database restore.

## Lessons

- Tests that check "contains" can miss broken text. The new test looks for unfilled placeholders on public pages.
- The human look at staging (between the two PRs) is exactly where this would have been caught: the heading was
  wrong on the staging page too. In this rehearsal the release was pushed through without that look on purpose.
- The rollback itself took about 15 seconds including checks; open pages followed within a minute.
