import { expect, test } from "@playwright/test";

test("home page explains the private student ballot", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { name: /every voice/i })).toBeVisible();
  await expect(page.getByRole("link", { name: /create election/i })).toHaveAttribute("href", "/admin/elections/new");
  await expect(page.getByText(/no choice receipts/i)).toBeVisible();
});

test("home page create-election action opens the protected form", async ({ page }) => {
  await page.goto("/");
  const createElectionLink = page.getByRole("link", { name: /create election/i });
  await expect(createElectionLink).toHaveAttribute("href", "/admin/elections/new");
  await expect(page.getByText(/authorized admin account/i)).toBeVisible();
  await createElectionLink.click();
  await expect(page).toHaveURL(/\/admin\/elections\/new$/);
  await expect(page.getByRole("heading", { name: /set the moment/i })).toBeVisible();
});

test("sign-in page offers passwordless email links", async ({ page }) => {
  await page.goto("/auth/sign-in");
  await expect(page.getByRole("heading", { name: /welcome to your ballot/i })).toBeVisible();
  await expect(page.getByLabel(/email address/i)).toBeVisible();
  await expect(page.getByRole("button", { name: /email me a sign-in link/i })).toBeVisible();
});

test("privacy page explains anonymity limits", async ({ page }) => {
  await page.goto("/privacy");
  await expect(page.getByRole("heading", { name: /separate identity from choice/i })).toBeVisible();
  await expect(page.getByText(/database owner and infrastructure operators/i)).toBeVisible();
});

test("home page fits a mobile viewport without horizontal scrolling", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  await expect(page.getByRole("heading", { name: /every voice/i })).toBeVisible();
  const fits = await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);
  expect(fits).toBe(true);
});

test("complaint endpoint rejects malformed payloads", async ({ request }) => {
  const response = await request.post("/api/complaints", { data: {} });
  expect(response.status()).toBe(400);
});
