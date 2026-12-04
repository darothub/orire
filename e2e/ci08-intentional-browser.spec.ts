// CI-08 negative acceptance candidate: NEVER MERGE.
import { test, expect } from "./fixtures";
test("CI-08 intentional browser assertion failure", async ({ page }) => {
  await page.goto("/");
  await expect(page.locator("body")).toBeVisible();
  expect("actual-ci08-value").toBe("deliberately-different-ci08-value");
});
