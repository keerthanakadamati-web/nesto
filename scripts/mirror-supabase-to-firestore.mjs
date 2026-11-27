import { createHash } from "node:crypto";
import { applicationDefault, deleteApp, initializeApp } from "firebase-admin/app";
import { FieldPath, getFirestore, Timestamp } from "firebase-admin/firestore";
import postgres from "postgres";

const PROJECT_ID = "nestin-dc3c1";
const DATABASE_URL =
  process.env.MIGRATION_DATABASE_URL ?? "postgres://postgres@127.0.0.1:55439/nesto_migration";
const MIRROR_COLLECTION = "supabase_mirror_v1";
const EXCLUDED_TABLES = new Set(["internal_tokens", "push_subscriptions"]);
const EXPECTED_TABLE_COUNT = 49;
const EXPECTED_ROW_COUNT = 321;
const MAX_ROW_BYTES = 900_000;
const MAX_BATCH_WRITES = 500;

const args = process.argv.slice(2);
if (args.some((arg) => arg !== "--apply") || args.length > 1) {
  throw new Error("Usage: npm run firestore:mirror [-- --apply]");
}
const apply = args.includes("--apply");

const databaseUrl = new URL(DATABASE_URL);
if (databaseUrl.protocol !== "postgres:" && databaseUrl.protocol !== "postgresql:") {
  throw new Error("MIGRATION_DATABASE_URL must use PostgreSQL.");
}
if (
  !["127.0.0.1", "localhost", "::1"].includes(databaseUrl.hostname) ||
  databaseUrl.port !== "55439" ||
  databaseUrl.pathname !== "/nesto_migration"
) {
  throw new Error("Refusing a non-local source: expected 127.0.0.1:55439/nesto_migration.");
}

const sql = postgres(DATABASE_URL, {
  connect_timeout: 5,
  idle_timeout: 10,
  max: 1,
  prepare: false,
});
let app;

function quoteIdentifier(identifier) {
  return `"${identifier.replaceAll('"', '""')}"`;
}

function quoteSqlString(value) {
  return `'${value.replaceAll("'", "''")}'`;
}

function rowDocumentId(primaryKey) {
  const entries = Object.entries(primaryKey);
  const id = Buffer.from(JSON.stringify(entries)).toString("base64url");
  if (Buffer.byteLength(id, "utf8") > 1500) {
    throw new Error("A primary key is too long for a Firestore document ID.");
  }
  return id;
}

