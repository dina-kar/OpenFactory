import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { FailingDbLayer, getJson, startCore } from "./harness.js";

describe("/healthz", () => {
  let core: Awaited<ReturnType<typeof startCore>>;
  let url: string;
  beforeAll(async () => {
    core = await startCore();
    url = core.url;
  });
  afterAll(() => core?.stop());

  it("reports up", async () =>
    expect(await getJson(`${url}/healthz`)).toEqual({ status: 200, body: { postgres: "up" } }));

  it("reports down within 2s", async () => {
    const down = await startCore({ db: FailingDbLayer }); // ping never answers
    try {
      const t0 = Date.now();
      const r = await getJson(`${down.url}/healthz`);
      expect(r).toEqual({ status: 503, body: { postgres: "down" } });
      expect(Date.now() - t0).toBeLessThan(2000);
    } finally {
      await down.stop();
    }
  });
});
