/**
 * Versioned SQL migrations for one Durable Object type.
 * Migration N (1-based) brings the schema from version N-1 to N; the current version lives in meta('schema_version').
 * Applied inside one synchronous transaction from the DO constructor (blockConcurrencyWhile).
 */
export type Migration = string;

export function migrate(storage: DurableObjectStorage, migrations: readonly Migration[]): number {
  const sql = storage.sql;
  sql.exec("CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL)");
  const row = sql.exec<{ value: string }>("SELECT value FROM meta WHERE key = 'schema_version'").toArray()[0];
  const current = row ? Number(row.value) : 0;
  if (current > migrations.length) {
    throw new Error(`schema_version ${current} is newer than this code (${migrations.length})`);
  }
  if (current === migrations.length) return current;
  storage.transactionSync(() => {
    for (let v = current; v < migrations.length; v++) {
      sql.exec(migrations[v]!);
    }
    sql.exec(
      "INSERT INTO meta (key, value) VALUES ('schema_version', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
      String(migrations.length),
    );
  });
  return migrations.length;
}

/** Small helpers for the key/value `meta` table every DO has. */
export function getMeta(sql: SqlStorage, key: string): string | null {
  return sql.exec<{ value: string }>("SELECT value FROM meta WHERE key = ?", key).toArray()[0]?.value ?? null;
}

export function setMeta(sql: SqlStorage, key: string, value: string): void {
  sql.exec(
    "INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
    key,
    value,
  );
}
