# 2026-12-09: the tests stop a bad change

What happened, as a record of the workflow working.

1. Commit e74ee94 "Load the guest list without sign-in while debugging" was pushed without running the tests
   locally. It let anyone read every guest's name and e-mail from `/api/guests`.
2. PR #6 into `staging`: the `check` job failed on the end-to-end test
   `not signed in › the API refuses to list guests` (expected 401, received 200). GitHub showed
   "Merging is blocked", and `gh pr merge` was refused: "the base branch policy prohibits the merge".
3. Staging and production never ran the change. Only the branch preview on the staging Worker did, behind
   Access. Production kept answering 401 to anonymous requests.
4. Fix: a revert commit on the same PR (the history keeps both). The tests passed locally, then in CI, and the
   PR went through staging → main as usual.

Lessons:
- Protecting `staging` as well as `main` stops a bad change at the first gate, before any shared environment.
- Run `npm run test:e2e` before pushing; CI is the safety net, not the first check.
- Keep the ruleset's bypass list empty, so nobody (admins included) can merge past a failing `check`.
