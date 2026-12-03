/**
 * The published conformance suite against PrismaStore over a REAL database
 * (#249). The other PrismaStore tests run on an in-memory double, and the
 * store casts every delegate result `as FeedbackRecord`: only a real
 * database shows what the casts can hide — a column read back as a string
 * where the record holds a `Date`, a field the schema lacks, filter,
 * ordering or cascade semantics drifting from the in-memory pipeline.
 *
 * The schema is not hand-written: the CLI's `sync` writes the Siteping
 * models from `SITEPING_MODELS` into a bare schema, exactly as it does for
 * a user, then `prisma generate` and `prisma db push` build the client and
 * the database (about 2 s).
 *
 * It follows the Prisma installed, so CI can back the whole
 * `@prisma/client` peer range (#512):
 * - Prisma 7 (the workspace's): SQLite through libSQL's driver adapter,
 *   the datasource URL in `prisma.config.ts`, the `prisma-client` generator.
 * - Prisma 5 and 6 (the `prisma-compat` CI job installs them): the
 *   `prisma-client-js` generator and the URL in the schema, on SQLite, or
 *   on the PostgreSQL or MySQL database `SITEPING_CONFORMANCE_DATABASE_URL`
 *   points at, by its scheme. SQLite has no Json column before Prisma 6.2,
 *   which the job keeps to PostgreSQL.
 */

import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { PrismaLibSql } from "@prisma/adapter-libsql";
import type { FeedbackRecord } from "@siteping/core";
import { StoreValueTooLongError } from "@siteping/core";
import { testSitepingStore } from "@siteping/core/testing";
import { afterAll, describe, expect, it } from "vitest";
import { syncPrismaModels } from "../../cli/src/generators/prisma.js";
import { type PrismaModelDelegate, PrismaStore, type SitepingPrismaClient } from "../src/index.js";

/** The generated client, as far as this test drives it. */
type TestClient = SitepingPrismaClient & {
  sitepingComment: PrismaModelDelegate;
  sitepingAnnotation: PrismaModelDelegate;
  $disconnect(): Promise<void>;
};

const packageDir = fileURLToPath(new URL("..", import.meta.url));
const prismaMajor = Number(
  (
    JSON.parse(readFileSync(join(packageDir, "node_modules", "prisma", "package.json"), "utf8")) as { version: string }
  ).version.split(".")[0],
);
// Empty means unset: the CI matrix passes an empty value for its SQLite lane.
const serverUrl = process.env.SITEPING_CONFORMANCE_DATABASE_URL || undefined;
if (serverUrl && prismaMajor >= 7) {
  throw new Error("SITEPING_CONFORMANCE_DATABASE_URL is read on Prisma 5 and 6 only: Prisma 7 runs on SQLite here");
}
function providerOf(url: string | undefined): "postgresql" | "mysql" | "sqlite" {
  if (url === undefined) return "sqlite";
  if (/^postgres(ql)?:/.test(url)) return "postgresql";
  if (/^mysql:/.test(url)) return "mysql";
  throw new Error("SITEPING_CONFORMANCE_DATABASE_URL must be a postgresql:// or mysql:// URL");
}
const provider = providerOf(serverUrl);

// The generated client imports `@prisma/client`, so it must live inside the
// package to resolve it; `.generated/` is git- and Biome-ignored.
const generatedRoot = join(packageDir, "__tests__", ".generated");
mkdirSync(generatedRoot, { recursive: true });
const clientDir = mkdtempSync(join(generatedRoot, `${provider}-`));
const workDir = mkdtempSync(join(tmpdir(), `siteping-${provider}-`));
const databaseUrl = serverUrl ?? `file:${join(workDir, "test.db")}`;
const schemaPath = join(workDir, "schema.prisma");

const generator =
  prismaMajor >= 7
    ? `generator client {\n  provider = "prisma-client"\n  output   = ${JSON.stringify(clientDir)}\n}`
    : `generator client {\n  provider = "prisma-client-js"\n  output   = ${JSON.stringify(clientDir)}\n}`;
const datasource =
  prismaMajor >= 7
    ? `datasource db {\n  provider = "${provider}"\n}`
    : `datasource db {\n  provider = "${provider}"\n  url      = ${JSON.stringify(databaseUrl)}\n}`;
writeFileSync(schemaPath, `${generator}\n\n${datasource}\n`);
syncPrismaModels(schemaPath);

const prismaCli = join(packageDir, "node_modules", ".bin", "prisma");
const location =
  prismaMajor >= 7
    ? (() => {
        const config = join(workDir, "prisma.config.ts");
        writeFileSync(
          config,
          `export default { schema: "schema.prisma", datasource: { url: ${JSON.stringify(databaseUrl)} } };\n`,
        );
        return ["--config", config];
      })()
    : ["--schema", schemaPath];
