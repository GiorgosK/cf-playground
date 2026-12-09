// Guest list and API: what signed-in users can do, and what everyone else cannot.
import { test, expect } from "@playwright/test";
import { ADMIN_KEY, signIn } from "./helpers.js";

test.describe("signed in", () => {
  test.beforeEach(async ({ page }) => signIn(page));

  test("adds a guest and shows it in the list", async ({ page }) => {
    const name = `Guest ${Date.now()}`;
    await page.getByPlaceholder("Guest name").fill(name);
    await page.getByPlaceholder("Room").fill("42");
    await page.getByRole("button", { name: "Add" }).click();
    await expect(page.getByRole("listitem").filter({ hasText: name })).toContainText("(room 42)");
  });

  test("uploads a document for a guest and reads it back", async ({ page }) => {
    const name = `Doc guest ${Date.now()}`;
    await page.getByPlaceholder("Guest name").fill(name);
    await page.getByRole("button", { name: "Add" }).click();
    const row = page.getByRole("listitem").filter({ hasText: name });
    await row.locator('input[type="file"]').setInputFiles({
      name: "passport.txt", mimeType: "text/plain", buffer: Buffer.from("pretend passport scan"),
    });
    const link = row.getByRole("link", { name: "document" });
    await expect(link).toBeVisible();

    const res = await page.request.get(await link.getAttribute("href"));
    expect(res.status()).toBe(200);
    expect(await res.text()).toBe("pretend passport scan");
    expect(res.headers()["content-security-policy"]).toBe("sandbox");
  });

  test("shows guest names as text, never as HTML (no script injection)", async ({ page }) => {
    const name = `<img src=x onerror="window.__xss=1">${Date.now()}`;
    await page.getByPlaceholder("Guest name").fill(name);
    await page.getByRole("button", { name: "Add" }).click();
    await expect(page.getByRole("listitem").filter({ hasText: name })).toBeVisible();
    expect(await page.evaluate(() => window.__xss)).toBeUndefined();
  });

  test("refuses a change sent from another site, even with a valid session", async ({ page }) => {
    const res = await page.request.post("/api/guests", {
      headers: { origin: "https://evil.example", "content-type": "application/json" },
      data: { name: "cross-site" },
    });
    expect(res.status()).toBe(403);
  });
});

test.describe("not signed in", () => {
  test("the API refuses to list guests", async ({ request }) => {
    const res = await request.get("/api/guests");
    expect(res.status()).toBe(401);
  });

  test("the API refuses to add a guest", async ({ request }) => {
    const res = await request.post("/api/guests", { data: { name: "anonymous" } });
    expect(res.status()).toBe(401);
  });

  test("deleting needs the admin key", async ({ page, request }) => {
    await signIn(page);
    const name = `To delete ${Date.now()}`;
    await page.getByPlaceholder("Guest name").fill(name);
    await page.getByRole("button", { name: "Add" }).click();
    await expect(page.getByRole("listitem").filter({ hasText: name })).toBeVisible();
    const guests = await (await page.request.get("/api/guests")).json();
    const id = guests.find((g) => g.name === name).id;

    expect((await request.delete(`/api/guests/${id}`, { headers: { "x-admin-key": "wrong" } })).status()).toBe(403);
    expect((await request.delete(`/api/guests/${id}`, { headers: { "x-admin-key": ADMIN_KEY } })).status()).toBe(200);
  });
});
