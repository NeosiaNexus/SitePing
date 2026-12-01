import { StoreDuplicateError, StoreNotFoundError, StoreValueTooLongError } from "@siteping/core";
import { testSitepingStore } from "@siteping/core/testing";
import { describe, expect, it, vi } from "vitest";
import { PrismaStore } from "../src/index.js";
import { fakePrisma } from "./fake-prisma.js";

// ---------------------------------------------------------------------------
// Contract conformance — the suite third-party adapters run, against our own
// production adapter, through an in-memory Prisma double.
// ---------------------------------------------------------------------------

describe("PrismaStore", () => {
  testSitepingStore(() => new PrismaStore(fakePrisma()), {
    // No `_activeProvider` on the double → `contains` without `mode`, i.e.
    // case-sensitive like Postgres `LIKE`.
    caseInsensitiveSearch: false,
  });
});

// ---------------------------------------------------------------------------
// Contract details asserted directly on the delegate calls
// ---------------------------------------------------------------------------

function spyDelegate() {
  return {
    sitepingFeedback: {
      create: vi.fn(),
      findMany: vi.fn().mockResolvedValue([]),
      findUnique: vi.fn().mockResolvedValue(null),
      update: vi.fn(),
      delete: vi.fn(),
      deleteMany: vi.fn(),
      count: vi.fn().mockResolvedValue(0),
    },
  };
}

function prismaError(code: string): Error & { code: string } {
  return Object.assign(new Error(`Prisma ${code}`), { code });
}

describe("PrismaStore — pagination clamp", () => {
  it("caps limit at 100 before calling findMany", async () => {
    const prisma = spyDelegate();
    await new PrismaStore(prisma).getFeedbacks({ projectName: "p", limit: 500 });
    const args = prisma.sitepingFeedback.findMany.mock.calls[0]?.[0] as { take: number };
    expect(args.take).toBe(100);
  });

  it("clamps a page below 1 to the first page (never a negative skip)", async () => {
    const prisma = spyDelegate();
    await new PrismaStore(prisma).getFeedbacks({ projectName: "p", page: 0 });
    const args = prisma.sitepingFeedback.findMany.mock.calls[0]?.[0] as { skip: number; take: number };
    expect(args.skip).toBe(0);
    expect(args.take).toBe(50);
  });

  it("derives skip from the clamped window", async () => {
    const prisma = spyDelegate();
    await new PrismaStore(prisma).getFeedbacks({ projectName: "p", page: 3, limit: 20 });
    const args = prisma.sitepingFeedback.findMany.mock.calls[0]?.[0] as { skip: number; take: number };
    expect(args).toMatchObject({ skip: 40, take: 20 });
  });

  it("answers an unreachable page from count alone, never forwarding the offset to findMany", async () => {
    const prisma = spyDelegate();
    prisma.sitepingFeedback.count.mockResolvedValue(7);
    const result = await new PrismaStore(prisma).getFeedbacks({ projectName: "p", page: 1e18, limit: 100 });
    expect(result).toEqual({ feedbacks: [], total: 7 });
    expect(prisma.sitepingFeedback.findMany).not.toHaveBeenCalled();
    expect(prisma.sitepingFeedback.count).toHaveBeenCalledWith({ where: { projectName: "p" } });
  });
});

describe("PrismaStore — ordering", () => {
  it("breaks createdAt ties by id so pages never overlap or skip rows", async () => {
    // Rows sharing a createdAt have no defined SQL order: without a unique
    // tie-breaker, OFFSET pagination can repeat one row and skip another.
    const prisma = spyDelegate();
    await new PrismaStore(prisma).getFeedbacks({ projectName: "p", page: 2, limit: 10 });
    const args = prisma.sitepingFeedback.findMany.mock.calls[0]?.[0] as { orderBy: unknown };
    expect(args.orderBy).toEqual([{ createdAt: "desc" }, { id: "desc" }]);
  });
});

