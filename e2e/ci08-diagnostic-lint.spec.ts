// Intentional negative acceptance fixture. NEVER MERGE.
import { test, expect } from "@playwright/test";
test("intentional lint violation", () => { expect(true).toBe(true); });
