import { WorkspaceRpcs } from "@openfactory/contracts";
import { Effect, Exit, Layer, ManagedRuntime, Scope } from "effect";
import * as RpcClient from "effect/rpc/RpcClient";
import * as RpcSerialization from "effect/rpc/RpcSerialization";
import * as NodeSocket from "@effect/platform-node/NodeSocket";
import * as Socket from "effect/socket/Socket";
import { request } from "node:http";

/** An RPC client for `WorkspaceRpcs` over a WebSocket to `url` (http(s)://…/rpc). */
export async function connectRpc(url: string, cookie?: string) {
  const wsUrl = url.replace(/^http/, "ws");
  const protocol = RpcClient.layerProtocolSocket().pipe(
    Layer.provide(Socket.layerWebSocket(wsUrl, cookie ? { headers: { cookie } } : undefined)),
    // The global (browser-compatible) constructor rejects handshake headers; Node's accepts them.
    Layer.provide(NodeSocket.layerWebSocketConstructor),
    Layer.provide(RpcSerialization.layerJson),
  );
  const runtime = ManagedRuntime.make(protocol);
  const scope = await Effect.runPromise(Scope.make());
  const client = await runtime.runPromise(RpcClient.make(WorkspaceRpcs).pipe(Scope.provide(scope)));
  return {
    client,
    run: <A, E>(effect: Effect.Effect<A, E>) => runtime.runPromise(effect),
    close: async () => {
      await Effect.runPromise(Scope.close(scope, Exit.void));
      await runtime.dispose();
    },
  };
}

/** The HTTP status the server answers a WebSocket upgrade with (101 on success). */
export function wsUpgradeStatus(url: string, cookie?: string): Promise<number> {
  return new Promise((resolve, reject) => {
    const req = request(url, {
      headers: {
        connection: "Upgrade",
        upgrade: "websocket",
        "sec-websocket-version": "13",
        "sec-websocket-key": Buffer.from("0123456789abcdef").toString("base64"),
        ...(cookie ? { cookie } : {}),
      },
    });
    req.on("upgrade", (res, socket) => {
      socket.destroy();
      resolve(res.statusCode ?? 0);
    });
    req.on("response", (res) => {
      res.resume();
      resolve(res.statusCode ?? 0);
    });
    req.on("error", reject);
    req.end();
  });
}