try {
  const catalog = await sql`
    SELECT
      tables.table_name,
      array_agg(key_columns.column_name ORDER BY key_columns.ordinal_position)
        FILTER (WHERE key_columns.column_name IS NOT NULL) AS primary_key_columns
    FROM information_schema.tables AS tables
    LEFT JOIN information_schema.table_constraints AS constraints
      ON constraints.table_schema = tables.table_schema
      AND constraints.table_name = tables.table_name
      AND constraints.constraint_type = 'PRIMARY KEY'
    LEFT JOIN information_schema.key_column_usage AS key_columns
      ON key_columns.constraint_schema = constraints.constraint_schema
      AND key_columns.constraint_name = constraints.constraint_name
      AND key_columns.table_schema = constraints.table_schema
      AND key_columns.table_name = constraints.table_name
    WHERE tables.table_schema = 'public'
      AND tables.table_type = 'BASE TABLE'
    GROUP BY tables.table_name
    ORDER BY tables.table_name
  `;

  const tables = catalog.filter((table) => !EXCLUDED_TABLES.has(table.table_name));
  if (tables.length !== EXPECTED_TABLE_COUNT) {
    throw new Error(
      `Expected ${EXPECTED_TABLE_COUNT} approved public tables; found ${tables.length}.`,
    );
  }
  for (const table of tables) {
    if (!Array.isArray(table.primary_key_columns) || !table.primary_key_columns.length) {
      throw new Error(`Table "${table.table_name}" has no primary key.`);
    }
  }

  const snapshot = [];
  const snapshotHash = createHash("sha256");
  let totalRows = 0;
  let totalRowBytes = 0;

  for (const table of tables) {
    const keyColumns = table.primary_key_columns;
    snapshotHash
      .update(table.table_name)
      .update("\0")
      .update(JSON.stringify(keyColumns))
      .update("\0");
    const keyJson = keyColumns
      .map((column) => `${quoteSqlString(column)}, t.${quoteIdentifier(column)}::text`)
      .join(", ");
    const orderBy = keyColumns.map((column) => `t.${quoteIdentifier(column)}`).join(", ");
    const rows = await sql.unsafe(`
      SELECT
        row_to_json(t)::text AS row_json,
        jsonb_build_object(${keyJson}) AS source_primary_key
      FROM public.${quoteIdentifier(table.table_name)} AS t
      ORDER BY ${orderBy}
    `);

    const preparedRows = rows.map((row) => {
      if (typeof row.row_json !== "string") {
        throw new Error(`Could not serialize rows from "${table.table_name}".`);
      }
      const rowBytes = Buffer.byteLength(row.row_json, "utf8");
      if (rowBytes > MAX_ROW_BYTES) {
        throw new Error(`A row in "${table.table_name}" exceeds the safe Firestore document size.`);
      }
      const expectedKeyCount = keyColumns.length;
      if (
        row.source_primary_key === null ||
        typeof row.source_primary_key !== "object" ||
        Object.keys(row.source_primary_key).length !== expectedKeyCount ||
        keyColumns.some((column) => typeof row.source_primary_key[column] !== "string")
      ) {
        throw new Error(`Invalid primary key returned for "${table.table_name}".`);
      }

      const orderedPrimaryKey = Object.fromEntries(
        keyColumns.map((column) => [column, row.source_primary_key[column]]),
      );
      const id = rowDocumentId(orderedPrimaryKey);
      snapshotHash
        .update(table.table_name)
        .update("\0")
        .update(id)
        .update("\0")
        .update(row.row_json)
        .update("\0");
      totalRowBytes += rowBytes;
      return { id, primaryKey: orderedPrimaryKey, rowJson: row.row_json };
    });

    totalRows += preparedRows.length;
    snapshot.push({
      name: table.table_name,
      primaryKeyColumns: keyColumns,
      rows: preparedRows,
    });
  }

  if (totalRows !== EXPECTED_ROW_COUNT) {
    throw new Error(`Expected ${EXPECTED_ROW_COUNT} approved rows; found ${totalRows}.`);
  }

  const writeCount = 1 + snapshot.length + totalRows;
  if (writeCount > MAX_BATCH_WRITES) {
    throw new Error(`The snapshot needs ${writeCount} writes, exceeding the atomic batch limit.`);
  }
  if (totalRowBytes > 8_000_000) {
    throw new Error("The snapshot exceeds the safe Firestore batch payload size.");
  }

  const hash = snapshotHash.digest("hex");
  app = initializeApp(
    { credential: applicationDefault(), projectId: PROJECT_ID },
    "supabase-mirror-import",
  );
  const db = getFirestore(app);
  const root = db.collection(MIRROR_COLLECTION);
  const existingRoot = await root.get();
  const expectedRootIds = new Set(["_manifest", ...snapshot.map((table) => table.name)]);
  const manifest = existingRoot.docs.find((document) => document.id === "_manifest");

  if (existingRoot.size > 0) {
    if (!manifest || manifest.data().snapshotHash !== hash) {
      throw new Error(
        "The Firestore mirror namespace is not empty or does not match this snapshot; refusing to overwrite it.",
      );
    }
    const existingRootIds = new Set(existingRoot.docs.map((document) => document.id));
    if (
      existingRootIds.size !== expectedRootIds.size ||
      [...existingRootIds].some((id) => !expectedRootIds.has(id))
    ) {
      throw new Error("The Firestore mirror namespace has missing or unexpected documents.");
    }
    for (const table of snapshot) {
      const existingRows = await root
        .doc(table.name)
        .collection("rows")
        .select(FieldPath.documentId())
        .get();
      const expectedIds = new Set(table.rows.map((row) => row.id));
      const existingIds = new Set(existingRows.docs.map((document) => document.id));
      if (
        existingIds.size !== expectedIds.size ||
        [...existingIds].some((id) => !expectedIds.has(id))
      ) {
        throw new Error(`The Firestore mirror for "${table.name}" has missing or unexpected rows.`);
      }
    }
  }

  console.log(`Project: ${PROJECT_ID}`);
  console.log(`Mode: ${apply ? "WRITE" : "DRY RUN (no writes)"}`);
  console.log(`Tables: ${snapshot.length}; rows: ${totalRows}; writes: ${writeCount}`);
  console.log(`Snapshot size: ${totalRowBytes} row-data bytes`);
  console.log(`Existing mirror documents: ${existingRoot.size}`);
  for (const table of snapshot) {
    console.log(`  ${table.name}: ${table.rows.length}`);
  }

  if (apply) {
    const copiedAt = Timestamp.now();
    const batch = db.batch();

    for (const table of snapshot) {
      batch.set(root.doc(table.name), {
        sourceTable: table.name,
        primaryKeyColumns: table.primaryKeyColumns,
        rowCount: table.rows.length,
        snapshotHash: hash,
        copiedAt,
      });
      for (const row of table.rows) {
        batch.set(root.doc(table.name).collection("rows").doc(row.id), {
          sourceTable: table.name,
          sourcePrimaryKey: row.primaryKey,
          rowJson: row.rowJson,
          copiedAt,
        });
      }
    }
    batch.set(root.doc("_manifest"), {
      schemaVersion: 1,
      source: "supabase-public-backup",
      snapshotHash: hash,
      tableCount: snapshot.length,
      rowCount: totalRows,
      excludedTables: [...EXCLUDED_TABLES],
      copiedAt,
    });

    await batch.commit();
    console.log("Firestore staging mirror written successfully.");
  } else {
    console.log("Review the counts above, then rerun with -- --apply to write.");
  }
} finally {
  await sql.end({ timeout: 5 });
  if (app) {
    await deleteApp(app);
  }
}
