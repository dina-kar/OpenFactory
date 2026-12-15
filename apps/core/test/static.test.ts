import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Option } from "effect";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { getJson, startCore } from "./harness.js";

describe("SPA serving", () => {
  let core: Awaited<ReturnType<typeof startCore>>;
  let url: string;
  let dir: string;
  beforeAll(async () => {
    dir = await mkdtemp(join(tmpdir(), "of-core-web-"));
    await mkdir(join(dir, "assets"));
    await writeFile(join(dir, "index.html"), "<!doctype html><!--spa-->");
    await writeFile(join(dir, "assets", "app.js"), "console.log('app');");
    core = await startCore({ webDistDir: Option.some(dir) });
    url = core.url;
  });
  afterAll(async () => {
    await core?.stop();
    await rm(dir, { recursive: true, force: true });
  });

  it("serves files", async () => {
    const res = await fetch(`${url}/assets/app.js`);
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toMatch(/javascript/);
    expect(await res.text()).toBe("console.log('app');");
  });

  it("falls back to index.html on deep links", async () => {
    const res = await fetch(`${url}/workspaces`);
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toMatch(/text\/html/);
    expect(await res.text()).toContain("<!--spa-->");
  });

  it("serves index.html at the root", async () => {
    const res = await fetch(`${url}/`);
    expect(res.status).toBe(200);
    expect(await res.text()).toContain("<!--spa-->");
  });

  it("does not fall back for /api", async () => {
    expect(await getJson(`${url}/api/nope`)).toEqual({
      status: 404,
      body: { error: "not_found" },
    });
    expect(await getJson(`${url}/api`)).toEqual({ status: 404, body: { error: "not_found" } });
  });

  it("does not escape webDistDir", async () => {
    const res = await fetch(`${url}/..%2f..%2fetc%2fpasswd`);
    expect(await res.text()).not.toContain("root:");
  });

  it("returns 404 when webDistDir is unset", async () => {
    const bare = await startCore();
    try {
      const res = await fetch(`${bare.url}/workspaces`);
      expect(res.status).toBe(404);
    } finally {
      await bare.stop();
    }
  });
});
