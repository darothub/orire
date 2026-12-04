#!/usr/bin/env python3
"""Operator-installed Linux/libvirt supervisor. Never run from candidate source.

Requires a separately provisioned immutable guest image and isolated libvirt
network. Uses guest agent transport; no host mounts or developer secrets.
"""
import hashlib
import json
import os
import pathlib
import re
import subprocess
import sys
import time
import base64
import xml.etree.ElementTree as ET

ROOT = pathlib.Path("/var/lib/orire-validation")
IMAGE = ROOT / "approved.qcow2"
CONFIG = ROOT / "supervisor.json"
VIRSH = "/usr/bin/virsh"
QEMU_IMG = "/usr/bin/qemu-img"
STAGES = ("static", "legacy", "types-unit", "prepare-e2e", "build", "rollout", "ai-off", "copilot", "full")
TIERS = ("rollout-off", "rollout-beta", "rollout-public", "ai-off", "copilot", "full")
SHA = re.compile(r"[a-f0-9]{40}")
DIGEST = re.compile(r"[a-f0-9]{64}")

def run(argv, timeout=60):
    return subprocess.run(argv, check=True, capture_output=True, text=True,
                          timeout=timeout, env={"PATH": "/usr/bin:/bin", "LANG": "C.UTF-8"}).stdout

def virsh(*args):
    return run([VIRSH, "-c", "qemu:///system", *args])

def agent(name, command, arguments=None):
    return json.loads(virsh("qemu-agent-command", name, json.dumps({
        "execute": command, "arguments": arguments or {}
    }), "--timeout", "10"))["return"]

def guest(name, action, *args):
    # The guest dispatcher must be installed in the immutable image and
    # execute workloads under an unprivileged guest identity.
    pid = agent(name, "guest-exec", {"path": "/usr/local/libexec/orire-guest",
                                    "arg": [action, *args], "capture-output": True})["pid"]
    deadline = time.monotonic() + 6900
    while time.monotonic() < deadline:
        result = agent(name, "guest-exec-status", {"pid": pid})
        if result.get("exited"):
            if result.get("exitcode") != 0 or result.get("signal") or result.get("out-truncated"):
                raise RuntimeError("Guest operation failed")
            return json.loads(base64.b64decode(result["out-data"], validate=True))
        time.sleep(1)
    raise RuntimeError("Guest execution timed out")

def sha256_file(path):
    with path.open("rb") as f:
        return hashlib.file_digest(f, "sha256").hexdigest()

def domains():
    return set(virsh("list", "--all", "--name").splitlines())

def destroy(name, folder):
    if name in domains():
        if virsh("domstate", name).strip() != "shut off":
            virsh("destroy", name)
        virsh("undefine", name)
    if name in domains():
        raise RuntimeError("Domain still exists")
    if folder.exists():
        # Only our known files, never follow arbitrary guest-created paths.
        for filename in ("disk.qcow2", "domain.xml", "candidate.bundle"):
            (folder / filename).unlink(missing_ok=True)
        folder.rmdir()
    return {"id": name, "destroyed": True, "processAbsent": True, "diskAbsent": not folder.exists()}

