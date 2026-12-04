# Security reporting

Do not include credentials, customer data, exploit details or production database exports in public issues, PRs or CI artifacts. Contact the repository owner privately through an established trusted channel. If GitHub private vulnerability reporting is enabled, use the repository Security tab. No public security email address is asserted here.

Use synthetic fixtures, disposable databases and mocked provider calls in CI. Scope credentials to the least privilege; never publish local validation as authoritative. For suspected credential exposure, notify the owner promptly, revoke or rotate the affected secret and preserve only necessary sanitized evidence.

Dependency audit findings require triage before release; do not blindly apply breaking upgrades. Security-sensitive changes require review and full validation. Do not deploy or modify production without explicit authorization.
