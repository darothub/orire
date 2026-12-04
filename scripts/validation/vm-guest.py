#!/usr/bin/env python3
"""Root-owned guest dispatcher; install only in an approved disposable image."""
import hashlib
import json
import os
import pathlib
import re
import secrets
import stat
import subprocess
import sys

ROOT = pathlib.Path("/var/lib/orire-guest")
WORK = ROOT / "work"
REPORT = WORK / "reports"
CANDIDATE = WORK / "candidate"
BUNDLE = ROOT / "candidate.bundle"
STATE = ROOT / "state.json"
USER = "orire-worker"
STAGES = ("static", "legacy", "types-unit", "prepare-e2e", "build", "rollout", "ai-off", "copilot", "full")
TIERS = ("rollout-off", "rollout-beta", "rollout-public", "ai-off", "copilot", "full")
POLICY = (".github", ".githooks", "scripts", "e2e", "src/ci", "package.json", "package-lock.json", "playwright.config.ts", "vitest.config.ts", "eslint.config.mjs", "tsconfig.json", "next.config.ts", "docs/releases/v4/legacy-exceptions.json")
BASELINE = "56cb867b7f1349d799f551040c50e672905e6c0d"
SHA = re.compile(r"[a-f0-9]{40}")
DIGEST = re.compile(r"[a-f0-9]{64}")
ENV = {"PATH": "/usr/local/bin:/usr/bin:/bin", "LANG": "C.UTF-8", "HOME": "/home/orire-worker", "GIT_CONFIG_NOSYSTEM": "1", "GIT_CONFIG_GLOBAL": "/dev/null", "GIT_TERMINAL_PROMPT": "0"}

def command(args, cwd=None, env=None, worker=False, timeout=600, check=True):
    argv = ["/usr/sbin/runuser", "-u", USER, "--", *args] if worker else args
    return subprocess.run(argv, cwd=cwd, env=env or ENV, stdout=subprocess.DEVNULL if worker and args[0] in ("node", "npm") and "-p" not in args else subprocess.PIPE,
                          stderr=subprocess.DEVNULL, timeout=timeout, check=check)

def git(*args, cwd=None):
    return command(["/usr/bin/git", "-c", "core.hooksPath=/dev/null", *args], cwd=cwd).stdout

def text(*args, cwd=None):
    return git(*args, cwd=cwd).decode().strip()

def sha256(data):
    return hashlib.sha256(data).hexdigest()

def save(state):
    fd = os.open(STATE, os.O_WRONLY | os.O_CREAT | os.O_TRUNC | os.O_NOFOLLOW, 0o600)
    with os.fdopen(fd, "w") as stream:
        json.dump(state, stream)

def load():
    return json.loads(STATE.read_text())

def read_report(path, limit=4 * 1024 * 1024):
    # Read as the unprivileged worker, never follow a guest-controlled link
    # as root. Reports are untrusted content, not a security boundary.
    result = command(["/usr/bin/head", "-c", str(limit + 1), str(path)], worker=True)
    if len(result.stdout) > limit:
        raise RuntimeError("Oversized report")
    return result.stdout.decode("utf8")