def create(name, folder, args, cfg):
    if len(args) != 5 or args[1:] != ["4", "8192", "40960", "7200000"] or not DIGEST.fullmatch(args[0]):
        raise ValueError("Invalid VM policy")
    if args[0] != cfg["imageDigest"] or sha256_file(IMAGE) != args[0]:
        raise ValueError("Guest image digest mismatch")
    # Network policy must be enforced outside libvirt by the administrator.
    # A network name alone does not establish host isolation.
    network = cfg["network"]
    if network != "orire-validation" or cfg.get("isolationApproved") is not True:
        raise RuntimeError("Isolated network not approved")
    net = ET.fromstring(virsh("net-dumpxml", network))
    if net.find("forward") is not None:
        raise RuntimeError("Guest network must not use libvirt forwarding")
    folder.mkdir(mode=0o700)
    disk = folder / "disk.qcow2"
    run([QEMU_IMG, "create", "-f", "qcow2", "-F", "qcow2", "-b", str(IMAGE), str(disk), "40G"])
    domain = ET.Element("domain", type="kvm")
    ET.SubElement(domain, "name").text = name
    ET.SubElement(domain, "memory", unit="MiB").text = "8192"
    ET.SubElement(domain, "vcpu").text = "4"
    os_node = ET.SubElement(domain, "os")
    ET.SubElement(os_node, "type", arch="x86_64", machine="q35").text = "hvm"
    ET.SubElement(ET.SubElement(domain, "features"), "acpi")
    ET.SubElement(domain, "cpu", mode="host-model")
    ET.SubElement(domain, "on_reboot").text = "destroy"
    ET.SubElement(domain, "on_crash").text = "destroy"
    devices = ET.SubElement(domain, "devices")
    d = ET.SubElement(devices, "disk", type="file", device="disk")
    ET.SubElement(d, "driver", name="qemu", type="qcow2")
    ET.SubElement(d, "source", file=str(disk))
    ET.SubElement(d, "target", dev="vda", bus="virtio")
    # No guest NIC: all source and evidence cross the guest-agent channel.
    ch = ET.SubElement(devices, "channel", type="unix")
    ET.SubElement(ch, "target", type="virtio", name="org.qemu.guest_agent.0")
    xml = folder / "domain.xml"
    ET.ElementTree(domain).write(xml, encoding="unicode")
    virsh("define", str(xml))
    virsh("start", name)
    for _ in range(30):
        try:
            agent(name, "guest-ping")
            return {"id": name, "imageDigest": args[0], "isolated": True}
        except (subprocess.SubprocessError, KeyError, ValueError):
            time.sleep(1)
    raise RuntimeError("Guest agent unavailable")

def transfer_bundle(name, folder, cfg, commit, base):
    # This mirror is administrator configured, shared only with the controller.
    # Do not execute candidate code on the host.
    mirror = cfg["mirror"]
    if not pathlib.Path(mirror).is_absolute():
        raise ValueError("Absolute protected mirror required")
    git = ["/usr/bin/git", "--git-dir=" + mirror, "-c", "core.hooksPath=/dev/null"]
    if run(git + ["rev-parse", "refs/orire/candidate^{commit}"]).strip() != commit or run(git + ["rev-parse", "refs/orire/main^{commit}"]).strip() != base:
        raise RuntimeError("Mirror changed before transfer")
    bundle = folder / "candidate.bundle"
    run(git + ["bundle", "create", str(bundle), "refs/orire/candidate", "refs/orire/main"], timeout=300)
    if bundle.stat().st_size > 512 * 1024 * 1024:
        raise RuntimeError("Bundle too large")
    handle = agent(name, "guest-file-open", {"path": "/var/lib/orire-guest/candidate.bundle", "mode": "wb"})
    try:
        with bundle.open("rb") as stream:
            while chunk := stream.read(128 * 1024):
                result = agent(name, "guest-file-write", {"handle": handle, "buf-b64": base64.b64encode(chunk).decode()})
                if result.get("count") != len(chunk):
                    raise RuntimeError("Incomplete guest bundle write")
        agent(name, "guest-file-flush", {"handle": handle})
    finally:
        agent(name, "guest-file-close", {"handle": handle})
    bundle.unlink()

def main():
    action, name, *args = sys.argv[1:]
    if not re.fullmatch(r"orire-[a-f0-9]{32}", name):
        raise ValueError("Invalid VM identifier")
    folder = ROOT / "instances" / name
    if action == "destroy" and not args:
        return destroy(name, folder)
    cfg = json.loads(CONFIG.read_text())
    if action == "create":
        return create(name, folder, args, cfg)
    if not folder.is_dir() or name not in domains():
        raise RuntimeError("Unknown VM")
    if action == "prepare" and len(args) == 5 and all(SHA.fullmatch(s) for s in args[:3]) and all(DIGEST.fullmatch(s) for s in args[3:]):
        transfer_bundle(name, folder, cfg, args[0], args[1])
        return guest(name, action, *args)
    if action == "stage" and len(args) == 1 and args[0] in STAGES:
        return guest(name, action, *args)
    if action == "browser-report" and len(args) == 1 and args[0] in TIERS:
        return guest(name, action, *args)
    raise ValueError("Unsupported supervisor operation")

if __name__ == "__main__":
    try:
        print(json.dumps(main()))
    except Exception:
        print("VM supervisor operation failed", file=sys.stderr)
        sys.exit(1)
