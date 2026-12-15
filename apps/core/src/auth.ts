import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { Context, Effect, Layer, Option } from "effect";
import { Config, type ConfigShape } from "./config.js";
import { Db, type Database } from "./db.js";

// Keep this in step with packages/db/scripts/auth-config.ts, which generates the auth tables.
export const makeAuth = (db: Database, config: Pick<ConfigShape, "authUrl" | "authSecret">) =>
  betterAuth({
    database: drizzleAdapter(db, { provider: "pg" }),
    emailAndPassword: { enabled: true },
    baseURL: config.authUrl,
    secret: config.authSecret,
  });

export type AuthInstance = ReturnType<typeof makeAuth>;

export class Auth extends Context.Service<Auth, AuthInstance>()("@openfactory/core/Auth") {
  static readonly layer: Layer.Layer<Auth, never, Db | Config> = Layer.effect(
    Auth,
    Effect.gen(function* () {
      const { db } = yield* Db;
      const config = yield* Config;
      return makeAuth(db, config);
    }),
  );
}

export interface CurrentSession {
  readonly userId: string;
  readonly email: string;
  readonly name: string;
}

/** The signed-in user for these request headers, if any. A database failure is a defect. */
export const getSession = (
  headers: Headers,
): Effect.Effect<Option.Option<CurrentSession>, never, Auth> =>
  Effect.gen(function* () {
    const auth = yield* Auth;
    const result = yield* Effect.promise(() => auth.api.getSession({ headers }));
    return Option.map(Option.fromNullishOr(result), ({ user }) => ({
      userId: user.id,
      email: user.email,
      name: user.name,
    }));
  });
