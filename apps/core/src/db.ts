import { createDb } from "@openfactory/db";
import { Context, Data, Effect, Layer } from "effect";
import { Config } from "./config.js";

/** The drizzle handle `@openfactory/db` builds (`NodePgDatabase<typeof schema>`). */
export type Database = ReturnType<typeof createDb>["db"];

export class DbDown extends Data.TaggedError("DbDown")<{ readonly cause?: unknown }> {}

export class Db extends Context.Service<
  Db,
  {
    readonly db: Database;
    readonly ping: Effect.Effect<void, DbDown>;
  }
>()("@openfactory/core/Db") {}

const PING_TIMEOUT = "1500 millis";

/** Wraps a liveness query: any failure, or no answer within 1.5 s, is `DbDown`. */
export const makePing = (query: () => Promise<unknown>): Effect.Effect<void, DbDown> =>
  Effect.tryPromise({ try: query, catch: (cause) => new DbDown({ cause }) }).pipe(
    Effect.timeoutOrElse({
      duration: PING_TIMEOUT,
      orElse: () => Effect.fail(new DbDown({ cause: "timeout" })),
    }),
    Effect.asVoid,
  );

/** Opens a pg pool on `Config.databaseUrl` and closes it when the layer's scope ends. */
export const DbLive: Layer.Layer<Db, never, Config> = Layer.effect(
  Db,
  Effect.gen(function* () {
    const { databaseUrl } = yield* Config;
    const { db, pool } = yield* Effect.acquireRelease(
      Effect.sync(() => createDb(databaseUrl)),
      ({ pool }) => Effect.promise(() => pool.end()),
    );
    // Idle clients that lose their connection emit 'error'; without a listener that crashes Node.
    pool.on("error", () => {});
    return Db.of({ db, ping: makePing(() => pool.query("select 1")) });
  }),
);
