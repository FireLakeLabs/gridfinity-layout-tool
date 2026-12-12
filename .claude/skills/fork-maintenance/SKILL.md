---
name: fork-maintenance
description: 'This repo is the FireLakeLabs fork of andymai/gridfinity-layout-tool. Load when syncing from upstream, resolving a sync conflict, opening or merging a PR (which repo it targets, which merge method), or when something expects the release workflow, the Vercel deploy scripts or the deployment smoke workflows, which this fork removed.'
---

# Fork maintenance

## Facts

- `origin` is the fork, and all work lands there. `upstream` is the original project and is fetch-only: its push URL is disabled on purpose.
- Never open a PR, an issue or a comment on upstream. `gh` targets a fork's parent unless told otherwise, so a fresh clone needs `gh repo set-default FireLakeLabs/gridfinity-layout-tool` before its first `gh pr create`.
- A ruleset protects main: a PR is required, with the checks named in the **release-and-ci** skill, and force pushes are blocked.
- Feature PRs squash-merge. An upstream sync merges with a **merge commit**. A squash would drop upstream's commits from the fork's history, and every later sync would then conflict on changes it already contains.
- Nothing is hosted. Development is local; AWS hosting is planned and not started.

## What the fork removed, and what it kept

Removed, because they only served upstream's Vercel deployment:

```
.github/workflows/release.yml
.github/workflows/smoke-preview.yml
.github/workflows/smoke-postpromote.yml
.claude/skills/manual-deploy/
scripts/release-window.sh
scripts/release-window.test.ts
scripts/vercel-build.sh
scripts/vercel-ignore.sh
scripts/vercel-install.sh
```

The three build command keys were also dropped from `vercel.json`.

Kept on purpose, although Vercel-shaped, because the app or its tests depend on them. Replacing them is the AWS port, not a cleanup:

- `.vercelignore` excludes API tests and source maps. The function file test checks it.
- `vercel.json`: redirects, headers and rewrites. `scripts/check-docker-parity.test.ts` holds the Docker nginx config to it.
- `api/`: the server. It is written against Vercel's function runtime and Blob store.
- The remaining `@vercel/*` runtime packages.

Upstream’s six factory workflows live in `.github/upstream-workflows/` for the workflow tests. Keep them outside Actions because they require upstream’s GitHub App and credentials.

## Designer database

The designer creates upstream's v2 schema. Profiles that ran the experimental Book box v3 already have two extra indexes. The fork opens those databases at their existing version and treats the indexes as optional. When upstream first upgrades past v2, use v4 or later in the fork and run the guarded schema changes on both v2 and v3.

## Recipe: sync from upstream

```bash
git fetch upstream
git switch -c chore/sync-upstream origin/main
git merge upstream/main
```

Resolve conflicts by kind:

- **"deleted by us"** on a removed path above: keep it deleted with `git rm`.
- `scripts/doc-budget.json`: take upstream's side, delete the entry for the removed skill, then run `pnpm run check:doc-drift`.
- `pnpm-lock.yaml`: take upstream's side, then `pnpm install`.
- `.github/CODEOWNERS`, `release-and-ci/SKILL.md`, `content-and-seo/SKILL.md`: keep the fork's side and port anything new that still applies.
- `.github/workflows/pr-title.yml`, `labeler.yml`: keep the fork's `pull_request` trigger. GitHub blocks `pull_request_target` on public repositories, and the required `Conventional Commit` check then never reports.
- `.github/workflows/docker.yml`: keep the fork's `cache-to` line. It exports the build cache only on upstream, because the cache lives in upstream's registry namespace and the fork's token cannot write there.

After the merge, read `git diff origin/main -- .github/workflows`. A workflow upstream added runs here too: delete it if it needs Vercel, upstream's GitHub App or another secret the fork lacks, and add it to the removed list above.

Then `pnpm install --frozen-lockfile`, `pnpm run build:en-locale`, `pnpm run quality` and the tests. Title the PR `chore: sync upstream` and merge it with "Create a merge commit".
