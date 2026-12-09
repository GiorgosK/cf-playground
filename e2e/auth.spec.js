// Public page and sign-in.
import { test, expect } from "@playwright/test";
import { USER, signIn } from "./helpers.js";

test("home page is public, shows the banner and a login link, but no guest form", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Welcome" })).toBeVisible();
  await expect(page.getByText("E2E banner")).toBeVisible();
  await expect(page.getByRole("link", { name: "Log in" })).toBeVisible();
  await expect(page.getByPlaceholder("Guest name")).toHaveCount(0);
});

test("public pages show no unfilled template placeholders", async ({ page }) => {
  // A {{name}} left in the page means a value was never filled in (2026-12-09: "Welcome to {{hotel_name}}").
  for (const path of ["/", "/login"]) {
    await page.goto(path);
    await expect(page.locator("body"), path).not.toContainText(/\{\{|\}\}/);
  }
});

test("the guest list sends visitors who are not signed in to the login page", async ({ page }) => {
  await page.goto("/app");
  await expect(page).toHaveURL(/\/login$/);
  await expect(page.getByRole("heading", { name: "Log in" })).toBeVisible();
});

test("a wrong password is refused with a message", async ({ page }) => {
  await page.goto("/login");
  await page.getByLabel("Username").fill(USER);
  await page.getByLabel("Password").fill("not-the-password");
  await page.getByRole("button", { name: "Log in" }).click();
  await expect(page.getByRole("alert")).toHaveText("Wrong username or password.");
  await expect(page).toHaveURL(/\/login$/);
});

test("signing in opens the guest list, signing out closes it again", async ({ page }) => {
  await signIn(page);
  await expect(page.getByText(`Signed in as ${USER}`)).toBeVisible();
  await expect(page.getByPlaceholder("Guest name")).toBeVisible();

  await page.getByRole("button", { name: "Log out" }).click();
  await expect(page).toHaveURL(/\/$/);
  await page.goto("/app");
  await expect(page).toHaveURL(/\/login$/);
});

test("the session cookie is HttpOnly, Secure and SameSite=Lax", async ({ page, context }) => {
  await signIn(page);
  const cookie = (await context.cookies()).find((c) => c.name === "session");
  expect(cookie).toBeDefined();
  expect(cookie.httpOnly).toBe(true);
  expect(cookie.secure).toBe(true);
  expect(cookie.sameSite).toBe("Lax");
});
