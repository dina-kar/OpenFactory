import { Context, Data, Effect, Layer, Option } from "effect";

export interface ConfigShape {
  readonly port: number;
  readonly databaseUrl: string;
  readonly authSecret: string;
  /** Public origin, e.g. http://localhost:8080. */
  readonly authUrl: string;
  readonly webDistDir: Option.Option<string>;
}

export class ConfigInvalid extends Data.TaggedError("ConfigInvalid")<{
  readonly variable: string;
  readonly message: string;
}> {}

export class Config extends Context.Service<Config, ConfigShape>()("@openfactory/core/Config") {
  /** Reads `process.env`; fails at startup naming the missing or invalid variable. */
  static readonly layer = Layer.effect(
    Config,
    Effect.suspend(() => loadConfig(process.env)),
  );
}

type Env = Readonly<Record<string, string | undefined>>;

const required = (env: Env, variable: string) => {
  const value = env[variable];
  return value
    ? Effect.succeed(value)
    : Effect.fail(new ConfigInvalid({ variable, message: `${variable} is required` }));
};

const port = (env: Env) => {
  const raw = env.PORT;
  if (!raw) return Effect.succeed(8080);
  const n = Number(raw);
  return Number.isInteger(n) && n >= 0 && n <= 65535
    ? Effect.succeed(n)
    : Effect.fail(
        new ConfigInvalid({ variable: "PORT", message: `PORT must be a port number, got ${raw}` }),
      );
};

export const loadConfig = (env: Env): Effect.Effect<ConfigShape, ConfigInvalid> =>
  Effect.gen(function* () {
    return {
      port: yield* port(env),
      databaseUrl: yield* required(env, "DATABASE_URL"),
      authSecret: yield* required(env, "BETTER_AUTH_SECRET"),
      authUrl: yield* required(env, "BETTER_AUTH_URL"),
      webDistDir: Option.fromNullishOr(env.WEB_DIST_DIR || undefined),
    };
  });
