import { Effect, Layer } from "effect";
import { HttpRouter, HttpServerRequest, HttpServerResponse } from "effect/http";
import { Auth } from "../auth.js";
import { rpcRoute } from "../rpc/server.js";
import { healthRoute } from "./health.js";
import { staticRoute } from "./static.js";

/** /api/auth/*: hand the web Request to better-auth and send its web Response back. */
const authRoute = HttpRouter.add(
  "*",
  "/api/auth/*",
  Effect.gen(function* () {
    const auth = yield* Auth;
    const request = yield* HttpServerRequest.HttpServerRequest;
    const webRequest = yield* HttpServerRequest.toWeb(request);
    const response = yield* Effect.promise(() => auth.handler(webRequest));
    return HttpServerResponse.fromWeb(response);
  }).pipe(
    // Only the request conversion fails here: a body that cannot be read.
    Effect.orElseSucceed(() =>
      HttpServerResponse.jsonUnsafe({ error: "bad_request" }, { status: 400 }),
    ),
  ),
);

const apiNotFound = HttpServerResponse.jsonUnsafe({ error: "not_found" }, { status: 404 });
const apiNotFoundRoutes = Layer.mergeAll(
  HttpRouter.add("*", "/api", apiNotFound),
  HttpRouter.add("*", "/api/*", apiNotFound),
);

/** Every route `core` serves on its single port. */
export const routes = Layer.mergeAll(
  authRoute,
  healthRoute,
  rpcRoute,
  apiNotFoundRoutes,
  staticRoute,
);

/** Serves `routes` on the provided `HttpServer`. */
export const appLayer = HttpRouter.serve(routes, { disableListenLog: true });
