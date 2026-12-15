import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { RouterProvider, createMemoryHistory } from "@tanstack/react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  getSession: vi.fn(),
  signInEmail: vi.fn(),
  signUpEmail: vi.fn(),
  signOut: vi.fn(),
  create: vi.fn(),
}));

vi.mock("../src/lib/auth.ts", () => ({
  authClient: {
    getSession: mocks.getSession,
    signIn: { email: mocks.signInEmail },
    signUp: { email: mocks.signUpEmail },
    signOut: mocks.signOut,
  },
}));

vi.mock("../src/lib/rpc.ts", () => ({
  useWorkspaces: () => ({
    data: [
      { id: "1", name: "Acme", slug: "acme", role: "owner", createdAt: "2026-01-01T00:00:00Z" },
    ],
    create: mocks.create,
  }),
}));

import { createAppRouter } from "../src/router.tsx";

function renderAt(path: string) {
  const router = createAppRouter(createMemoryHistory({ initialEntries: [path] }));
  render(<RouterProvider router={router} />);
  return router;
}

beforeEach(() => {
  vi.resetAllMocks();
});

describe("route guard", () => {
  it("redirects to /login when there is no session", async () => {
    mocks.getSession.mockResolvedValue({ data: null, error: null });
    const router = renderAt("/workspaces");
    expect(await screen.findByRole("button", { name: "Sign in" })).toBeVisible();
    expect(router.state.location.pathname).toBe("/login");
    expect(router.state.location.search).toEqual({ next: "/workspaces" });
  });

  it("shows the workspaces list with a session", async () => {
    mocks.getSession.mockResolvedValue({ data: { user: { id: "u" }, session: {} }, error: null });
    renderAt("/workspaces");
    const list = await screen.findByRole("list", { name: "Workspaces" });
    expect(list).toHaveTextContent("Acme");
  });

  it("redirects / to /workspaces", async () => {
    mocks.getSession.mockResolvedValue({ data: { user: { id: "u" }, session: {} }, error: null });
    const router = renderAt("/");
    await screen.findByRole("list", { name: "Workspaces" });
    expect(router.state.location.pathname).toBe("/workspaces");
  });
});

describe("login", () => {
  it("links to sign-up", async () => {
    renderAt("/login");
    expect(await screen.findByRole("link", { name: "Create account" })).toHaveAttribute(
      "href",
      "/signup",
    );
  });

  it("navigates to a same-origin next path after sign-in", async () => {
    const user = userEvent.setup();
    mocks.signInEmail.mockResolvedValue({ data: {}, error: null });
    mocks.getSession.mockResolvedValue({ data: { user: { id: "u" }, session: {} }, error: null });
    const router = renderAt("/login?next=/workspaces");
    await user.type(await screen.findByLabelText("Email"), "a@b.co");
    await user.type(screen.getByLabelText("Password"), "correct horse battery");
    await user.click(screen.getByRole("button", { name: "Sign in" }));
    await screen.findByRole("list", { name: "Workspaces" });
    expect(mocks.signInEmail).toHaveBeenCalledWith({
      email: "a@b.co",
      password: "correct horse battery",
    });
    expect(router.state.location.pathname).toBe("/workspaces");
  });

  it("ignores an external next URL", async () => {
    const user = userEvent.setup();
    mocks.signInEmail.mockResolvedValue({ data: {}, error: null });
    mocks.getSession.mockResolvedValue({ data: { user: { id: "u" }, session: {} }, error: null });
    const router = renderAt("/login?next=//evil.example");
    await user.type(await screen.findByLabelText("Email"), "a@b.co");
    await user.type(screen.getByLabelText("Password"), "pw");
    await user.click(screen.getByRole("button", { name: "Sign in" }));
    await screen.findByRole("list", { name: "Workspaces" });
    expect(router.state.location.pathname).toBe("/workspaces");
  });

  it("shows the server error on failed sign-in", async () => {
    const user = userEvent.setup();
    mocks.signInEmail.mockResolvedValue({
      data: null,
      error: { message: "Invalid email or password" },
    });
    renderAt("/login");
    await user.type(await screen.findByLabelText("Email"), "a@b.co");
    await user.type(screen.getByLabelText("Password"), "pw");
    await user.click(screen.getByRole("button", { name: "Sign in" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Invalid email or password");
  });
});

describe("signup", () => {
  it("creates the account then lands on /workspaces", async () => {
    const user = userEvent.setup();
    mocks.signUpEmail.mockResolvedValue({ data: {}, error: null });
    mocks.getSession.mockResolvedValue({ data: { user: { id: "u" }, session: {} }, error: null });
    const router = renderAt("/signup");
    await user.type(await screen.findByLabelText("Name"), "Ada");
    await user.type(screen.getByLabelText("Email"), "a@b.co");
    await user.type(screen.getByLabelText("Password"), "correct horse battery");
    await user.click(screen.getByRole("button", { name: "Create account" }));
    await screen.findByRole("list", { name: "Workspaces" });
    expect(mocks.signUpEmail).toHaveBeenCalledWith({
      name: "Ada",
      email: "a@b.co",
      password: "correct horse battery",
    });
    expect(router.state.location.pathname).toBe("/workspaces");
  });

  it("links back to /login", async () => {
    renderAt("/signup");
    expect(await screen.findByRole("link", { name: "Log in" })).toHaveAttribute("href", "/login");
  });
});
