// Open pages follow deploys and rollbacks. A different live version is simulated by answering /__version
// in the browser, since the local Worker's version does not change during a test run.
import { test, expect } from "@playwright/test";
import { signIn } from "./helpers.js";

const otherVersion = (page) =>
  page.route("**/__version", (route) =>
    route.fulfill({ json: { version: "another-version", environment: "e2e" }, headers: { "cache-control": "no-store" } }));

const returnToTab = (page) => page.evaluate(() => window.dispatchEvent(new Event("focus")));

test("every response says which version answered, and pages are not cached", async ({ request }) => {
  const version = await request.get("/__version");
  expect(version.status()).toBe(200);
  const { version: live } = await version.json();
  expect(live).toBeTruthy();

  const home = await request.get("/");
  expect(home.headers()["x-app-version"]).toBe(live);
  expect(home.headers()["cache-control"]).toBe("no-store");
});

test("the page does not reload while its version is still live", async ({ page }) => {
  await page.goto("/");
  await page.evaluate(() => (window.marker = "still here"));
  await returnToTab(page);
  await page.waitForTimeout(500);
  expect(await page.evaluate(() => window.marker)).toBe("still here");
  await expect(page.getByRole("status")).toBeHidden();
});

test("an open page reloads itself when another version goes live", async ({ page }) => {
  await page.goto("/");
  await page.evaluate(() => (window.marker = "old page"));
  await otherVersion(page);
  await Promise.all([page.waitForEvent("load"), returnToTab(page)]);
  expect(await page.evaluate(() => window.marker)).toBeUndefined();
});

test("a page with unsaved input shows a notice instead of reloading", async ({ page }) => {
  await signIn(page);
  await page.getByPlaceholder("Guest name").fill("Half-typed name");
  await otherVersion(page);
  await returnToTab(page);
  await expect(page.getByRole("status")).toContainText("A new version of this app is live");
  await expect(page.getByPlaceholder("Guest name")).toHaveValue("Half-typed name");

  await Promise.all([page.waitForEvent("load"), page.getByRole("button", { name: "Reload" }).click()]);
  await expect(page.getByPlaceholder("Guest name")).toHaveValue("");
});