describe("PrismaStore annotation order", () => {
  it("returns a feedback's annotations in submission order from every read", async () => {
    // `annotations[0]` is the primary anchor (dashboard evidence card, widget
    // detail), and SQL returns a relation's rows in no particular order.
    const store = new PrismaStore(fakePrisma());
    const annotation = (cssSelector: string) => ({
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
    });
    const submitted = ["#first", "#second", "#third"];
    const created = await store.createFeedback({
      projectName: "p",
      type: "bug",
      message: "m",
      status: "open",
      url: "/",
      viewport: "1x1",
      userAgent: "ua",
      authorName: "a",
      authorEmail: "a@example.com",
      clientId: "c1",
      annotations: submitted.map(annotation),
    });
    const selectors = (record: { annotations: { cssSelector: string }[] } | null | undefined) =>
      record?.annotations.map((a) => a.cssSelector);

    expect(selectors(created)).toEqual(submitted);
    expect(selectors(await store.findByClientId("c1"))).toEqual(submitted);
    expect(selectors((await store.getFeedbacks({ projectName: "p" })).feedbacks[0])).toEqual(submitted);
    expect(selectors(await store.updateFeedback(created.id, { status: "open", resolvedAt: null }))).toEqual(submitted);
  });
});

describe("PrismaStore deleteAllFeedbacks under a collation that folds project names", () => {
  // MySQL's utf8mb4_unicode_ci, which Prisma gives its tables, matches these
  // three names with one another, so a `projectName` filter finds all three.
  const lookalikes = ["acme", "ACME ", "Acmé"];

  function input(projectName: string, clientId: string) {
    return {
      projectName,
      type: "bug" as const,
      message: "m",
      status: "open" as const,
      url: "/",
      viewport: "1x1",
      userAgent: "ua",
      authorName: "a",
      authorEmail: "a@example.com",
      clientId,
      annotations: [],
      screenshotDataUrl: "data:image/jpeg;base64,/9j/4AAQ",
    };
  }

  async function seed() {
    const prisma = fakePrisma({ mysqlCollation: true });
    const deleted: string[] = [];
    const store = new PrismaStore(prisma, {
      screenshotStorage: {
        upload: async (_dataUrl, { feedbackId }) => ({ url: `https://cdn.example/${feedbackId}.jpg` }),
        delete: async (url) => {
          deleted.push(url);
        },
      },
      logger: { warn: () => {} },
    });
    const created = [];
    for (const [index, name] of [...lookalikes, "other"].entries()) {
      created.push(await store.createFeedback(input(name, `c${index}`)));
    }
    return { prisma, store, deleted, created };
  }

  async function remainingNames(prisma: ReturnType<typeof fakePrisma>): Promise<string[]> {
    const rows = (await prisma.sitepingFeedback.findMany({ where: {}, select: { projectName: true } })) as {
      projectName: string;
    }[];
    return rows.map((row) => row.projectName).sort();
  }

  it("deletes the exact project's rows and screenshots, never a lookalike's", async () => {
    const { prisma, store, deleted, created } = await seed();
    expect((await store.getFeedbacks({ projectName: "acme" })).total).toBe(3);

    await store.deleteAllFeedbacks("acme");

    expect(await remainingNames(prisma)).toEqual(["ACME ", "Acmé", "other"]);
    expect(deleted).toEqual([created[0]?.screenshotUrl]);
  });

  it("deletes in one statement by name, as before, when the filter finds no other name", async () => {
    for (const prisma of [fakePrisma(), fakePrisma({ mysqlCollation: true })]) {
      const store = new PrismaStore(prisma);
      await store.createFeedback(input("acme", "c0"));
      await store.createFeedback(input("acme", "c1"));
      await store.createFeedback(input("other", "c2"));
      const deleteMany = vi.spyOn(prisma.sitepingFeedback, "deleteMany");

      await store.deleteAllFeedbacks("acme");

      expect(deleteMany).toHaveBeenCalledExactlyOnceWith({ where: { projectName: "acme" } });
      expect(await remainingNames(prisma)).toEqual(["other"]);
    }
  });

  it("deletes by id, never by name, when the filter finds a lookalike", async () => {
    const { prisma, store } = await seed();
    const deleteMany = vi.spyOn(prisma.sitepingFeedback, "deleteMany");

    await store.deleteAllFeedbacks("acme");

    expect(deleteMany).toHaveBeenCalledExactlyOnceWith({ where: { id: { in: [expect.any(String)] } } });
  });

  it("deletes a lookalike only when it is the project asked for", async () => {
    const { prisma, store, deleted, created } = await seed();

    await store.deleteAllFeedbacks("ACME ");

    expect(await remainingNames(prisma)).toEqual(["Acmé", "acme", "other"]);
    expect(deleted).toEqual([created[1]?.screenshotUrl]);
  });
});

