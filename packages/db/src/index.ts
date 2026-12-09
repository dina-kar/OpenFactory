import * as schema from "./schema/index.js";

export { schema };
export * from "./schema/index.js";
export { createDb } from "./client.js";
export { runMigrations } from "./migrate.js";
// Re-exported so consumers use the same drizzle-orm copy as the schema (two are installed).
export { and, asc, eq, sql } from "drizzle-orm";
