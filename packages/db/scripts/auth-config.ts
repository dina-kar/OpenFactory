// Minimal config used only by `pnpm auth:generate` (@better-auth/cli) to emit
// src/schema/auth.ts. Keep in sync with the better-auth config in apps/core.
import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { drizzle } from "drizzle-orm/node-postgres";

const db = drizzle.mock();

export const auth = betterAuth({
  database: drizzleAdapter(db, { provider: "pg" }),
  emailAndPassword: { enabled: true },
});
