#!/usr/bin/env bash
set -euo pipefail
cd "$(git rev-parse --show-toplevel)"
chmod +x .githooks/pre-push
git config --local core.hooksPath .githooks
echo "Orire pre-push checks installed. Run npm run validate:pr or npm run pr:ready before pushing; complete evidence is reused by the hook."
