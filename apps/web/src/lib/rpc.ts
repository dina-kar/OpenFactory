import { WorkspaceRpcs, type CreateWorkspaceInput, type Workspace } from "@openfactory/contracts";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as ManagedRuntime from "effect/ManagedRuntime";
import * as Scope from "effect/Scope";
import * as RpcClient from "effect/rpc/RpcClient";
import * as RpcSerialization from "effect/rpc/RpcSerialization";
import * as Socket from "effect/socket/Socket";
import { useCallback, useEffect, useState } from "react";

function rpcUrl(): string {
  const { protocol, host } = window.location;
  return `${protocol === "https:" ? "wss:" : "ws:"}//${host}/rpc`;
}

const makeProtocol = () =>
  RpcClient.layerProtocolSocket({ retryTransientErrors: true }).pipe(
    Layer.provide(Socket.layerWebSocket(rpcUrl())),
    Layer.provide(Socket.layerWebSocketConstructorGlobal),
    Layer.provide(RpcSerialization.layerJson),
  );

const makeClient = Effect.gen(function* () {
  const scope = yield* Scope.make();
  return yield* RpcClient.make(WorkspaceRpcs).pipe(Scope.provide(scope));
});

type Client = Effect.Success<typeof makeClient>;

let clientPromise: Promise<Client> | undefined;

/** One shared client (and WebSocket) per page; the session cookie rides the same-origin upgrade. */
export function getRpcClient(): Promise<Client> {
  clientPromise ??= ManagedRuntime.make(makeProtocol()).runPromise(makeClient);
  return clientPromise;
}

export function useWorkspaces(): {
  data: ReadonlyArray<Workspace> | undefined;
  create: (input: CreateWorkspaceInput) => Promise<Workspace>;
} {
  const [data, setData] = useState<ReadonlyArray<Workspace> | undefined>(undefined);

  const refresh = useCallback(async () => {
    const client = await getRpcClient();
    setData(await Effect.runPromise(client["workspace.list"]()));
  }, []);

  useEffect(() => {
    void refresh().catch(() => setData([]));
  }, [refresh]);

  const create = useCallback(
    async (input: CreateWorkspaceInput) => {
      const client = await getRpcClient();
      // Fails with the typed `SlugTaken` error, which callers see as the rejection value.
      const workspace = await Effect.runPromise(client["workspace.create"](input));
      await refresh();
      return workspace;
    },
    [refresh],
  );

  return { data, create };
}
