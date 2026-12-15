import { WorkspaceRpcs } from "@openfactory/contracts";
import { Effect, Layer, Option } from "effect";
import { HttpRouter, HttpServerRequest, HttpServerResponse } from "effect/http";
import * as RpcSerialization from "effect/rpc/RpcSerialization";
import * as RpcServer from "effect/rpc/RpcServer";
import { getSession } from "../auth.js";
import { WorkspaceService } from "../workspace/WorkspaceService.js";

const unauthorized = HttpServerResponse.jsonUnsafe({ error: "unauthorized" }, { status: 401 });

/** The handlers for one connection, bound to the signed-in user. */
const handlersFor = (userId: string) =>
  WorkspaceRpcs.toLayer(
    Effect.gen(function* () {
      const workspaces = yield* WorkspaceService;
      return {
        "workspace.list": () => workspaces.list(userId),
        "workspace.create": (input) => workspaces.create(userId, input),
      };
    }),
  );

/**
 * GET /rpc: authenticates the upgrade with the session cookie, then serves `WorkspaceRpcs` over
 * the WebSocket with JSON serialization. Without a session it answers 401 and does not upgrade.
 */
export const rpcRoute = HttpRouter.add(
  "GET",
  "/rpc",
  Effect.gen(function* () {
    const request = yield* HttpServerRequest.HttpServerRequest;
    const session = yield* getSession(new Headers(request.headers as Record<string, string>));
    if (Option.isNone(session)) return unauthorized;

    const workspaces = yield* WorkspaceService;
    return yield* Effect.scoped(
      Effect.flatMap(RpcServer.toHttpEffectWebsocket(WorkspaceRpcs), (httpEffect) => httpEffect),
    ).pipe(
      Effect.provide(
        handlersFor(session.value.userId).pipe(
          Layer.provide(Layer.succeed(WorkspaceService, workspaces)),
          Layer.merge(RpcSerialization.layerJson),
        ),
      ),
    );
  }),
);
