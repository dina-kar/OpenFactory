import { createServer } from "node:http";
import * as NodeHttpServer from "@effect/platform-node/NodeHttpServer";
import * as NodeRuntime from "@effect/platform-node/NodeRuntime";
import { Effect, Layer } from "effect";
import { Auth } from "./auth.js";
import { Config } from "./config.js";
import { DbLive } from "./db.js";
import { appLayer } from "./http/router.js";
import { WorkspaceService } from "./workspace/WorkspaceService.js";

const HttpServerLive = Layer.unwrap(
  Effect.gen(function* () {
    const { port } = yield* Config;
    return NodeHttpServer.layer(createServer, { port });
  }),
);

const MainLive = appLayer.pipe(
  Layer.provide(HttpServerLive),
  Layer.provide(WorkspaceService.layer),
  Layer.provide(Auth.layer),
  Layer.provide(DbLive),
  Layer.provide(Config.layer),
);

NodeRuntime.runMain(Layer.launch(MainLive));
