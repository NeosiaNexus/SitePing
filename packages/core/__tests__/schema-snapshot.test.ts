import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { type FieldDef, type ModelDef, SITEPING_MODELS } from "../src/schema.js";

// The database schema freezes at 1.0: every existing install holds tables
// `sync` wrote from SITEPING_MODELS. `api/database-schema.json` records the
// models as committed; a change to them fails here until the snapshot is
// updated (`bun run schema:update`), so it shows up as a reviewed diff. On top
// of that, the rules below refuse, against the committed snapshot, the changes
// an existing database can't follow within a major. They read the snapshot as
// committed, before an update rewrites it, and the update is refused while a
// rule fails.

const SNAPSHOT_FROM_TEST = "../../../api/database-schema.json";
const SNAPSHOT_PATH = fileURLToPath(new URL(SNAPSHOT_FROM_TEST, import.meta.url));

/** A field as the snapshot records it: the keys of `FieldDef` that are set, in a fixed order. */
interface SnapshotField {
  type: string;
  optional?: true;
  default?: string;
  isId?: true;
  isUnique?: true;
  isUpdatedAt?: true;
  nativeType?: string;
  maxLength?: number;
  relation?: {
    kind: string;
    model: string;
    fields?: string[];
    references?: string[];
    onDelete?: string;
  };
}

interface SnapshotModel {
  fields: Record<string, SnapshotField>;
  indexes: string[][];
}

type Snapshot = Record<string, SnapshotModel>;

function snapshotField(def: FieldDef): SnapshotField {
  const field: SnapshotField = { type: def.type };
  if (def.optional) field.optional = true;
  if (def.default !== undefined) field.default = def.default;
  if (def.isId) field.isId = true;
  if (def.isUnique) field.isUnique = true;
  if (def.isUpdatedAt) field.isUpdatedAt = true;
  if (def.nativeType !== undefined) field.nativeType = def.nativeType;
  if (def.maxLength !== undefined) field.maxLength = def.maxLength;
  if (def.relation) {
    const { kind, model, fields, references, onDelete } = def.relation;
    field.relation = { kind, model };
    if (fields) field.relation.fields = [...fields];
    if (references) field.relation.references = [...references];
    if (onDelete) field.relation.onDelete = onDelete;
  }
  return field;
}

function snapshotOf(models: Record<string, ModelDef>): Snapshot {
  return Object.fromEntries(
    Object.entries(models).map(([name, model]) => [
      name,
      {
        fields: Object.fromEntries(Object.entries(model.fields).map(([field, def]) => [field, snapshotField(def)])),
        indexes: (model.indexes ?? []).map((index) => [...index.fields]),
      },
    ]),
  );
}

/** JSON with one line per field and per model's index list, so a diff names the field it touches. */
function serialize(snapshot: Snapshot): string {
  const models = Object.entries(snapshot).map(([name, model]) => {
    const fields = Object.entries(model.fields).map(
      ([field, def]) => `      ${JSON.stringify(field)}: ${JSON.stringify(def)}`,
    );
    return [
      `  ${JSON.stringify(name)}: {`,
      `    "fields": {`,
      fields.join(",\n"),
      `    },`,
      `    "indexes": ${JSON.stringify(model.indexes)}`,
      `  }`,
    ].join("\n");
  });
  return `{\n${models.join(",\n")}\n}\n`;
}

/**
 * Longest value a plain `String` holds on MySQL, where Prisma maps it to
 * `VARCHAR(191)`: past it, `sync` gives the column a text type. Mirrors
 * `MYSQL_VARCHAR_LENGTH` and `nativeTypeFor` in `packages/cli/src/generators/prisma.ts`.
 */
const MYSQL_VARCHAR_LENGTH = 191;
const MYSQL_TEXT_TYPES: ReadonlySet<string> = new Set(["Text", "MediumText", "LongText"]);

/** Whether MySQL stores the column as `TEXT`, `BLOB` or `JSON`, which it refuses a default to (ERROR 1101). */
function isMysqlTextBlobOrJson(field: SnapshotField): boolean {
  if (field.relation) return false;
  if (field.type === "Json" || field.type === "Bytes") return true;
  if (field.type !== "String") return false;
  if (field.nativeType !== undefined && MYSQL_TEXT_TYPES.has(field.nativeType)) return true;
  return (field.maxLength ?? 0) > MYSQL_VARCHAR_LENGTH;
}

/** `now()`, `cuid()`, `dbgenerated(…)`: computed, not a value the database can fill existing rows with. */
function isFunctionDefault(value: string): boolean {
  return /^\w+\(.*\)$/.test(value);
}

/**
 * Every change in `current` that a database synced from `committed` can't
 * follow within a major, one line each. Without a committed snapshot (the
 * first run, or a major starting a new baseline), only the rules that hold
 * for any schema apply.
 */
