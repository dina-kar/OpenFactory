import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { signUp, startCore } from "./harness.js";
import { connectRpc, wsUpgradeStatus } from "./rpcClient.js";

describe("/rpc", () => {
  let core: Awaited<ReturnType<typeof startCore>>;
  beforeAll(async () => {
    core = await startCore();
  });
  afterAll(() => core?.stop());

  it("rejects upgrade without session", async () => {
    expect(await wsUpgradeStatus(`${core.url}/rpc`)).toBe(401);
  });

  it("rejects upgrade with a forged session cookie", async () => {
    expect(await wsUpgradeStatus(`${core.url}/rpc`, "better-auth.session_token=forged.value")).toBe(
      401,
    );
  });

  it("lists and creates over rpc", async () => {
    const cookie = await signUp(core.url, "rpc@example.com");
    const { client, run, close } = await connectRpc(`${core.url}/rpc`, cookie);
    try {
      expect(await run(client["workspace.list"]())).toEqual([]);
      const created = await run(client["workspace.create"]({ name: "Acme", slug: "rpc-acme" }));
      expect(created).toMatchObject({ slug: "rpc-acme", role: "owner" });
      const listed = await run(client["workspace.list"]());
      expect(listed.map((w) => w.slug)).toEqual(["rpc-acme"]);
      await expect(
        run(client["workspace.create"]({ name: "Again", slug: "rpc-acme" })),
      ).rejects.toMatchObject({ _tag: "SlugTaken", slug: "rpc-acme" });
    } finally {
      await close();
    }
  });
});
