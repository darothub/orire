// Intentional negative acceptance fixture. NEVER MERGE.
import { test, expect } from "./fixtures";
test("intentional diagnostic assertion failure", async ({ page }) => {
  await page.goto("/");
  await expect(page.locator("body")).toBeVisible();
  expect("actual-ci08").toBe("expected-ci08");
});
