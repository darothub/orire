# CI-06 — Failure reporting

GitHub Actions summaries identify the failed validation stage, likely diagnostic category, per-tier browser counts, and failing spec/line/project/attempt count when available. Full logs remain authoritative. Raw errors, titles, arbitrary paths and environment values are not reproduced in summaries. Classification is heuristic, not a root cause determination. Missing reports are explicitly unavailable.

The shared runner retains JSON results and browser evidence per tier in runner temporary storage; existing artifact names remain available. The diagnostic steps execute on success or failure (not cancellation) and cannot turn a failed validation into a pass. No external AI service, additional secrets, paid infrastructure or increased retries.

Acceptance: unit fixtures for lint failure, timeout, database errors, flaky retries, untrusted content and missing reports; full branch CI followed by controlled failing-candidate acceptance in CI-08. Check overhead and artifact size before rollout. No production change.
