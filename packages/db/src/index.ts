import * as schema from "./schema/index.js";

export { schema };
export * from "./schema/index.js";
export { createDb } from "./client.js";
export { runMigrations } from "./migrate.js";
