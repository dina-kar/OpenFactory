import { expect, test } from "@playwright/test";

test("sign up, create workspace, see it after reload", async ({ page }) => {
  const email = `e2e-${Date.now()}@example.com`;
  await page.goto("/");
  await expect(page).toHaveURL(/\/login/);
  await page.getByRole("link", { name: /create account/i }).click();
  await page.getByLabel("Name").fill("E2E");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill("correct-horse-1");
  await page.getByRole("button", { name: "Create account" }).click();
  await page.getByLabel("Workspace name").fill("Acme");
  await page.getByLabel("Slug").fill(`acme-${Date.now() % 100000}`);
  await page.getByRole("button", { name: "Create workspace" }).click();
  await page.reload();
  await expect(page.getByRole("list", { name: "Workspaces" })).toContainText("Acme");
});