const push = prismaMajor >= 7 ? ["db", "push"] : ["db", "push", "--skip-generate"];
for (const command of [["generate"], push]) {
  execFileSync(prismaCli, [...command, ...location], {
    cwd: workDir,
    env: { ...process.env, CHECKPOINT_DISABLE: "1", PRISMA_HIDE_UPDATE_MESSAGE: "1" },
    stdio: "pipe",
  });
}

type ClientConstructor = new (options?: { adapter: PrismaLibSql }) => TestClient;
const prisma =
  prismaMajor >= 7
    ? new (
        (await import(pathToFileURL(join(clientDir, "client.ts")).href)) as { PrismaClient: ClientConstructor }
      ).PrismaClient({ adapter: new PrismaLibSql({ url: databaseUrl }) })
    : // `prisma-client-js` writes a CommonJS module.
      new (
        (await import(pathToFileURL(join(clientDir, "index.js")).href)) as { PrismaClient: ClientConstructor }
      ).PrismaClient();

afterAll(async () => {
  await prisma.$disconnect();
  rmSync(clientDir, { recursive: true, force: true });
  rmSync(workDir, { recursive: true, force: true });
  try {
    rmdirSync(generatedRoot); // only when no other run still uses it
  } catch {
    // not empty
  }
});

// `mode: "insensitive"` exists on PostgreSQL only. On MySQL, `contains` is
// a `LIKE` under the column's collation, which Prisma makes case-insensitive
// (`utf8mb4_unicode_ci`). On SQLite, `LIKE` folds ASCII only, so the suite
// asserts same-case matching.
const caseInsensitiveSearch = provider === "postgresql";
const searchIgnoresCase = provider !== "sqlite";

