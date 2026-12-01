# Contributing to SitePing

Thanks for your interest in contributing! This guide covers everything you need to get started.

## Prerequisites

- [Bun](https://bun.sh/) **1.3.x** — the exact version is pinned in `packageManager` (root `package.json`) and used by CI. Bun 1.4 is known to break the demo build locally (symlinked `.bun` installs rejected by Turbopack — workaround: `bun install --linker=hoisted`); stick to the pinned line.
- Node.js ^22.22.2 or >= 24.15 for development — the test and size tooling (vitest 5, jsdom 30, size-limit 14) requires it. The published packages declare `engines.node >= 22`, and CI runs the full suite on Node 22 and 24
- For Playwright E2E tests: `bunx playwright install` — the config runs **three engines** (Chromium, Firefox, WebKit)
- On Windows: `.gitattributes` checks every file out with LF line endings, whatever `core.autocrlf` says, because Biome rejects CRLF. A clone made before that file landed (#345) still holds CRLF copies: on a clean tree (it discards uncommitted changes), run `git rm --cached -r . && git reset --hard` once. Run scripts through `bun run`, which uses Bun Shell on Windows for `rm -rf` and `NAME=value` prefixes. CI only runs Linux, so WSL remains the safest setup.

## Setup

```bash
git clone https://github.com/siteping/siteping.git
cd SitePing
bun install
```

## Development Workflow

```bash
bun run build              # build all packages (via Turborepo, cached)
bun run check              # TypeScript type-checking, src AND tests (via Turborepo, cached)
bun run clean              # clean all dist/ directories
bun run test               # run unit tests (watch mode)
bun run test:run           # run unit + type tests once
bun run test:e2e           # run Playwright E2E tests
bun run lint               # lint with Biome (includes the type-aware rules domain)
bun run lint:fix           # auto-fix lint issues
bun run verify             # build + api:check + check + lint + test:run — the full pre-PR gate
bun run pkg-checks         # publint + attw on every published package (same script CI runs)
bun run api:check          # built public API of the 1.0 packages vs api/*.api.md (see Public API snapshots)
bun run api:update         # rewrite api/*.api.md from the build, after an intended API change
bun run schema:update      # rewrite api/database-schema.json after an intended change to SITEPING_MODELS
                           # (see Database schema snapshot)
bun run check:consistency  # locale counts/lists + demo pickers, package registration, fix-dts chains, esbuild override,
                           # fileURLToPath in tooling, no @prisma/client import in adapter-prisma, workspace dependencies
                           # pinned before publish, one Node floor (engines, CI, demo image, docs),
                           # Renovate's bundled dev dependency list, one repository URL (packages, scaffold, all-contributors),
                           # trusted publishing (publish jobs in npm-publish, id-token, Node 24+, no npm token)
bun run knip               # dead files / exports / dependencies
bun run skew               # published packages vs this change, both ways (needs a build and npm, see below)
bun run new:locale <code>  # scaffold a new built-in locale (see Adding a Locale)
bun run new:adapter <name> # scaffold a new first-party adapter (see Creating a New Adapter)
```

Run `bun run verify` before submitting a PR — it is exactly what CI enforces.

CI also runs `bun run skew`, left out of `verify` because it needs the npm
registry. It checks what is already on npm against your change: the latest
published adapters against `main`'s `@siteping/server` (a strict type-check of
a consumer and of the adapters' own declarations, plus a create-and-list round
trip), and the widget and dashboard clients against the oldest supported
server (`MINIMUM_SERVER` in `scripts/version-skew.mjs`). A failure names the
published package and the step that broke.
Keep the old shape — deprecate instead of removing, add optional members,
feature-detect in the clients. A deliberate break is a `!` commit that lists
the published version it breaks in the script's `KNOWN_BREAKS`, until the
fixed release reaches npm.

> **WSL note:** if a local `vitest` run hangs or balloons in memory, use the
> real binary (`./node_modules/.bin/vitest run`) rather than `bunx vitest`
> (which fetches latest), and keep `maxForks` at the committed value in
> `vitest.config.ts`.

## Architecture

Monorepo with bun workspaces + Turborepo. Libraries live in `packages/`, the website in `apps/`:

| Package | npm | Target | Description |
|---------|-----|--------|-------------|
| `@siteping/core` | private | — | Shared types, schema, store errors, helpers, conformance tests |
| `@siteping/widget` | published | Browser | Feedback widget (Shadow DOM, closed). Accepts `store` for client-side mode |
| `@siteping/dashboard` | published | Browser (React) | Linear-style triage inbox (`<SitepingInbox />` + headless `useSitepingInbox()`) |
| `@siteping/server` | published | Any | Store-agnostic HTTP handler on the Fetch API (auth, CORS, hooks, webhooks) |
| `@siteping/adapter-prisma` | published | Node | Prisma database adapter — `@siteping/server`'s handler with a Prisma store built in |
| `@siteping/adapter-drizzle` | published | Node | Drizzle ORM store (PostgreSQL, Turso/libSQL) |
| `@siteping/integration-issues` | published | Any | Issue tracker hooks for the server: one GitHub or GitLab issue per feedback, or a custom `IssueTracker` |
| `@siteping/screenshot-storage` | published | Any (`/filesystem`: Node) | Screenshot storage for the stores: S3-compatible buckets, Cloudflare Images, a Drizzle table, filesystem, memory, or a custom `ScreenshotObjectStore` |
| `@siteping/adapter-memory` | published | Any | In-memory adapter (testing, demos, serverless) |
| `@siteping/adapter-localstorage` | published | Browser | localStorage adapter (demos, prototyping) |
| `@siteping/adapter-kit` | published | Any | Everything third-party adapter authors need: store contract, helpers, `createCollectionStore`, and the conformance suite (`/testing`) |
| `@siteping/cli` | published | Node | CLI tool (`npx @siteping/cli init/sync/status/doctor`) |
| `@siteping/demo` (`apps/demo`) | private | Next.js | [siteping.dev](https://siteping.dev) — landing, live demo, **and the documentation site** ([editing it](#editing-the-documentation)) |

- **Core** is an Internal Package — it exports raw TypeScript (no build step). Consumers bundle it via `noExternal: ["@siteping/core"]` in their tsup config.
- **Turborepo** handles build orchestration, dependency ordering, and local caching.
- Each published package is built independently with tsup.

> **`noEmit` in tsconfig:** `tsconfig.base.json` sets `noEmit: true` (type-check only — tsup handles emit for published packages), and every package's `check` covers `src/` **and** `__tests__/`. Core is the exception: its `tsconfig.json` is a build config (`tsc` emits its `.d.ts` from `src/`), so its `check` runs against a separate `tsconfig.check.json` that adds the tests back. If you add a package that emits via `tsc` instead of tsup, follow core's two-config pattern.

## Editing the Documentation

All end-user documentation lives at **[siteping.dev/docs](https://siteping.dev/docs)**, built from MDX in this repo — the package READMEs are deliberately thin npm cards that point at it. Every docs page has an "Edit on GitHub" link that drops you straight on the right file.

```bash
cd apps/demo
bun run dev          # http://localhost:3000/docs
```

### Where things live

| Path | What it is |
|------|------------|
| `apps/demo/content/docs/**/*.mdx` | The pages. One file per page, frontmatter `title` + `description` required |
| `apps/demo/content/docs/**/meta.json` | Sidebar folder title and page order |
| `apps/demo/src/app/(docs)/` | The Fumadocs route group (layout, page, i18n plumbing) |
| `apps/demo/src/lib/docs/` | Loader, i18n config, URL helpers |

### The rule that matters: document the code, not the README

**Every option, default, and behavior on the docs site is verified against the source before it ships.** Open the implementation, confirm the value, then write it down — do not copy an existing README, and do not describe intended behavior. A previous audit found 96 places where the READMEs had drifted from the code; that is the drift this rule exists to prevent.

If you find the code is wrong rather than the docs, say so in the PR (or open an issue) instead of documenting the bug as a feature.

### Translations

English is the source language and lives at bare URLs (`/docs/widget`). Other languages are prefixed (`/fr/docs/widget`).

- To translate a page, add a sibling with the language code before the extension: `configuration.mdx` → `configuration.fr.mdx`. Same for sidebar labels: `meta.json` → `meta.fr.json`.
- **Internal links must carry the locale prefix** — `/fr/docs/widget/configuration`, not `/docs/widget/configuration`.
- A page without a translation still resolves in that language, served in English (`fallbackLanguage: "en"`), so partial translations never 404.
- Adding a language means one entry in `apps/demo/src/lib/docs/i18n.ts` plus its UI dictionary in `apps/demo/src/lib/docs/ui.ts`, and a `localeMap` entry in `apps/demo/src/app/api/search/route.ts` so search uses the right stemmer.

> **French is currently 100% translated** (23/23 pages). Adding a new English page without its `.fr.mdx` twin silently drops that page back to English for French readers — please add both, or flag it in the PR so a translator can pick it up.

### Before you open the PR

```bash
cd apps/demo && bun run build   # catches broken MDX, bad frontmatter, and type errors
```

New pages are picked up automatically — the sitemap, the search index, and the hreflang alternates are all generated from the content tree.

## Adding a New Package

For an adapter, use the scaffold — it writes every file below in the correct
final shape and registers the package in release-please:

```bash
bun run new:adapter kysely -- --platform=node   # node | browser | neutral
```

For a non-adapter package, copy the closest existing one (`packages/adapter-memory`
is the smallest). The pieces that matter:

1. **`package.json`** — copy from a real adapter, not from memory. The
   critical parts the old hand-written template used to miss: the dual
   `import`/`require` exports map with per-condition `types`, `sideEffects: false`,
   `publishConfig.access: public`, `engines.node >= 22`, and the build script
   **must** chain fix-dts: `"build": "tsup && node ../../scripts/fix-dts.mjs dist"`
   (`bun run check:consistency` fails if it's missing). `@siteping/core` is a
   `devDependency`, never a `dependency` — it is bundled at build time and not
   published to npm.
2. **`tsconfig.json`** — `{ "extends": "../../tsconfig.base.json", "include": ["src", "__tests__"] }`.
   No `outDir`/`rootDir`: `tsc` only type-checks; tsup emits.
3. **`tsup.config.ts`** — use the shared preset:
   ```ts
   import { defineConfig } from "tsup";
   import { sitepingLibrary } from "../../tsup.preset.js";

   export default defineConfig(sitepingLibrary({ platform: "node" }));
   ```
4. **Register in release-please** — add the package to
   `release-please-config.json` (release-type `node`, `bump-minor-pre-major`)
   and to `.release-please-manifest.json` with the pre-first-release
   placeholder version `"0.0.0"` (the post-release npm check knows to skip it;
   the root `initial-version` makes the first release `0.1.0`).
5. **Wire `.github/workflows/release.yml`** (4 spots — copy an existing
   publish job): the `release_created` output, the build-artifact path, the
   publish job itself, and the `verify-publish` needs list. A package that
   depends on another published workspace package (`workspace:^`) also needs
   a step pinning that range before `npm publish` (`npm pkg set`, as in
   `publish-adapter-prisma`), and its publish job must list the dependency's
   publish job in `needs` (`check:consistency` fails if either is missing).
6. **Verify** — `bun install`, then `bun run verify && bun run pkg-checks && bun run check:consistency`.

The publint/attw gates and pkg-pr-new previews derive their package list from
the manifest automatically, and `check:consistency` fails CI until every
registration above is complete — nothing can be *silently* forgotten anymore.

## Creating a New Adapter

Adapters implement the `SitepingStore` interface. **Third-party adapters**
(outside this repo) depend on the published
[`@siteping/adapter-kit`](https://siteping.dev/docs/adapters/writing-an-adapter),
which exports the contract, the building blocks and the conformance suite.
**First-party adapters** start with the scaffold:

```bash
bun run new:adapter kysely -- --platform=node
```

Two implementation strategies:

- **Snapshot backends** (KV, flat file, browser storage): hand
  `createCollectionStore({ load, persist, generateId })` from `@siteping/core`
  your three storage primitives and you get the complete store — clientId
  dedup, filtering/pagination, the error contract, `verifyProjectOwnership`,
  `createFeedbackIfAbsent`, discussion threads (`addComment` /
  `deleteComment`), and the screenshot-drop retry on failed persists.
  `adapter-memory` is the ~80-line reference.
- **Query backends** (SQL, ORMs): implement the 6 methods directly. Use
  `buildFeedbackRecord` / `buildAnnotationRecord` for input→record
  construction, and follow the error contract documented on `SitepingStore`:
  `createFeedback` idempotent on `clientId` (or throw `StoreDuplicateError`),
  `updateFeedback`/`deleteFeedback` throw `StoreNotFoundError`,
  `deleteAllFeedbacks` is a no-op when empty, every lost write throws
  `StorePersistenceError`. Optionally implement `verifyProjectOwnership` so
  HTTP handlers can reject cross-project PATCH/DELETE,
  `createFeedbackIfAbsent` when `createFeedback` returns the existing record
  on a duplicate, so webhooks fire once per feedback, and `addComment` /
  `deleteComment` for discussion threads (`buildCommentRecord` builds a
  comment; `buildFeedbackRecord` leaves `comments` out, so a store with
  threads adds `comments: []` to the record it returns).

Verify with the shared conformance suite (~70 tests — the scaffold pre-wires
this file):

```ts
// __tests__/my-store.test.ts
import { testSitepingStore } from "@siteping/core/testing";
import { MyStore } from "../src/index.js";

testSitepingStore(() => new MyStore(testConfig));
// Options for legitimately varying contracts:
//   testSitepingStore(factory, { duplicateBehavior: "throw", caseInsensitiveSearch: false })

// Add adapter-specific tests below (connection handling, serialization, etc.)
```

Re-export the error types for consumer convenience, and use
`flattenAnnotation()` if your adapter handles HTTP payloads directly.

## Code Style

- **TypeScript strict mode** with `exactOptionalPropertyTypes` enabled.
- **Conventional Commits** for all commit messages: `type(scope): description`.
  - Examples: `feat(widget): add color picker`, `fix(cli): handle missing config`.
- **i18n** — Built-in locales: English (default), French, German, Spanish, Italian, Brazilian Portuguese, Russian, Japanese, Korean. See [Adding a Locale](#adding-a-locale) below.
- **Widget CSS** — write CSS in a template literal (the Shadow DOM stylesheet, an element's inline style) behind a `/* css */` marker: `` style: /* css */ `...` ``. The build strips its comments and indentation (`packages/widget/scripts/css-literals.ts`), and a test fails on a multi-line CSS literal left without the marker.
- Keep functions small and focused. Prefer composition over inheritance.

## Adding a Locale

The widget and the dashboard share the same set of built-in locales (`en`,
`fr`, `de`, `es`, `it`, `pt`, `ru`, `ja`, `ko` — the single source of truth is
`BUILTIN_LOCALES` in `packages/core/src/types.ts`). Unknown locales fall
back to English. This is the friendliest first contribution, and the
compiler + tests do most of the review:

### 1. Scaffold

```bash
bun run new:locale nl
```

This appends the code to `BUILTIN_LOCALES`, copies `en.ts` to `nl.ts` in
**both** `packages/widget/src/i18n/` and `packages/dashboard/src/i18n/`, and
adds the lazy-loader entry to both `i18n/index.ts` files. (You can also do
those steps by hand — the loader maps are typed against `BUILTIN_LOCALES`,
so `bun run check` fails until every step is done. Nothing can be silently
forgotten.)

### 2. Translate

Translate every value in the two new files (~120 widget keys, ~70 dashboard
keys). Keep the keys and `{placeholders}` exactly as in `en.ts`:

- a missing or extra **key** fails `bun run check` (the `Translations`
  interface enforces completeness);
- a dropped or renamed **`{placeholder}`** fails the placeholder-parity test.

### 3. Done — no test edits

The i18n suites iterate `BUILTIN_LOCALES`, so the new locale is covered
automatically (lazy-load, key parity, non-empty values, placeholder parity).

### 4. Update the user-facing lists

Update the locale count/list in the docs site (`apps/demo/content/docs/widget/i18n.mdx`
and `dashboard/index.mdx`, + their `.fr.mdx` twins), the two package READMEs,
the root README, `CLAUDE.md`, this file, the `locale` JSDoc in
`packages/core/src/types.ts`, the landing page (`apps/demo/src/components/landing/`)
and the two demo locale pickers (`LOCALES` in `apps/demo/src/app/(site)/demo/`).
`bun run check:consistency` (run by CI) flags, in those files, a stale
"N locales" count, a list of locale codes or English language names that
misses the new locale, and a picker that does not offer it.

> **Custom locales without a PR:** both packages export `registerLocale`,
> which accepts **partial** dictionaries — end users can override a single
> string (or ship a private locale) at runtime without contributing it.

## Testing

- **Unit tests** — Vitest. Place in `packages/<name>/__tests__/`. Test code
  is type-checked under the same strict flags as `src/` (`bun run check`).
- **Type tests** — `*.test-d.ts` files run by vitest's typecheck mode
  (`expectTypeOf` + `@ts-expect-error`). Use them to lock public contracts:
  an invalid config that must NOT compile, an inferred return type that must
  not widen. See `packages/core/__tests__/contracts.test-d.ts`.
- **E2E tests** — Playwright. Place in the `e2e/` directory at the root.
  They load the built packages, so run `bun run build` first. Two servers
  back them: `e2e/server.mjs`, a hand-written fake API for widget UI flows
  (`widget.spec.ts`, `host-modal.spec.ts`), and `e2e/stack-server.mjs`, the
  real `createSitepingHandler` over a `MemoryStore` with a webhook receiver,
  serving the widget and `<SitepingInbox />` (`stack.spec.ts`). Anything the
  server validates, persists or dispatches belongs on the real stack. Both
  servers listen on `127.0.0.1` only, and whatever they take from the request
  URL into a page's inline script goes through `scriptSafeJson`
  (`e2e/script-safe-json.mjs`). Playwright only collects `*.spec.ts`: a helper
  the servers share gets a Vitest unit test next to it, as `e2e/*.test.mjs`.
- **Property tests** — [fast-check](https://fast-check.dev/), in `*.property.test.ts` next to the example-based suite.
- Cover new features with unit tests. Cover user-facing flows with E2E tests when relevant.

Reach for a property test when a function has an invariant that is awkward to
enumerate — a metric that must stay symmetric, pages that must tile a result
set exactly once, a normalizer that must be idempotent. State the law, let
fast-check hunt for the counter-example, and keep the shrunk case it finds as
a regression test. `packages/core/__tests__/filters.property.test.ts` is the
worked example: it caught a pagination bug that only surfaced for a
non-positive page number, which no hand-written case had thought to try.

### Bundle budgets

The widget and the dashboard ship to every visitor, so CI fails a PR that
outgrows a budget: `bun run size` in `packages/widget` and
`packages/dashboard`, after a build. Each budget covers what a browser
downloads for one load step, gzipped — an entry with every chunk it imports
statically (the first load), or what a dynamic import adds on top of it (the
widget panel, the locale dictionaries). `scripts/size-limit.mjs` derives the
file lists from the built imports, so a new shared chunk counts where it
loads.

Each limit is the measured size plus 1 kB, rounded up to the next 0.5 kB. When
a change needs more:

1. Look for the bytes first: a smaller implementation, code moved behind a
   dynamic import, a dependency dropped.
2. Otherwise raise the limit in the same PR, to the new measured size plus
   1 kB rounded up to the next 0.5 kB, and state in the PR description the
   growth (before and after, from the CI step summary) and what it buys.

A limit goes down the same way when a change saves a kilobyte or more, so the
headroom stays around 1 kB and every kilobyte is a decision.

## Supply-chain posture

The repo is scored by [OpenSSF Scorecard](https://scorecard.dev/viewer/?uri=github.com/siteping/siteping)
on every push to `main`. Three of its checks are deliberately left alone, and
each one looks like an easy win until you measure it:

- **Branch-Protection has no PAT.** Scorecard's own docs suggest handing the
  action a personal access token so it can read branch-protection settings.
  Measured on this repo, that makes the check report **3/10** instead of
  erroring out, and a check that scores counts toward the average while one
  that errors does not — so the token costs about 0.4 points overall. The
  same applies to migrating to Repo Rules, which are publicly readable and
  would start scoring without any token. Revisit only if the review
  requirements below ever become satisfiable.
- **Code-Review sits at 0** because Scorecard counts changesets carrying an
  approving review, and a solo maintainer cannot approve their own PR. It
  moves when a second reviewer does, not before. Do not "fix" it by faking
  Gerrit-style `Reviewed-by:` trailers — Scorecard trusts those, which is
  exactly why using them dishonestly is out of the question.
- **GitHub Releases carry no assets.** Scorecard skips assetless releases
  entirely, so Signed-Releases reports "no releases found" and is excluded.
  Attaching a single unsigned artifact flips it from excluded to **0/10** and
  costs roughly 0.7 points. If release artifacts are ever wanted, ship them
  with provenance (`actions/attest-build-provenance`, `.intoto.jsonl`) in the
  same change — that path scores 10.

Everything else is expected to stay green: workflow tokens least-privilege,
all actions and container images pinned by hash, and zero known
vulnerabilities in `bun.lock`. Verify a change locally before pushing:

```bash
docker run --rm -v "$PWD":/repo:ro gcr.io/openssf/scorecard:stable --local=/repo --show-details
```

(`--local` skips the checks that need the GitHub API — Code-Review,
Branch-Protection, Signed-Releases — and reports `License` and `SAST`
inaccurately for the same reason. Trust the published report for those.)

## Releases & Versioning

Releases are **fully automated** via [Release Please](https://github.com/googleapis/release-please) + Turborepo.

**How it works:**

1. Write code using [Conventional Commits](https://www.conventionalcommits.org/)
2. Push to `main` (via squash-merged PR)
3. Release Please detects which packages changed (by file paths) and opens a release PR
4. Merge the release PR → GitHub Release + npm publish happen automatically

**Version bumps are determined by your commit messages:**

| Commit prefix | Version bump (1.0+) | Pre-1.0 bump (packages still on 0.x) | Example |
|--------------|---------------------|-------------|---------|
| `fix(scope):` | Patch | Patch | `fix(widget): prevent double submit` |
| `feat(scope):` | Minor | Patch | `feat(panel): add dark mode` |
| `feat(scope)!:` | Major | Minor | `feat(api)!: redesign payload format` |
| `perf:` / `refactor:` / `test:` / `docs:` / `chore:` | Patch | Patch | `docs(widget): clarify config` |
| `build:` / `ci:` | — (no release) | — (no release) | `ci: pin actionlint` |

> **Note:** The commit scope (`widget`, `cli`) is cosmetic. Release-please routes commits to packages based on which **files** the commit touches, not the scope name.

> **Pre-1.0 behavior**, for the packages still on 0.x (`adapter-drizzle`, `screenshot-storage`, `integration-issues`): `feat` bumps **patch** instead of minor, breaking changes (`!`) bump **minor** instead of major. The eight 1.x packages follow the first column.

> **Every type listed in `changelog-sections`** (`release-please-config.json`: feat, fix, perf, refactor, test, docs, chore) releases the packages whose files it touches — a `docs:` edit to a package README publishes a patch. `build:` and `ci:` are the types that never release. Renovate titles dev-dependency bumps `build(deps-dev)` for that reason (#513), and production bumps `chore(deps)`, which release. The exception is a devDependency that a tsup `noExternal` inlines into a published bundle (the CLI's `commander`, `@clack/prompts`, `@mrleebo/prisma-ast`): it ships, so `.github/renovate.json` keeps it on `chore(deps)` in the production pull request, and `check:consistency` fails when that list and the bundled devDependencies differ.

**What you don't need to do:**
- Edit `package.json` version — Release Please does it
- Write `CHANGELOG.md` — auto-generated from commits
- Create git tags — auto-created on release
- Run `npm publish` — CI handles it

A prerelease version (`1.0.0-rc.1`, set with a `Release-As:` footer) publishes under the `next` dist-tag, never `latest` — `scripts/npm-dist-tag.mjs` picks the tag in every publish job, and the post-release check fails if a version sits on the wrong one.

## Public API snapshots

`api/<package>.api.md` records the public API of each package of the 1.0 set
(`widget`, `dashboard`, `server`, `adapter-prisma`, `adapter-memory`,
`adapter-localstorage`, `adapter-kit`), read from the **built** `dist/`, for
every subpath of its `exports` map:

- the runtime export keys of the ESM and CJS builds;
- every exported type, function and constant, as declared in the shipped
  `.d.ts`;
- every declaration of the package's own `dist/` those reach without being
  exported. Removing a field from a type the API only references breaks
  consumers just as much, so it shows up too.

Re-exports from another published package are listed by name, since that
package's snapshot holds their shape. Comments are left out, except
`@deprecated` and `@experimental`, which stay as markers. Members and union
types are sorted, so reordering them doesn't change the file.

`bun run api:check`, part of `bun run verify` and of CI, fails when the build no
longer matches a snapshot. It also fails, whatever the snapshots say, when the
ESM and CJS builds export different keys, when a value the `.d.ts` declares is
missing at runtime (or the reverse), or when a `.d.cts` file drifts from its
`.d.ts` twin.

When the check fails:

1. If the change is unintended (a type that widened through inference, an
   export that leaked), fix the source.
2. If it is intended, run `bun run build && bun run api:update` and commit the
   updated `api/*.api.md` with the change. Reviewers read the API diff there.
3. Removing or renaming an export, narrowing a type, adding a required member
   to an interface that users implement (`SitepingStore`, `InboxSource`…), or
   making an optional one required is a **breaking change**: mark the commit with
   `!` (`feat(widget)!: …`). Additions are a `feat`.

When a package joins the 1.0 set, add it to `PACKAGES` in
`scripts/api-surface.mjs` and run `bun run api:update`.

## Database schema snapshot

`api/database-schema.json` records `SITEPING_MODELS`
(`packages/core/src/schema.ts`), the models `npx @siteping/cli sync` writes
into every install's Prisma schema: each field's type, nullability, default,
`@id`, `@unique`, `@updatedAt`, native type, `maxLength` and relation, one line
per field, and each model's indexes. The schema freezes at 1.0, so
`packages/core/__tests__/schema-snapshot.test.ts`, part of `bun run test:run`
and of CI, fails when the models no longer match the snapshot.

It also refuses, against the committed snapshot, what a database that already
holds rows can't follow within a major:

- a removed model or field;
- a field whose type or relation changed, or a nullable field made required;
- a new required field on an existing model without a literal default
  (`'"open"'`, `"0"`, `"true"`; not `cuid()` or `now()`, which Prisma computes),
  and a new required `@updatedAt` field without `default: "now()"`:
  `ADD COLUMN … NOT NULL` fails on a table that has rows. A new model is
  exempt, since its table starts empty;
- a default, on any field, of a column MySQL stores as `TEXT`, `BLOB` or
  `JSON` (`nativeType` `Text`, `MediumText` or `LongText`, a `String` whose
  `maxLength` exceeds 191, which `sync` widens to a text type, `Json`, `Bytes`):
  MySQL refuses it (ERROR 1101).

When the test fails:

1. If a rule fails, the change would break existing databases: rework it (make
   the column nullable, or give it a literal default). `bun run schema:update`
   refuses to rewrite the snapshot while a rule fails.
2. If only the snapshot differs and the change is intended, run
   `bun run schema:update` and commit `api/database-schema.json` with the
   change. Reviewers read the schema diff there. Index changes show up too,
   though semver does not cover indexes.
3. A major that breaks the schema on purpose deletes
   `api/database-schema.json` and runs `bun run schema:update` to start a new
   baseline, in a `!` commit, with the migration in its upgrade guide. CI never
   writes a missing snapshot: it fails until the new one is committed.

## Pull Request Guidelines

1. **One feature or fix per PR.** Keep changes focused and reviewable.
2. **Include tests** for any new behavior or bug fix.
3. **Ensure CI passes** — type-check, unit tests, and build must all succeed.
4. **Use Conventional Commits** for your PR title and individual commits.
5. **Describe what and why** in your PR description, not just what changed.

## Reporting Issues

Use the GitHub issue templates for [bug reports](.github/ISSUE_TEMPLATE/bug_report.yml) and [feature requests](.github/ISSUE_TEMPLATE/feature_request.yml).

## License

By contributing, you agree that your contributions will be licensed under the [MIT License](LICENSE).
