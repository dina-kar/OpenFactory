// Compares runtime better-auth's table definitions (same config as apps/core)
// with the drizzle tables in src/schema/auth.ts. Exits non-zero on any difference.
import { getAuthTables } from "better-auth/db";
import { getTableColumns, getTableName } from "drizzle-orm";
import type { PgTable } from "drizzle-orm/pg-core";
import * as authSchema from "../src/schema/auth.ts";
import { auth } from "./auth-config.ts";

const dataTypes: Record<string, string> = { string: "string", boolean: "boolean", date: "date" };

const ctx = await auth.$context;
const expected = getAuthTables(ctx.options);
const problems: string[] = [];

for (const [key, def] of Object.entries(expected)) {
  const table = (authSchema as Record<string, unknown>)[key] as PgTable | undefined;
  if (!table) {
    problems.push(`missing drizzle table export "${key}"`);
    continue;
  }
  if (getTableName(table) !== def.modelName) {
    problems.push(`${key}: table name ${getTableName(table)} != ${def.modelName}`);
  }
  const cols = getTableColumns(table);
  const expectedFields = { id: { type: "string", required: true, unique: false }, ...def.fields };
  for (const [field, f] of Object.entries(expectedFields)) {
    const col = cols[field];
    if (!col) {
      problems.push(`${key}.${field}: missing column`);
      continue;
    }
    const type = Array.isArray(f.type) ? "string" : String(f.type);
    if (col.dataType !== dataTypes[type]) {
      problems.push(`${key}.${field}: type ${col.dataType} != ${type}`);
    }
    const required = f.required !== false;
    if (col.notNull !== required) {
      problems.push(`${key}.${field}: notNull ${col.notNull} != required ${required}`);
    }
    if (field !== "id" && col.isUnique !== Boolean(f.unique)) {
      problems.push(`${key}.${field}: unique ${col.isUnique} != ${Boolean(f.unique)}`);
    }
  }
  for (const name of Object.keys(cols)) {
    if (!(name in expectedFields)) problems.push(`${key}.${name}: extra column`);
  }
  console.log(`ok ${key} (${Object.keys(cols).length} columns)`);
}

if (problems.length > 0) {
  console.error(problems.join("\n"));
  process.exit(1);
}
console.log("auth schema matches better-auth runtime");
