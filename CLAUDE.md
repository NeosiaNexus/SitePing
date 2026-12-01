# @siteping/*

## Build & Test
- `bun install` — install dependencies (bun workspaces)
- `bun run build` — build all packages via Turborepo + tsup (cached)
- `bun run check` — TypeScript type-checking, src AND __tests__ (cached)
- `bun run clean` — clean all dist/ directories
- `bun run test` — run tests in watch mode
- `bun run test:run` — run tests once (includes *.test-d.ts type tests via vitest typecheck)
- `bun run lint` — biome check (types domain enabled)
- `bun run lint:fix` — biome auto-fix
- `bun run verify` — build + api:check + check + lint + test:run (the full pre-PR gate)
- `bun run api:check` / `bun run api:update` — built public API of the 1.0 packages vs the committed `api/*.api.md` snapshots (exports, referenced types, ESM/CJS runtime keys); update after an intended change, `!` for a breaking one
- `bun run pkg-checks` — publint + attw over published packages (list derived from release-please manifest)
- `bun run check:consistency` — locale counts and lists, demo locale pickers, package registration (release-please, release.yml, root CHANGELOG index), fix-dts chains, esbuild override = widget spec, `fileURLToPath` (never a file URL's `.pathname`) in Node tooling, no `@prisma/client` import in adapter-prisma's src (optional peer) nor `@siteping/server` import in integration-issues' src (structural hook types), every published `workspace:` dependency pinned in release.yml with its publish job waiting for the dependency's, one Node floor = core's `engines.node` across workspaces, adapter scaffold, oldest node-compat lane, demo image and docs "Node N+" claims, bounded peer ranges, widget keydown listeners that handle Tab added through `addSurfaceKeydownListener`, Renovate's bundled dev dependency list = the devDependencies a tsup `noExternal` inlines, one repository URL (root `repository` = every package's `repository`/`bugs`, the adapter scaffold's, all-contributors' owner/name; npm rejects a provenance mismatch with E422), trusted publishing (every publish job in the `npm-publish` environment with `id-token: write` on Node 24+, no npm token in release.yml) (runs in CI)
- `bun run new:locale <code>` / `bun run new:adapter <name>` — scaffolds (see CONTRIBUTING)
- `bun run openapi:update` — regenerate `packages/server/openapi.json` (the wire protocol, from the server's zod schemas and response types) after a protocol change; a test fails while it is stale
- `bun run schema:update`: rewrite `api/database-schema.json` (the frozen DB schema, from `SITEPING_MODELS`) after an intended change; `packages/core/__tests__/schema-snapshot.test.ts` fails while it is stale and, against it, refuses (update included) a removed model or field, a changed type or relation, a nullable field made required, a new required column without a literal default (`@updatedAt`: `default: "now()"`), and any default on a MySQL TEXT/BLOB/JSON column (see CONTRIBUTING "Database schema snapshot")

## Architecture
- **Monorepo** with bun workspaces — 12 packages in `packages/`:
  - `@siteping/core` — shared types, schema, store errors + helpers (internal, not published, no release-please entry, no npm publish job)
  - `@siteping/widget` — browser feedback widget (Shadow DOM, closed mode). Accepts `store` option for client-side mode (no server needed)
  - `@siteping/dashboard` — Linear-style triage inbox React component (`<SitepingInbox />` + headless `useSitepingInbox()`); no Shadow DOM — scoped `spd-` classes + `--spd-*` CSS vars injected once
  - `@siteping/server` — store-agnostic HTTP handler (`createSitepingHandler({ store })`, Fetch API, platform neutral): `apiKey` policy XOR custom `access` (CSRF guards), hooks, `waitUntil`; owns the request schemas and webhooks
  - `@siteping/adapter-prisma` — PrismaStore + `createSitepingHandler` delegating to `@siteping/server` (`workspace:^` dependency, pinned by release.yml at publish; its publish job waits for the idempotent `publish-server`); `@prisma/client` optional peer
  - `@siteping/adapter-drizzle` — Drizzle ORM store: `/pg` (any PostgreSQL driver, Neon HTTP included) and `/libsql` (Turso); `drizzle-orm` peer, mounted through `@siteping/server`
  - `@siteping/screenshot-storage` — ready-made `ScreenshotStorage` for the stores: `createScreenshotStorage(objectStore)` over `/s3` (SigV4 on Web Crypto, no AWS SDK), `/cloudflare-images`, `/drizzle-pg`, `/drizzle-libsql`, `/filesystem` (the only Node entry) and `/memory`, plus `createScreenshotServeHandler` (own keys only, inert images inline); random key per upload, `drizzle-orm` optional peer
  - `@siteping/integration-issues` — `createIssueTrackerHooks` (server lifecycle hooks) over an `IssueTracker` port, providers `/github` and `/gitlab`: one issue per feedback, linked by a marker on the body's first line (the only line parsed), visitor text quoted as code; no `@siteping/server` dependency: its hooks restate the server's types structurally (type test locks them, `check:consistency` forbids the import), so one 0.x release installs next to any server
  - `@siteping/adapter-memory` — in-memory adapter (testing, demos, serverless)
  - `@siteping/adapter-localstorage` — client-side localStorage adapter (demos, prototyping)
  - `@siteping/adapter-kit` — published toolkit for third-party adapters: store contract, `createCollectionStore` engine, record builders, conformance suite (`/testing`, vitest optional peer)
  - `@siteping/cli` — CLI tool for project setup (`npx @siteping/cli init/sync/status/doctor` — there is no bare `siteping` package on npm)
- Widget uses Shadow DOM (mode: closed), overlay lives outside Shadow DOM
- DOM anchoring: @medv/finder CSS selector + XPath fallback + text snippet fallback
- Annotations stored as % relative to anchor element bounding box
- Core is an Internal Package (exports raw TS, no build step), bundled into consumers via `noExternal: ["@siteping/core"]` in tsup
- Turborepo handles build orchestration, dependency ordering (`^build`), and local caching
- **Docs site** — `apps/demo` (private, Next.js) serves siteping.dev: landing, `/demo`, and `/docs` (Fumadocs). Pages are MDX in `apps/demo/content/docs/`; EN at bare URLs, other locales prefixed (`/fr/docs/...`), `.fr.mdx` siblings + `meta.fr.json` for sidebar labels, `fallbackLanguage: "en"`. **Docs are written from the source code, never copied from a README** — package READMEs are thin npm cards pointing at the site. Sitemap, search index, and hreflang are all derived from the content tree. See CONTRIBUTING.md "Editing the Documentation".

## Code Style
- TypeScript strict mode with exactOptionalPropertyTypes
- Conventional Commits: `type(scope): description`
- i18n: built-in locales = en (default), fr, de, es, it, pt (Brazilian), ru, ja, ko — same set in widget and dashboard (each has its own `src/i18n/`). Primary audience is French freelance clients; other locales are community contributions. See CONTRIBUTING.md "Adding a Locale" before adding more.
- Feedback statuses: `open` / `in_progress` / `resolved` / `wont_fix` (`FEEDBACK_STATUSES` in core). `resolvedAt` = closure timestamp for `resolved` AND `wont_fix` (`isClosedStatus()`), derived at the edge via `toFeedbackUpdate(status)` (HTTP handler / dashboard), never inside store adapters. `FeedbackUpdateInput` is a union enforcing the pairing. Widget actions stay binary (resolve/reopen).
- Key type contracts (compile locks + `*.test-d.ts`): `SitepingConfig` = HTTP XOR store union; dashboard options = source/store/endpoint XOR union; `FeedbackResponse` derived from `FeedbackRecord` via `Serialized<T>` (never hand-write wire types); `SITEPING_MODELS` locked to record keys; adding a locale to `BUILTIN_LOCALES` breaks compilation until both packages' loader maps + dictionaries exist.
