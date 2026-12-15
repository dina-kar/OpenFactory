import { Effect } from "effect";
import { HttpRouter, HttpServerResponse } from "effect/http";
import { Db } from "../db.js";

/** GET /healthz: 200 {"postgres":"up"} or 503 {"postgres":"down"} (ping times out at 1.5 s). */
export const healthRoute = HttpRouter.add(
  "GET",
  "/healthz",
  Effect.gen(function* () {
    const { ping } = yield* Db;
    return yield* ping.pipe(
      Effect.as(HttpServerResponse.jsonUnsafe({ postgres: "up" })),
      Effect.catchTag("DbDown", () =>
        Effect.succeed(HttpServerResponse.jsonUnsafe({ postgres: "down" }, { status: 503 })),
      ),
    );
  }),
);