describe(`PrismaStore on ${provider}, Prisma ${prismaMajor}`, () => {
  testSitepingStore(
    async () => {
      // A fresh, empty store per test. Children first, so the reset never
      // leans on the cascade the suite itself checks.
      await prisma.sitepingComment.deleteMany({ where: {} });
      await prisma.sitepingAnnotation.deleteMany({ where: {} });
      await prisma.sitepingFeedback.deleteMany({ where: {} });
      return new PrismaStore(prisma, { caseInsensitiveSearch });
    },
    { caseInsensitiveSearch: searchIgnoresCase },
  );

  // `sync` gives the schema `SitepingComment.attachments`: the generated
  // client must say so, and the store discard the thread's uploaded images
  // with their comment, feedback and project — reading them from a real JSON
  // column, through a `delete` that includes the thread.
  it("detects comment attachments and discards their uploads with the comment, the feedback and the project", async () => {
    await prisma.sitepingComment.deleteMany({ where: {} });
    await prisma.sitepingFeedback.deleteMany({ where: {} });
    const discarded: string[] = [];
    let uploads = 0;
    const store = new PrismaStore(prisma, {
      caseInsensitiveSearch,
      screenshotStorage: {
        upload: async () => ({ url: `https://cdn.example.com/${++uploads}` }),
        delete: async (url) => {
          discarded.push(url);
        },
      },
    });
    const image = { dataUrl: "data:image/png;base64,iVBORw0KGgo=" };
    const feedback = (clientId: string) =>
      store.createFeedback({
        projectName: "pictures",
        type: "bug",
        message: "m",
        status: "open",
        url: "https://example.com/",
        viewport: "1x1",
        userAgent: "ua",
        authorName: "a",
        authorEmail: "a@example.com",
        clientId,
        annotations: [],
      });
    const comment = (feedbackId: string, clientId: string, attachments: { dataUrl: string }[]) =>
      store.addComment?.(feedbackId, {
        body: "b",
        authorName: "a",
        authorEmail: "a@example.com",
        authorRole: "client",
        clientId,
        attachments,
      });

    expect(store.commentAttachments).toBe(true);
    const first = await feedback("pictures-1");
    const second = await feedback("pictures-2");
    const doomed = await comment(first.id, "pictured-1", [image, image]);
    await comment(first.id, "pictured-2", [image]);
    await comment(first.id, "plain", []);
    await comment(second.id, "pictured-3", [image]);
    expect((await store.findByClientId("pictures-1"))?.comments?.map((c) => c.attachments)).toEqual([
      [{ url: "https://cdn.example.com/1" }, { url: "https://cdn.example.com/2" }],
      [{ url: "https://cdn.example.com/3" }],
      null,
    ]);

    await store.deleteComment?.(first.id, doomed?.id ?? "");
    expect(discarded).toEqual(["https://cdn.example.com/1", "https://cdn.example.com/2"]);
    await store.deleteFeedback(first.id);
    expect(discarded.slice(2)).toEqual(["https://cdn.example.com/3"]);
    await store.deleteAllFeedbacks("pictures");
    expect(discarded.slice(3)).toEqual(["https://cdn.example.com/4"]);
  });

  it("reads annotations in submission order, even once a row has moved on disk", async () => {
    await prisma.sitepingAnnotation.deleteMany({ where: {} });
    await prisma.sitepingFeedback.deleteMany({ where: {} });
    const store = new PrismaStore(prisma, { caseInsensitiveSearch });
    const submitted = ["#a", "#b", "#c", "#d", "#e", "#f", "#g", "#h"];
    const created = await store.createFeedback({
      projectName: "order",
      type: "bug",
      message: "m",
      status: "open",
      url: "https://example.com/",
      viewport: "1x1",
      userAgent: "ua",
      authorName: "a",
      authorEmail: "a@example.com",
      clientId: "annotation-order",
      annotations: submitted.map((cssSelector) => ({
        cssSelector,
        xpath: "/html/body",
        textSnippet: "",
        elementTag: "DIV",
        textPrefix: "",
        textSuffix: "",
        fingerprint: "0:0:0",
        neighborText: "",
        xPct: 0,
        yPct: 0,
        wPct: 1,
        hPct: 1,
        scrollX: 0,
        scrollY: 0,
        viewportW: 1280,
        viewportH: 800,
        devicePixelRatio: 1,
      })),
    });
    // PostgreSQL writes an updated row as a new version at the end of the
    // table, so a read without `orderBy` returns this one last.
    await prisma.sitepingAnnotation.update({
      where: { id: created.annotations[0]?.id },
      data: { textSnippet: "moved" },
    });
    const selectors = (record: FeedbackRecord | null | undefined) => record?.annotations.map((a) => a.cssSelector);

    expect(selectors(created)).toEqual(submitted);
    expect(selectors(await store.findByClientId("annotation-order"))).toEqual(submitted);
    expect(selectors((await store.getFeedbacks({ projectName: "order" })).feedbacks[0])).toEqual(submitted);
  });

  // A btree index entry holds 2704 bytes at most. 1000 CJK characters take
  // 3000 in UTF-8, past the `(projectName, url)` index, while the HTTP cap
  // (2000 characters) accepts them. Characters that repeat would compress.
  it.runIf(provider === "postgresql")(
    "refuses a URL past the index row size limit as too long, and stores nothing",
    async () => {
      await prisma.sitepingFeedback.deleteMany({ where: {} });
      const store = new PrismaStore(prisma, { caseInsensitiveSearch });
      let seed = 1;
      const path = Array.from({ length: 1000 }, () => {
        seed = (seed * 1103515245 + 12345) % 2 ** 31;
        return String.fromCharCode(0x4e00 + (seed % 20000));
      }).join("");
      const error = await store
        .createFeedback({
          projectName: "limits",
          type: "bug",
          message: "m",
          status: "open",
          url: `https://example.com/${path}`,
          viewport: "1x1",
          userAgent: "ua",
          authorName: "a",
          authorEmail: "a@example.com",
          clientId: "index-row-size",
          annotations: [],
        })
        .catch((e: unknown) => e);

      expect(error).toBeInstanceOf(StoreValueTooLongError);
      expect(await prisma.sitepingFeedback.count({ where: {} })).toBe(0);
    },
  );

  // MySQL's utf8mb4_unicode_ci, the collation Prisma gives its tables, finds
  // these three names with a filter on any of them.
  it("deleteAllFeedbacks deletes the exact project only, never a lookalike", async () => {
    await prisma.sitepingFeedback.deleteMany({ where: {} });
    const store = new PrismaStore(prisma, { caseInsensitiveSearch });
    for (const [index, projectName] of ["acme", "ACME ", "Acmé"].entries()) {
      await store.createFeedback({
        projectName,
        type: "bug",
        message: "m",
        status: "open",
        url: "https://example.com/",
        viewport: "1x1",
        userAgent: "ua",
        authorName: "a",
        authorEmail: "a@example.com",
        clientId: `lookalike-${index}`,
        annotations: [],
      });
    }

    await store.deleteAllFeedbacks("acme");

    const rows = (await prisma.sitepingFeedback.findMany({ where: {}, select: { projectName: true } })) as {
      projectName: string;
    }[];
    expect(rows.map((row) => row.projectName).sort()).toEqual(["ACME ", "Acmé"]);
  });
});
