import { randomUUID } from "node:crypto";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createDb, runMigrations } from "../src/index.js";

const baseUrl =
  process.env.DATABASE_URL ?? "postgres://openfactory:openfactory@localhost:55432/openfactory";
const dbName = `of_test_${randomUUID().replaceAll("-", "").slice(0, 12)}`;
const testUrl = (() => {
  const u = new URL(baseUrl);
  u.pathname = `/${dbName}`;
  return u.toString();
})();

describe("postgres migrations", () => {
  const admin = new pg.Pool({ connectionString: baseUrl, max: 1 });
  let handle: ReturnType<typeof createDb>;

  beforeAll(async () => {
    await admin.query(`CREATE DATABASE ${dbName}`);
    await runMigrations(testUrl);
    handle = createDb(testUrl);
  });

  afterAll(async () => {
    await handle?.pool.end();
    await admin.query(`DROP DATABASE IF EXISTS ${dbName} WITH (FORCE)`);
    await admin.end();
  });

  const insertWorkspace = (v: { slug?: string } = {}) => {
    const id = crypto.randomUUID();
    // Raw pool queries so Postgres error text (check/unique) is not wrapped by drizzle.
    return handle.pool
      .query<{ id: string }>(
        "insert into workspace (id, name, slug) values ($1, 'W', $2) returning id",
        [id, v.slug ?? id],
      )
      .then((r) => r.rows[0]!);
  };

  it("creates the expected tables", async () => {
    const { rows } = await handle.pool.query<{ table_name: string }>(
      "select table_name from information_schema.tables where table_schema = 'public'",
    );
    expect(rows.map((r) => r.table_name)).toEqual(
      expect.arrayContaining([
        "user",
        "session",
        "account",
        "verification",
        "workspace",
        "workspace_member",
      ]),
    );
  });

  it("enforces the role check constraint", async () => {
    const w = await insertWorkspace();
    const userId = crypto.randomUUID();
    await handle.pool.query(`insert into "user" (id, name, email) values ($1, 'U', $2)`, [
      userId,
      `${userId}@example.com`,
    ]);
    const insertMember = (v: { role: string }) =>
      handle.pool.query(
        "insert into workspace_member (workspace_id, user_id, role) values ($1, $2, $3)",
        [w.id, userId, v.role],
      );
    await expect(insertMember({ role: "superuser" })).rejects.toThrow(/check/i);
    await expect(insertMember({ role: "owner" })).resolves.toBeDefined();
  });

  it("enforces unique workspace slug", async () => {
    await expect(
      insertWorkspace({ slug: "dup" }).then(() => insertWorkspace({ slug: "dup" })),
    ).rejects.toThrow(/unique/i);
  });

  it("is idempotent", async () => {
    await expect(runMigrations(testUrl)).resolves.toBeUndefined();
  });
});
