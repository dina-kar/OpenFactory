import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { get, post, startCore } from "./harness.js";

describe("/api/auth", () => {
  let core: Awaited<ReturnType<typeof startCore>>;
  let url: string;
  beforeAll(async () => {
    core = await startCore();
    url = core.url;
  });
  afterAll(() => core?.stop());

  it("signs up and gets a session", async () => {
    const res = await post(`${url}/api/auth/sign-up/email`, {
      email: "a@example.com",
      password: "correct-horse-1",
      name: "A",
    });
    expect(res.status).toBe(200);
    expect(res.headers.get("set-cookie")).toMatch(/session_token/);
    const s = await get(`${url}/api/auth/get-session`, { cookie: res.headers.get("set-cookie")! });
    expect(((await s.json()) as { user: { email: string } }).user.email).toBe("a@example.com");
  });
});
