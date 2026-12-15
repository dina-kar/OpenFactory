import { describe, expect, it } from "@effect/vitest";
import * as Schema from "effect/Schema";

import { CreateWorkspaceInput } from "../src/index.ts";

const decode = Schema.decodeUnknownSync(CreateWorkspaceInput);

describe("CreateWorkspaceInput", () => {
  it("trims name", () => expect(decode({ name: "  Acme  ", slug: "acme" }).name).toBe("Acme"));
  it.each(["", "   ", "x".repeat(65)])("rejects name %j", (name) =>
    expect(() => decode({ name, slug: "ok" })).toThrow(),
  );
  it.each(["Acme", "-acme", "acme-", "ac me", "açme", "a".repeat(33)])("rejects slug %j", (slug) =>
    expect(() => decode({ name: "A", slug })).toThrow(),
  );
  it.each(["a", "acme", "acme-2", "a".repeat(32)])("accepts slug %j", (slug) =>
    expect(decode({ name: "A", slug }).slug).toBe(slug),
  );
});