def prepare(commit, base, tree, lock_digest, policy_digest):
    if STATE.exists() or WORK.exists():
        raise RuntimeError("Guest already prepared")
    if not all(SHA.fullmatch(s) for s in (commit, base, tree)) or not all(DIGEST.fullmatch(s) for s in (lock_digest, policy_digest)):
        raise ValueError("Invalid identity")
    if not stat.S_ISREG(BUNDLE.lstat().st_mode) or BUNDLE.is_symlink():
        raise RuntimeError("Missing bundle")
    if ROOT.stat().st_uid != 0 or ROOT.stat().st_mode & 0o022:
        raise RuntimeError("Unsafe guest state directory")
    WORK.mkdir(mode=0o755)
    mirror = ROOT / "source.git"
    git("clone", "--bare", "--no-local", str(BUNDLE), str(mirror))
    git("merge-base", "--is-ancestor", base, commit, cwd=mirror)
    if text("rev-parse", commit + "^{tree}", cwd=mirror) != tree:
        raise RuntimeError("Tree mismatch")
    for revision in (base, commit):
        if sha256(git("ls-tree", "-r", "-z", revision, "--", *POLICY, cwd=mirror)) != policy_digest:
            raise RuntimeError("Policy mismatch")
    if sha256(git("show", commit + ":package-lock.json", cwd=mirror)) != lock_digest:
        raise RuntimeError("Lockfile mismatch")
    # Reject tracked environment files before executing any repository code.
    names = git("ls-tree", "-r", "--name-only", "-z", commit, cwd=mirror).decode().split("\0")
    if any(re.search(r"(^|/)\.env(?:\.|$)", n) and not n.endswith(".env.example") for n in names):
        raise RuntimeError("Tracked environment file")
    for name, revision in (("candidate", commit), ("baseline", BASELINE), ("previous", base)):
        dest = WORK / name
        git("clone", "--no-local", "--no-checkout", str(mirror), str(dest))
        git("checkout", "--detach", revision, cwd=dest)
        git("remote", "remove", "origin", cwd=dest)
    REPORT.mkdir()
    command(["/usr/bin/chown", "-R", "--no-dereference", USER + ":" + USER, str(WORK)])
    # Image must already contain offline package/browser/Prisma caches.
    # No guest NIC or controller credentials are available.
    url = "postgresql://orire:orire@127.0.0.1:5432/orire_e2e_vm?schema=public"
    env = dict(ENV, CI="true", DATABASE_URL=url, DIRECT_URL=url,
               AUTH_SECRET=secrets.token_hex(32), AUTH_TRUST_HOST="true",
               NEXT_PUBLIC_PASSWORD_AUTH="true", NEXT_PUBLIC_TURNSTILE_SITE_KEY="",
               ORIRE_V4_ENABLED="false", ORIRE_V4_ROLLOUT_MODE="off", ORIRE_OCC_ENABLED="false",
               ORIRE_ARCH_BASELINE=str(WORK / "baseline"), ORIRE_ARCH_PREVIOUS=str(WORK / "previous"),
               ORIRE_ARCH_PREVIOUS_SHA=base, ORIRE_VALIDATION_REPORT_DIR=str(REPORT),
               PLAYWRIGHT_BROWSERS_PATH="/opt/orire-cache/browsers", npm_config_offline="true",
               npm_config_cache="/home/orire-worker/.npm", E2E_PORT="3100")
    version = command(["node", "-p", "process.versions.node.split('.')[0]"], worker=True).stdout.strip()
    if version != b"24":
        raise RuntimeError("Wrong Node major")
    command(["/usr/bin/pg_isready", "-h", "127.0.0.1", "-d", "orire_e2e_vm"], timeout=30)
    command(["npm", "ci", "--offline", "--no-audit", "--no-fund"], cwd=CANDIDATE, env=env, worker=True, timeout=1200)
    save({"next": 0, "env": env})
    return dict(commit=commit, base=base, tree=tree, lockfileDigest=lock_digest, policyDigest=policy_digest, nodeMajor=24)

def stage(name):
    state = load()
    index = state["next"]
    if index >= len(STAGES) or STAGES[index] != name:
        raise RuntimeError("Invalid stage order")
    result = command(["node", "scripts/validation/run.mjs", name], cwd=CANDIDATE,
                     env=state["env"], worker=True, timeout=6000, check=False)
    if result.returncode:
        return {"exitCode": result.returncode if result.returncode > 0 else None,
                "signal": -result.returncode if result.returncode < 0 else None, "report": None}
    report = json.loads(read_report(REPORT / (name + ".json")))
    if report.get("stage") != name or report.get("passed") is not True:
        raise RuntimeError("Invalid stage report")
    # Export only scalar command results, not command arguments or logs.
    projected = {"stage": name, "passed": True, "commands": [
        {"exitCode": c["exitCode"], "signal": c["signal"]} for c in report["commands"]]}
    state["next"] += 1
    save(state)
    return {"exitCode": 0, "signal": None, "report": projected}

def browser(tier):
    if load()["next"] != len(STAGES) or tier not in TIERS:
        raise RuntimeError("Browser evidence unavailable")
    # Compact JSON prevents QEMU guest-agent output truncation. The hash
    # identifies this projected evidence, not the original raw report.
    raw = read_report(REPORT / tier / "results.json", 32 * 1024 * 1024)
    stats = json.loads(raw)["stats"]
    return {"json": json.dumps({"stats": {k: stats[k] for k in ("expected", "unexpected", "flaky", "skipped")}, "rawDigest": sha256(raw.encode())}, separators=(",", ":"))}

def main():
    if os.geteuid() != 0:
        raise RuntimeError("Root-owned dispatcher required")
    action, *args = sys.argv[1:]
    if action == "prepare" and len(args) == 5:
        return prepare(*args)
    if action == "stage" and len(args) == 1 and args[0] in STAGES:
        return stage(args[0])
    if action == "browser-report" and len(args) == 1 and args[0] in TIERS:
        return browser(args[0])
    raise ValueError("Unsupported guest operation")

if __name__ == "__main__":
    try:
        print(json.dumps(main(), separators=(",", ":")))
    except Exception:
        print("Guest validation failed", file=sys.stderr)
        sys.exit(1)
