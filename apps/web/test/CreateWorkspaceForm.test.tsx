import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import { CreateWorkspaceForm } from "../src/components/CreateWorkspaceForm.tsx";

describe("CreateWorkspaceForm", () => {
  it("shows slug error and does not submit", async () => {
    const user = userEvent.setup();
    const onCreate = vi.fn();
    render(<CreateWorkspaceForm onCreate={onCreate} />);
    await user.type(screen.getByLabelText("Workspace name"), "Acme");
    await user.type(screen.getByLabelText("Slug"), "Acme!");
    await user.click(screen.getByRole("button", { name: "Create workspace" }));
    expect(screen.getByText(/lowercase letters, numbers and hyphens/i)).toBeVisible();
    expect(onCreate).not.toHaveBeenCalled();
  });

  it("shows a name error for an empty name", async () => {
    const user = userEvent.setup();
    const onCreate = vi.fn();
    render(<CreateWorkspaceForm onCreate={onCreate} />);
    await user.type(screen.getByLabelText("Slug"), "acme");
    await user.click(screen.getByRole("button", { name: "Create workspace" }));
    expect(screen.getByText(/name must be 1.64 characters/i)).toBeVisible();
    expect(onCreate).not.toHaveBeenCalled();
  });

  it("submits the decoded input", async () => {
    const user = userEvent.setup();
    const onCreate = vi.fn().mockResolvedValue(undefined);
    render(<CreateWorkspaceForm onCreate={onCreate} />);
    await user.type(screen.getByLabelText("Workspace name"), "  Acme  ");
    await user.type(screen.getByLabelText("Slug"), "acme");
    await user.click(screen.getByRole("button", { name: "Create workspace" }));
    expect(onCreate).toHaveBeenCalledWith({ name: "Acme", slug: "acme" });
  });

  it("shows 'slug already taken' when onCreate fails with SlugTaken", async () => {
    const user = userEvent.setup();
    const onCreate = vi.fn().mockRejectedValue({ _tag: "SlugTaken", slug: "acme" });
    render(<CreateWorkspaceForm onCreate={onCreate} />);
    await user.type(screen.getByLabelText("Workspace name"), "Acme");
    await user.type(screen.getByLabelText("Slug"), "acme");
    await user.click(screen.getByRole("button", { name: "Create workspace" }));
    expect(await screen.findByText(/slug already taken/i)).toBeVisible();
  });
});