function schemaProblems(committed: Snapshot | null, current: Snapshot): string[] {
  const problems: string[] = [];

  for (const [modelName, model] of Object.entries(current)) {
    for (const [fieldName, field] of Object.entries(model.fields)) {
      if (field.default !== undefined && isMysqlTextBlobOrJson(field)) {
        problems.push(
          `${modelName}.${fieldName}: a default on a column MySQL stores as TEXT, BLOB or JSON, which MySQL refuses (ERROR 1101). Make the column nullable instead.`,
        );
      }
    }
  }
  if (!committed) return problems;

  for (const [modelName, before] of Object.entries(committed)) {
    const after = current[modelName];
    if (!after) {
      problems.push(`${modelName}: model removed. Existing databases hold this table.`);
      continue;
    }
    for (const [fieldName, old] of Object.entries(before.fields)) {
      const at = `${modelName}.${fieldName}`;
      const now = after.fields[fieldName];
      if (!now) {
        problems.push(`${at}: field removed. Existing databases hold this column.`);
        continue;
      }
      if (now.type !== old.type) {
        problems.push(`${at}: type changed from ${old.type} to ${now.type}.`);
      } else if (JSON.stringify(now.relation) !== JSON.stringify(old.relation)) {
        problems.push(
          `${at}: relation changed from ${JSON.stringify(old.relation)} to ${JSON.stringify(now.relation)}.`,
        );
      }
      if (old.optional && !now.optional) {
        problems.push(`${at}: made required. Existing rows may hold NULL.`);
      }
    }
    // A new required column must get a value for the rows the table already
    // holds. A relation field has no column of its own (its foreign key is a
    // field of its own, checked here).
    for (const [fieldName, field] of Object.entries(after.fields)) {
      if (fieldName in before.fields || field.relation || field.optional) continue;
      const at = `${modelName}.${fieldName}`;
      if (field.isUpdatedAt) {
        if (field.default !== "now()") {
          problems.push(
            `${at}: new required @updatedAt column without @default(now()): ADD COLUMN … NOT NULL fails on a table that has rows. Make it nullable or add default "now()".`,
          );
        }
      } else if (field.default === undefined || isFunctionDefault(field.default)) {
        problems.push(
          `${at}: new required column without a literal default: ADD COLUMN … NOT NULL fails on a table that has rows. Make it nullable or give it a literal default.`,
        );
      }
    }
  }
  return problems;
}

/** The snapshot as committed, read before an update can rewrite it. */
const committed: Snapshot | null = existsSync(SNAPSHOT_PATH)
  ? (JSON.parse(readFileSync(SNAPSHOT_PATH, "utf8")) as Snapshot)
  : null;
const current = snapshotOf(SITEPING_MODELS);
const problems = schemaProblems(committed, current);

const RULES_MESSAGE =
  "SITEPING_MODELS changed in a way existing databases can't follow within a major. A 1.x minor only adds a table, " +
  "or a column that is nullable or has a literal default (see CONTRIBUTING.md, Database schema snapshot)";

describe("SITEPING_MODELS against api/database-schema.json", () => {
  it("changes only in ways an existing database can follow", () => {
    expect(problems, RULES_MESSAGE).toEqual([]);
  });

  it("matches the committed snapshot: after an intended change, run `bun run schema:update`", async () => {
    // A rule failure blocks the update too, so the baseline never moves past a breaking change.
    expect(problems, `${RULES_MESSAGE}; the snapshot is not updated until it does`).toEqual([]);
    await expect(
      serialize(current),
      "api/database-schema.json is out of date with SITEPING_MODELS: run `bun run schema:update` and commit it with the change",
    ).toMatchFileSnapshot(SNAPSHOT_FROM_TEST);
  });

  it("round-trips: the committed file parses back to the models", () => {
    expect(JSON.parse(serialize(current))).toEqual(current);
  });
});

// ---------------------------------------------------------------------------
// The rules themselves, on hand-made schemas
// ---------------------------------------------------------------------------

function model(fields: Record<string, SnapshotField>): SnapshotModel {
  return { fields, indexes: [] };
}

const BASE: Snapshot = {
  Feedback: model({
    id: { type: "String", default: "cuid()", isId: true },
    status: { type: "String", default: '"open"' },
    message: { type: "String", nativeType: "Text", maxLength: 5000 },
    note: { type: "String", optional: true },
    updatedAt: { type: "DateTime", isUpdatedAt: true },
    comments: { type: "Comment", relation: { kind: "1-to-many", model: "Comment" } },
  }),
  Comment: model({
    id: { type: "String", default: "cuid()", isId: true },
    feedbackId: { type: "String" },
    feedback: {
      type: "Feedback",
      relation: {
        kind: "many-to-1",
        model: "Feedback",
        fields: ["feedbackId"],
        references: ["id"],
        onDelete: "Cascade",
      },
    },
  }),
};

