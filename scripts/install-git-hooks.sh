#!/usr/bin/env bash
set -euo pipefail
cd "$(git rev-parse --show-toplevel)"
chmod +x .githooks/pre-push
git config --local core.hooksPath .githooks
echo "Optional Orire direct-main guard installed. Use npm run pr:ready for hosted validation."
