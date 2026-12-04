// Trust only GitHub's own run/job metadata, not commit statuses or local files.
const sha = /^[a-f0-9]{40}$/;
const required = {
  "Lint · Typecheck · Unit tests": [
    "Run node scripts/validation/run.mjs static",
    "Prevent growth of legacy cross-domain dependencies",
    "Run node scripts/validation/run.mjs types-unit",
  ],
  "E2E · Playwright": [
    "Apply Prisma schema to CI Postgres",
    "Verify Chromium can launch",
    "Build once for browser tests",
    "Verify strict V4 rollout modes and legacy-only denial",
    "Verify independent OCC AI kill switch",
    "Run V4 Copilot browser regression",
    "Run full Playwright regression",
  ],
};
export function eligibleRun(run, jobs, context) {
  if (!context || !sha.test(context.head) || !sha.test(context.base) ||
      context.sameTree !== true || context.samePolicy !== true || context.sameRepo !== true ||
      !run || run.event !== "push" || run.status !== "completed" || run.conclusion !== "success" ||
      run.head_sha !== context.head || run.head_branch !== context.branch ||
      run.head_repository?.id !== context.repoId || run.repository?.id !== context.repoId ||
      run.workflow_id !== context.workflowId || run.path !== ".github/workflows/ci.yml" ||
      !Number.isSafeInteger(run.id) || !Array.isArray(jobs)) return false;
  const marker = "Integration target " + context.base;
  return Object.entries(required).every(([name, steps]) => {
    const matches = jobs.filter(job => job.name === name);
    if (matches.length !== 1 || matches[0].conclusion !== "success" || matches[0].status !== "completed") return false;
    return [marker, ...steps].every(step => matches[0].steps?.some(s => s.name === step && s.conclusion === "success" && s.status === "completed"));
  });
}
