# 2026-12-09: production rolled back by accident during a staging rehearsal

## What happened

- Claude was rehearsing a rollback on staging and ran the printed undo command through a shell variable:
  `node scripts/rollback.mjs $UNDO --yes`, with `UNDO="--env staging --to d88f87ea-…"`.
- zsh does not split unquoted variables, so the script received `--env staging --to d88f87ea-…` as **one**
  argument. It did not recognise it, ignored it, and used its defaults: **production**, previous version.
- `--yes` skipped the confirmation. At 10:51 UTC production went from `255cb657` (commit `17c6f56`) back to
  `06ccb61d` (commit `5b3fd03`).
- Seen in the script's own output ("Live now: 255cb657 … Go back to: 06ccb61d"), and undone about a minute later
  with `npm run rollback -- --to 255cb657-… --url …`, confirmation typed. The staging undo was then done correctly.

## Impact

None for visitors: `06ccb61d` and `255cb657` run the same code (the release in between was the bad greeting
and its revert). Open pages reloaded twice. No data involved.

## Causes

1. The script ignored arguments it did not know instead of stopping.
2. The default environment is production, so "ignored" meant "production".
3. `--yes` was accepted for production. AGENTS.md already said never to use it there; the script did not enforce it.
4. Running a command through a variable instead of pasting it as printed.

## Fixes

- The script now stops on any unknown or incomplete argument, and production always asks for the typed
  confirmation, `--yes` or not. Tested: the mangled argument from this incident is refused (exit 2).
- `rollback.md`: run the printed undo command exactly as printed; read the `Environment:` line before confirming.

## Lesson

The rehearsal did its job: it found a dangerous weakness on a calm day. Safety rules that only live in a document
(AGENTS.md: "never --yes for production") should also be enforced by the tool.
