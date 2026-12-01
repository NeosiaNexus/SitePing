[![npm version](https://img.shields.io/npm/v/@siteping/adapter-prisma)](https://www.npmjs.com/package/@siteping/adapter-prisma)
[![Docs](https://img.shields.io/badge/docs-siteping.dev-0066ff)](https://siteping.dev/docs/adapters/prisma)
[![TypeScript](https://img.shields.io/badge/TypeScript-strict-blue)](https://www.typescriptlang.org/)

# @siteping/adapter-prisma

The production server adapter for [SitePing](https://github.com/siteping/siteping): one endpoint that validates, authenticates, and persists client feedback in your database.

**[Documentation](https://siteping.dev/docs/adapters/prisma)** · **[live demo](https://siteping.dev/demo)**

**Stable.** 1.x follows the [versioning policy](https://siteping.dev/docs/versioning): nothing it covers breaks before 2.0.

## Install

```bash
npm install @siteping/adapter-prisma
```

**Optional peer dependency:** `@prisma/client` ^5 || ^6 || ^7 (6.2 or later on SQLite), needed only for the `prisma` option · Node ≥ 22.

## Quick start

```ts
// app/api/siteping/route.ts (Next.js App Router)
import { createSitepingHandler } from "@siteping/adapter-prisma";
import { prisma } from "@/lib/prisma";

export const { GET, POST, PATCH, DELETE, OPTIONS } = createSitepingHandler({
  prisma,
  apiKey: process.env.SITEPING_API_KEY,        // Bearer auth
  allowedOrigins: ["https://my-site.com"],     // exact-match CORS
});
```

The handlers are Web-standard `Request` → `Response`: mount them from any framework (Remix, SvelteKit, Hono, …). Add the Prisma models with `npx @siteping/cli sync`, apply them with `npx prisma db push` (or `migrate dev`), then run `npx prisma generate`, since Prisma 7 no longer runs it from those commands.

## Highlights

- **Safe by default**: status changes and deletes require the `apiKey`; in production the factory refuses to start without one. Author emails are redacted for unauthenticated readers and `clientId` never leaves the server
- **Screenshot storage hook**: upload images to S3/R2/GCS instead of inlining data URLs
- **Webhooks**: Slack, Discord, or generic POST on each new feedback, and opt-in on status changes, deletes and replies (5 s timeout, never blocks the request)
- **Built on [`@siteping/server`](https://siteping.dev/docs/server)**: every server option works here too (custom `access`, lifecycle hooks, `waitUntil`…), and a non-Prisma store can mount through `@siteping/server` alone

## Documentation

The Prisma options, the exact Prisma schema and screenshot storage: **[siteping.dev/docs/adapters/prisma](https://siteping.dev/docs/adapters/prisma)**. The security model and the full HTTP reference (bodies, query params, errors, validation limits): **[siteping.dev/docs/server](https://siteping.dev/docs/server)**.

## License

[MIT](https://github.com/siteping/siteping/blob/main/LICENSE)
