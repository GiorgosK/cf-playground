// Shared test helpers.
import { expect } from "@playwright/test";

export const USER = "e2e";
export const PASSWORD = process.env.E2E_PASSWORD || "e2e-password-123";
export const ADMIN_KEY = process.env.E2E_ADMIN_KEY || "e2e-admin-key";

export async function signIn(page) {
  await page.goto("/login");
  await page.getByLabel("Username").fill(USER);
  await page.getByLabel("Password").fill(PASSWORD);
  await page.getByRole("button", { name: "Log in" }).click();
  await expect(page).toHaveURL(/\/app$/);
}
