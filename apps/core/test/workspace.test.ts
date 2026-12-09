import { randomUUID } from "node:crypto";
import { schema } from "@openfactory/db";
import { Effect, Layer } from "effect";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Db, type Database } from "../src/db.js";
import { WorkspaceService } from "../src/workspace/WorkspaceService.js";
import { testDb } from "./harness.js";

describe("WorkspaceService", () => {
  let db: Database;
  let close: () => Promise<void>;
  let layer: Layer.Layer<WorkspaceService>;
  const u1 = randomUUID();
  const u2 = randomUUID();

  beforeAll(async () => {
    ({ db, close } = await testDb());
    await db.insert(schema.user).values([
      { id: u1, name: "U1", email: `${u1}@example.com` },
      { id: u2, name: "U2", email: `${u2}@example.com` },
    ]);
    layer = WorkspaceService.layer.pipe(
      Layer.provide(Layer.succeed(Db, Db.of({ db, ping: Effect.void }))),
    );
  });
  afterAll(() => close?.());

  const run = <A, E>(f: (s: WorkspaceService["Service"]) => Effect.Effect<A, E>) =>
    Effect.runPromise(WorkspaceService.use(f).pipe(Effect.provide(layer)));

  it("creator becomes owner", async () => {
    const ws = await run((s) => s.create(u1, { name: "Acme", slug: "acme" }));
    expect(ws).toMatchObject({ name: "Acme", slug: "acme", role: "owner" });
    expect(new Date(ws.createdAt).toISOString()).toBe(ws.createdAt);
    expect((await run((s) => s.list(u1))).map((w) => w.slug)).toEqual(["acme"]);
  });

  it("other users cannot see it", async () => {
    expect(await run((s) => s.list(u2))).toEqual([]);
  });

  it("concurrent same slug: one wins, one SlugTaken", async () => {
    const results = await Promise.allSettled([
      run((s) => s.create(u1, { name: "A", slug: "race" })),
      run((s) => s.create(u2, { name: "B", slug: "race" })),
    ]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    const rejected = results.find((r) => r.status === "rejected") as PromiseRejectedResult;
    expect(rejected.reason).toMatchObject({ _tag: "SlugTaken", slug: "race" });
  });
});