describe("PrismaStore — verifyProjectOwnership", () => {
  it("reads only projectName, never the whole row (inline screenshot, diagnostics)", async () => {
    const prisma = spyDelegate();
    prisma.sitepingFeedback.findUnique.mockResolvedValue({ projectName: "p" });

    await expect(new PrismaStore(prisma).verifyProjectOwnership("fb-1", "p")).resolves.toBe(true);

    expect(prisma.sitepingFeedback.findUnique).toHaveBeenCalledWith({
      where: { id: "fb-1" },
      select: { projectName: true },
    });
  });
});

describe("PrismaStore — store error translation", () => {
  it("updateFeedback throws StoreNotFoundError (with the Prisma error as cause) on P2025", async () => {
    const prisma = spyDelegate();
    const original = prismaError("P2025");
    prisma.sitepingFeedback.update.mockRejectedValue(original);

    const error = await new PrismaStore(prisma)
      .updateFeedback("missing", { status: "resolved", resolvedAt: new Date() })
      .catch((e: unknown) => e);

    expect(error).toBeInstanceOf(StoreNotFoundError);
    expect((error as Error).cause).toBe(original);
  });

  it("deleteFeedback throws StoreNotFoundError on P2025", async () => {
    const prisma = spyDelegate();
    prisma.sitepingFeedback.delete.mockRejectedValue(prismaError("P2025"));
    await expect(new PrismaStore(prisma).deleteFeedback("missing")).rejects.toThrow(StoreNotFoundError);
  });

  it("createFeedback throws StoreDuplicateError on P2002", async () => {
    const prisma = spyDelegate();
    prisma.sitepingFeedback.create.mockRejectedValue(prismaError("P2002"));
    await expect(
      new PrismaStore(prisma).createFeedback({
        projectName: "p",
        type: "bug",
        message: "m",
        status: "open",
        url: "/",
        viewport: "1x1",
        userAgent: "ua",
        authorName: "a",
        authorEmail: "a@example.com",
        clientId: "c1",
        annotations: [],
      }),
    ).rejects.toThrow(StoreDuplicateError);
  });

  it("createFeedback and addComment throw StoreValueTooLongError on P2000, a value longer than its column", async () => {
    const original = prismaError("P2000");
    const prisma = fakePrisma();
    vi.spyOn(prisma.sitepingFeedback, "create").mockRejectedValue(original);
    vi.spyOn(prisma.sitepingComment as NonNullable<typeof prisma.sitepingComment>, "create").mockRejectedValue(
      original,
    );
    const store = new PrismaStore(prisma);

    const created = await store
      .createFeedback({
        projectName: "p",
        type: "bug",
        message: "m",
        status: "open",
        url: "/",
        viewport: "1x1",
        userAgent: "ua".repeat(100),
        authorName: "a",
        authorEmail: "a@example.com",
        clientId: "c1",
        annotations: [],
      })
      .catch((e: unknown) => e);
    const commented = await store
      .addComment?.("fb-1", {
        body: "b",
        authorName: "a".repeat(195),
        authorEmail: "",
        authorRole: "client",
        clientId: "c2",
      })
      .catch((e: unknown) => e);

    for (const error of [created, commented]) {
      expect(error).toBeInstanceOf(StoreValueTooLongError);
      expect((error as Error).cause).toBe(original);
    }
  });

  describe("PostgreSQL's index row size limit", () => {
    // What PostgreSQL 17 raised, through Prisma, for a URL of 964 random CJK
    // characters (2864 bytes in UTF-8): the `(projectName, url)` btree index
    // holds an entry of 2704 bytes at most.
    const indexRowMessage =
      'index row size 2880 exceeds btree version 4 maximum 2704 for index \\"SitepingFeedback_projectName_url_idx\\"';
    /** Prisma's Rust query engine (5, 6): an unknown request error, the SQLSTATE in its message only. */
    const fromQueryEngine = (sqlState: string, message = indexRowMessage) =>
      Object.assign(
        new Error(
          `\nInvalid \`this.prisma.sitepingFeedback.create()\` invocation:\n\n\nError occurred during query execution:\nConnectorError(ConnectorError { user_facing_error: None, kind: QueryError(PostgresError { code: "${sqlState}", message: "${message}", severity: "ERROR", detail: None, column: None, hint: None }), transient: false })`,
        ),
        { name: "PrismaClientUnknownRequestError", clientVersion: "6.19.3" },
      );
    /** A driver adapter (`@prisma/adapter-pg`, Prisma 7): P2039, the SQLSTATE in `meta`. */
    const fromDriverAdapter = (sqlState: string, message = indexRowMessage) =>
      Object.assign(new Error(`Database error. Code: \`${sqlState}\`. Message: \`${message}\``), {
        name: "PrismaClientKnownRequestError",
        code: "P2039",
        meta: {
          modelName: "SitepingFeedback",
          driverAdapterError: {
            name: "DriverAdapterError",
            cause: { originalCode: sqlState, originalMessage: message, kind: "postgres", code: sqlState },
          },
        },
      });
    const input = {
      projectName: "p",
      type: "bug" as const,
      message: "m",
      status: "open" as const,
      url: `https://example.com/${"漢".repeat(1000)}`,
      viewport: "1x1",
      userAgent: "ua",
      authorName: "a",
      authorEmail: "a@example.com",
      clientId: "c1",
      annotations: [],
    };

    it.each([
      ["the query engine", fromQueryEngine("54000")],
      ["a driver adapter", fromDriverAdapter("54000")],
    ])("createFeedback throws StoreValueTooLongError on SQLSTATE 54000 from %s", async (_, original) => {
      const prisma = spyDelegate();
      prisma.sitepingFeedback.create.mockRejectedValue(original);
      const error = await new PrismaStore(prisma).createFeedback(input).catch((e: unknown) => e);
      expect(error).toBeInstanceOf(StoreValueTooLongError);
      expect((error as Error).cause).toBe(original);
    });

    it.each([
      ["another SQLSTATE from the query engine", fromQueryEngine("53300", "sorry, too many clients already")],
      ["another SQLSTATE from a driver adapter", fromDriverAdapter("57014", "canceling statement due to user request")],
      ["an error that is not Prisma's quoting the engine", new Error(fromQueryEngine("54000").message)],
      [
        "a driver adapter error of another database",
        Object.assign(fromDriverAdapter("54000"), {
          meta: { driverAdapterError: { cause: { originalCode: "54000", kind: "mysql" } } },
        }),
      ],
    ])("lets %s through untouched", async (_, original) => {
      const prisma = spyDelegate();
      prisma.sitepingFeedback.create.mockRejectedValue(original);
      await expect(new PrismaStore(prisma).createFeedback(input)).rejects.toBe(original);
    });
  });

  it("lets unrelated errors through untouched", async () => {
    const prisma = spyDelegate();
    const outage = new Error("connection refused");
    prisma.sitepingFeedback.update.mockRejectedValue(outage);
    await expect(new PrismaStore(prisma).updateFeedback("fb-1", { status: "open", resolvedAt: null })).rejects.toBe(
      outage,
    );
  });
});