function withFeedbackFields(fields: Record<string, SnapshotField | undefined>): Snapshot {
  const next = structuredClone(BASE);
  const target = next.Feedback as SnapshotModel;
  for (const [name, field] of Object.entries(fields)) {
    if (field === undefined) delete target.fields[name];
    else target.fields[name] = field;
  }
  return next;
}

describe("schemaProblems", () => {
  it("accepts an unchanged schema, and a schema with no committed baseline", () => {
    expect(schemaProblems(BASE, BASE)).toEqual([]);
    expect(schemaProblems(null, BASE)).toEqual([]);
  });

  it("accepts the additions a minor may make", () => {
    const next = withFeedbackFields({
      tag: { type: "String", optional: true },
      priority: { type: "Int", default: "0" },
      kind: { type: "String", default: '"bug"', maxLength: 191 },
      payload: { type: "Json", optional: true },
      editedAt: { type: "DateTime", isUpdatedAt: true, default: "now()" },
      touchedAt: { type: "DateTime", optional: true, isUpdatedAt: true },
      votes: { type: "Vote", relation: { kind: "1-to-many", model: "Vote" } },
      note: { type: "String", optional: true, nativeType: "Text" },
    });
    // A new table has no rows to fill: its required columns need no default.
    next.Vote = model({ id: { type: "String", default: "cuid()", isId: true }, weight: { type: "Int" } });
    expect(schemaProblems(BASE, next)).toEqual([]);
  });

  it("refuses a removed model or field", () => {
    const { Comment: _removed, ...withoutComments } = BASE;
    expect(schemaProblems(BASE, withoutComments)).toEqual([
      "Comment: model removed. Existing databases hold this table.",
    ]);
    expect(schemaProblems(BASE, withFeedbackFields({ note: undefined }))).toEqual([
      "Feedback.note: field removed. Existing databases hold this column.",
    ]);
  });

  it("refuses a type change, a relation change and a nullable column made required", () => {
    expect(schemaProblems(BASE, withFeedbackFields({ status: { type: "Int", default: "0" } }))).toEqual([
      "Feedback.status: type changed from String to Int.",
    ]);
    const restricted = structuredClone(BASE);
    (restricted.Comment as SnapshotModel).fields.feedback = {
      type: "Feedback",
      relation: {
        kind: "many-to-1",
        model: "Feedback",
        fields: ["feedbackId"],
        references: ["id"],
        onDelete: "Restrict",
      },
    };
    expect(schemaProblems(BASE, restricted)).toHaveLength(1);
    expect(schemaProblems(BASE, withFeedbackFields({ note: { type: "String" } }))).toEqual([
      "Feedback.note: made required. Existing rows may hold NULL.",
    ]);
  });

  it("refuses a new required column without a literal default", () => {
    expect(schemaProblems(BASE, withFeedbackFields({ rank: { type: "Int" } }))).toEqual([
      "Feedback.rank: new required column without a literal default: ADD COLUMN … NOT NULL fails on a table that has rows. Make it nullable or give it a literal default.",
    ]);
    // `cuid()` and `now()` are computed: Prisma adds the column without a database default.
    expect(schemaProblems(BASE, withFeedbackFields({ ref: { type: "String", default: "cuid()" } }))).toHaveLength(1);
    expect(schemaProblems(BASE, withFeedbackFields({ seenAt: { type: "DateTime", default: "now()" } }))).toHaveLength(
      1,
    );
  });

  it("refuses a new required @updatedAt column without @default(now())", () => {
    expect(schemaProblems(BASE, withFeedbackFields({ editedAt: { type: "DateTime", isUpdatedAt: true } }))).toEqual([
      'Feedback.editedAt: new required @updatedAt column without @default(now()): ADD COLUMN … NOT NULL fails on a table that has rows. Make it nullable or add default "now()".',
    ]);
  });

  it("refuses a default on a column MySQL stores as TEXT, BLOB or JSON, new or not", () => {
    const cases: Record<string, SnapshotField> = {
      text: { type: "String", default: '""', nativeType: "Text" },
      long: { type: "String", default: '""', maxLength: 192 },
      json: { type: "Json", default: '"{}"' },
      bytes: { type: "Bytes", default: '""' },
    };
    for (const [name, field] of Object.entries(cases)) {
      expect(schemaProblems(BASE, withFeedbackFields({ [name]: field })), name).toEqual([
        `Feedback.${name}: a default on a column MySQL stores as TEXT, BLOB or JSON, which MySQL refuses (ERROR 1101). Make the column nullable instead.`,
      ]);
    }
    // An existing column gaining one is refused just the same, baseline or not.
    const defaulted = withFeedbackFields({
      message: { type: "String", default: '""', nativeType: "Text", maxLength: 5000 },
    });
    expect(schemaProblems(BASE, defaulted)).toHaveLength(1);
    expect(schemaProblems(null, defaulted)).toHaveLength(1);
  });
});
