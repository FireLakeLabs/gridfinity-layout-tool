---
name: release-and-ci
description: 'PR-to-main pipeline on this fork — failed CI checks (Build, Unit Tests Complete, Quality, Conventional Commit), bundle-size (size-limit) failures, PR title rules, editing .github/workflows/*. This fork has no release or deploy pipeline; load this before assuming one exists.'
---

# Release and CI

## When to use

- A PR check is red and you need to diagnose or reproduce it locally.
- Shipping a change: PR title, merge questions.
- Adding or editing anything under `.github/workflows/`.

## Mental model

1. Feature PRs squash-merge to `main`. The **PR title** (validated by `.github/workflows/pr-title.yml` as a conventional commit, lowercase subject) becomes the main commit. An upstream sync is the one exception and merges with a merge commit: see the **fork-maintenance** skill.
2. This fork does not release or deploy. The release-please workflow, the Vercel build scripts and both deployment smoke workflows were removed. `CHANGELOG.md`, `.release-please-manifest.json` and the `version` in `package.json` are still machine-owned, by upstream: they change only through an upstream sync, never by hand.
3. CI is stricter on main than on PRs: PRs run `core` shards plus `generators` shards, main runs the full suite **with coverage thresholds** plus the fail-closed OSV scan. A PR can merge green and still break main.
4. The `generators` shards always run on GitHub's runners here. The self-hosted pool in `ci.yml` is upstream's and stays off while the `SELF_HOSTED_CI` repo variable is unset.
5. The ruleset on main requires `Build`, `Unit Tests Complete` (the `test-gate` job in `ci.yml`), `Quality` and `Conventional Commit`. Change shard counts freely, never rename those jobs. A workflow that should gate merges has to be added to the ruleset as well.
6. Every CI job carries a `release-please--` branch guard. It does nothing on this fork; leave it in place so `ci.yml` keeps merging cleanly from upstream.

The workflow files themselves carry incident-history comments — read them before editing; they explain traps this file only indexes.

## Recipe: diagnose a failed PR check

1. `gh pr checks <pr-number>` — identify the failing context.
2. **Conventional Commit** → the PR _title_ is wrong (bad type or uppercase subject). Edit the title on GitHub; it re-validates on edit, no push needed. Allowed types are listed in `pr-title.yml`.
3. **Quality** → the red step is only an aggregator; every real check runs with `continue-on-error`. Run `gh run view <run-id> --log-failed` and find the earlier step with the failure annotation. A "skipped" check counts as failure and means `pnpm install` died (usually lockfile drift under `--frozen-lockfile`). For what each check enforces and its legitimate unblock, see the **quality-gates** skill.
4. **Unit Tests (shard) / Unit Tests Complete** → reproduce locally:
   ```bash
   pnpm run build:en-locale
   pnpm vitest run --project=generators        # generators shard
   pnpm vitest run --project=unit --project=dom  # core shard
   ```
   `build:en-locale` is mandatory first — `en.json` is generated and gitignored. CI runs vitest with `-u`, so snapshot mismatches can NEVER fail CI; rule them out. See the **testing** skill for the project layout.
5. **Build** at "Check bundle size" → bundle-budget recipe below.

## Recipe: fix a bundle-size failure

1. Reproduce: `pnpm run build && pnpm run size:check`.
2. Budgets live in `package.json`: `startupBudget` (gzip and file count of the JS that `dist/index.html` loads, checked by `scripts/check-startup-budget.ts`), `requestBudget` (file counts, `scripts/check-request-budget.ts`) and the `size-limit` array (Total JS, fetched JSON).
3. Open `bundle-analysis.html` (repo root, emitted by the build) to see what grew.
4. Preferred fix: keep the weight out of eager chunks — dynamic-import it, or check the `advancedChunks` rules in `vite.config.ts` still route it to a lazy chunk. Raising a limit in `package.json` is a last resort and needs justification in the PR.
5. A startup file-count failure means startup code left the startup groups (`startupModules` in `vite.config.ts`).

## Recipe: ship end-to-end

1. Branch off main (protected; PRs only). Pre-commit (`.husky/pre-commit`) does NOT run tests — run `pnpm run test:run` and `pnpm run quality` yourself before pushing.
2. Title the PR as a conventional commit, lowercase subject, scope = the touched slice (recent scopes: baseplate, bin-designer, generation, scan, design-system, deps, ci, api, shared).
3. Wait for the required checks, then squash-merge. Nothing deploys.

## Docker image

`.github/workflows/docker.yml` builds and smokes the self-hosting image on path-filtered PRs. Its publish job targets upstream's GHCR namespace and only runs on a published release, so it never runs here. `scripts/check-docker-parity.test.ts` fails when `vercel.json` and `docker/nginx.conf` disagree, so a header or rewrite change edits both. That test is why `vercel.json` stays: it is the source of truth for redirects, headers and rewrites, even with nothing deployed to Vercel.

## PWA invariants (do not "simplify" these)

| Setting                                                               | Where                    | Why it must stay                                                                                                                                                                                                                                                                          |
| --------------------------------------------------------------------- | ------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `registerType: 'prompt'`, `skipWaiting: false`, `clientsClaim: false` | `vite.config.ts` VitePWA | `smokeGate.ts` activates the waiting SW (SKIP_WAITING), then smokes the new bundle in a hidden iframe served by the now-active SW; on failure the caller unregisters + purges the precache. `autoUpdate` would skip the gate and ship broken bundles straight into users' service workers |
| `globIgnores`: `wwwMigration-*`, `smokeBoot-*`, `version.json`        | `vite.config.ts` workbox | Precaching one-shot chunks caused SW install failures on hash mismatch — the old SW stays in control and no fix can ever reach users                                                                                                                                                      |
| `/sw.js` must-revalidate, `/version.json` no-store                    | `vercel.json` headers    | The smoke gate fetches version.json to detect fresh deploys; caching it strands users on stale versions                                                                                                                                                                                   |

## Traps

| Symptom                                                              | Cause                                                                                                                | Fix                                                                                                          |
| -------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| Main CI red right after a green PR merged                            | Coverage thresholds and fail-closed OSV run only on main                                                             | Coverage step → add tests; OSV → bump/override the vulnerable dep. Not snapshots (CI passes `-u`)            |
| `pnpm install` can't resolve a version visible on npm                | `minimumReleaseAge: 10080` in `pnpm-workspace.yaml` (7-day supply-chain cooldown)                                    | Wait, pin the previous version, or add to `minimumReleaseAgeExclude` with justification per SECURITY.md      |
| Fresh clone: bare `pnpm vitest` fails with lazy-load errors          | `en.json` is generated and gitignored                                                                                | `pnpm run build:en-locale` first                                                                             |
| A PR waits forever on a required check                               | The ruleset names a job that was renamed, or that a path filter skipped                                              | Restore the job name, or drop that check from the ruleset                                                    |
| `Conventional Commit` never reports; the run shows "Startup failure" | A workflow uses `pull_request_target`, which GitHub blocks on public repositories unless an Actions policy allows it | Use `pull_request`, as `pr-title.yml` and `labeler.yml` now do. The error text is only on the run's web page |

For share/collab runtime env vars, see the **share-api-collab** skill. For pre-commit gate internals and unblocks, see **quality-gates**.
