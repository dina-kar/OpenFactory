import { randomBytes, randomUUID } from "node:crypto";
import { createServer } from "node:http";
import * as NodeHttpServer from "@effect/platform-node/NodeHttpServer";
import { createDb, runMigrations } from "@openfactory/db";
import { Context, Effect, Exit, Layer, Option, Scope } from "effect";
import { HttpServer } from "effect/http";
import pg from "pg";
import { afterAll } from "vitest";
import { Auth } from "../src/auth.js";
import { Config, type ConfigShape } from "../src/config.js";
import { Db, DbLive, makePing, type Database } from "../src/db.js";
import { appLayer } from "../src/http/router.js";
import { WorkspaceService } from "../src/workspace/WorkspaceService.js";

const baseUrl =
  process.env.DATABASE_URL ?? "postgres://openfactory:openfactory@localhost:55432/openfactory";

// One fresh, migrated database per test file (vitest isolates modules per file).
const dbName = `of_core_test_${randomUUID().replaceAll("-", "").slice(0, 12)}`;
const testDbUrl = (() => {
  const u = new URL(baseUrl);
  u.pathname = `/${dbName}`;
  return u.toString();
})();

let dbReady: Promise<void> | undefined;
const ensureDb = () =>
  (dbReady ??= (async () => {
    const admin = new pg.Client({ connectionString: baseUrl });
    await admin.connect();
    try {
      await admin.query(`CREATE DATABASE ${dbName}`);
    } finally {
      await admin.end();
    }
    await runMigrations(testDbUrl);
  })());

const running = new Set<() => Promise<void>>();

afterAll(async () => {
  await Promise.all([...running].map((stop) => stop()));
  if (dbReady) {
    const admin = new pg.Client({ connectionString: baseUrl });
    await admin.connect();
    try {
      await admin.query(`DROP DATABASE IF EXISTS ${dbName} WITH (FORCE)`);
    } finally {
      await admin.end();
    }
  }
});

/** A Db whose ping never answers, so /healthz must time out. No connection is ever opened. */
export const FailingDbLayer: Layer.Layer<Db> = Layer.effect(
  Db,
  Effect.acquireRelease(
    Effect.sync(() => createDb("postgres://nobody@127.0.0.1:1/none")),
    ({ pool }) => Effect.promise(() => pool.end()),
  ).pipe(Effect.map(({ db }) => Db.of({ db, ping: makePing(() => new Promise<never>(() => {})) }))),
);

export interface StartOptions extends Partial<ConfigShape> {
  readonly db?: Layer.Layer<Db>;
}

export async function startCore(
  overrides: StartOptions = {},
): Promise<{ url: string; stop(): Promise<void> }> {
  const { db: dbLayer, ...configOverrides } = overrides;
  if (!dbLayer) await ensureDb();

  const scope = await Effect.runPromise(Scope.make());
  const stop = async () => {
    running.delete(stop);
    await Effect.runPromise(Scope.close(scope, Exit.void));
  };
  running.add(stop);

  const program = Effect.gen(function* () {
    const serverCtx = yield* Layer.buildWithScope(
      NodeHttpServer.layer(createServer, { port: 0, host: "127.0.0.1" }),
      scope,
    );
    const address = Context.get(serverCtx, HttpServer.HttpServer).address;
    if (address._tag === "UnixPathAddress") return yield* Effect.die("expected a TCP address");
    const url = `http://127.0.0.1:${address.port}`;

    const config: ConfigShape = {
      port: address.port,
      databaseUrl: testDbUrl,
      authSecret: randomBytes(32).toString("hex"),
      authUrl: url,
      webDistDir: Option.none(),
      ...configOverrides,
    };
    const configLayer = Layer.succeed(Config, Config.of(config));
    const dbLive = dbLayer ?? DbLive.pipe(Layer.provide(configLayer));
    const services = Layer.merge(Auth.layer, WorkspaceService.layer).pipe(
      Layer.provideMerge(dbLive),
      Layer.provideMerge(configLayer),
    );

    yield* Layer.buildWithScope(
      appLayer.pipe(Layer.provide(services), Layer.provide(Layer.succeedContext(serverCtx))),
      scope,
    );
    return url;
  });

  try {
    const url = await Effect.runPromise(program);
    return { url, stop };
  } catch (error) {
    await stop();
    throw error;
  }
}

export async function getJson(url: string): Promise<{ status: number; body: unknown }> {
  const res = await fetch(url);
  return { status: res.status, body: await res.json() };
}

export function get(url: string, headers: Record<string, string> = {}): Promise<Response> {
  return fetch(url, { headers });
}

export function post(url: string, body: unknown, headers: Record<string, string> = {}) {
  return fetch(url, {
    method: "POST",
    headers: { "content-type": "application/json", ...headers },
    body: JSON.stringify(body),
  });
}

/** A drizzle handle on this file's migrated test database, for service-level tests. */
export async function testDb(): Promise<{ db: Database; close(): Promise<void> }> {
  await ensureDb();
  const { db, pool } = createDb(testDbUrl);
  return { db, close: () => pool.end() };
}

/** Signs a fresh user up through better-auth and returns their session cookie. */
export async function signUp(url: string, email: string): Promise<string> {
  const res = await post(`${url}/api/auth/sign-up/email`, {
    email,
    password: "correct-horse-1",
    name: email.split("@")[0],
  });
  if (res.status !== 200) throw new Error(`sign-up failed: ${res.status}`);
  return res.headers
    .getSetCookie()
    .map((c) => c.split(";")[0])
    .join("; ");
}
