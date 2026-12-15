import { Effect, Exit, Option } from "effect";
import { describe, expect, it } from "vitest";
import { loadConfig } from "../src/config.js";

const env = {
  DATABASE_URL: "postgres://u:p@localhost/db",
  BETTER_AUTH_SECRET: "s".repeat(32),
  BETTER_AUTH_URL: "http://localhost:8080",
};

describe("loadConfig", () => {
  it("reads the environment with defaults", () => {
    expect(Effect.runSync(loadConfig(env))).toEqual({
      port: 8080,
      databaseUrl: env.DATABASE_URL,
      authSecret: env.BETTER_AUTH_SECRET,
      authUrl: env.BETTER_AUTH_URL,
      webDistDir: Option.none(),
    });
    const c = Effect.runSync(loadConfig({ ...env, PORT: "9000", WEB_DIST_DIR: "/srv/web" }));
    expect(c.port).toBe(9000);
    expect(c.webDistDir).toEqual(Option.some("/srv/web"));
  });

  it.each(["DATABASE_URL", "BETTER_AUTH_SECRET", "BETTER_AUTH_URL"])(
    "fails naming %s when it is missing",
    (name) => {
      const exit = Effect.runSyncExit(loadConfig({ ...env, [name]: undefined }));
      expect(Exit.isFailure(exit)).toBe(true);
      expect(String(Exit.isFailure(exit) && exit.cause)).toContain(name);
    },
  );

  it("rejects a bad PORT", () => {
    expect(Exit.isFailure(Effect.runSyncExit(loadConfig({ ...env, PORT: "http" })))).toBe(true);
  });
});
