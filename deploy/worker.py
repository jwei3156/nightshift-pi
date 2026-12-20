"""One connection = one fixed Docker launch. No caller-supplied host paths or flags."""
import json
import os
from pathlib import Path
import pwd
import re
import signal
import subprocess
import sys
import uuid

DOCKER = "/usr/bin/docker"
DATA = Path("/var/lib/nightshift/data")


def checked_dir(path, uid):
    if path.resolve(strict=True) != path or not path.is_dir() or path.stat().st_uid != uid:
        raise ValueError("invalid task directory")
    return path


def launch():
    signal.alarm(10)
    # Unbuffered reads keep the first Pi RPC record on the socket for Docker.
    line = sys.stdin.buffer.raw.readline(1024)
    if not line.endswith(b"\n"):
        raise ValueError("invalid header")
    req = json.loads(line)
    task, run, model = req["task"], req["run"], req["model"]
    if str(uuid.UUID(task)) != task or type(run) is not int or not 1 <= run <= 10**9:
        raise ValueError("invalid run")
    if not re.fullmatch(r"[a-zA-Z0-9][a-zA-Z0-9._:/+\-]{0,159}", model):
        raise ValueError("invalid model")
    account = pwd.getpwnam("nightshift")
    root = checked_dir(DATA / task, account.pw_uid)
    bridge = subprocess.check_output(
        [DOCKER, "network", "inspect", "nightshift", "--format", "{{(index .IPAM.Config 0).Gateway}}"],
        text=True, timeout=5,
    ).strip()
    args = [
        DOCKER, "run", "--rm", "-i", "--pull=never", "--init", "--name=nightshift-worker",
        "--network=nightshift", "--add-host=host.docker.internal:" + bridge,
        "--memory=960m", "--memory-swap=1400m", "--cpus=1.25",
        "--pids-limit=180", "--shm-size=128m", "--read-only",
        "--tmpfs=/tmp:rw,nosuid,nodev,size=256m,mode=1777",
        "--cap-drop=ALL", "--security-opt=no-new-privileges", "--log-driver=none",
        "--user", f"{account.pw_uid}:{account.pw_gid}",
        "-e", "HOME=/tmp", "-e", "NS_OUTPUT=/output", "-w", "/work",
    ]
    for dirname, target, readonly in [
        ("skills", "skills", True), ("input", "input", True), ("workspace", "work", False),
        (f"output/{run}", "output", False), ("config", "config", True),
        ("sessions", "sessions", False),
    ]:
        src = checked_dir(root / dirname, account.pw_uid)
        mount = f"type=bind,src={src},dst=/{target}"
        args.extend(["--mount", mount + (",readonly" if readonly else "")])
    args.extend([
        "--entrypoint=/bin/sh", "nightshift-agent:latest", "-ec",
        'mkdir -m 700 /tmp/pi && cp /config/models.json /config/settings.json /tmp/pi/ && exec pi "$@"',
        "nightshift", "--mode", "rpc", "--offline", "--no-approve",
        "--no-extensions", "--no-mcp", "--no-skills", "--no-context-files",
        "--no-prompt-templates", "--provider", "nightshift", "--model", model,
        "--thinking", "off", "--session", "/sessions/session.jsonl",
        "--agent-dir", "/tmp/pi", "-e", "/opt/tools.mjs",
    ])
    signal.alarm(0)
    os.execv(DOCKER, args)


if __name__ == "__main__":
    launch()
