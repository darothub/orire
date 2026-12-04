// CI-08 negative acceptance candidate: NEVER MERGE.
import { test, expect } from "@playwright/test";
test("intentional lint violation only", () => { expect(true).toBe(true); });
