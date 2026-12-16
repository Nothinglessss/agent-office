"""Find saved Codex timelines that reference one opted-in Raft conversation."""
import argparse
from datetime import datetime, timezone
import hashlib
import json
from pathlib import Path
import re

from codex_threads import TAIL_LIMIT, list_threads
from live_codex import project, read_records
from resolve_session import canonical_uuid, read_binding


def browser_threads(codex_home, workspace, current, target):
    for thread in list_threads(codex_home, workspace, current):
        try:
            timeline = project(read_records(thread.path, TAIL_LIMIT), target, history=True)
        except OSError:
            continue
        if not timeline["candidates"]:
            continue
        updated = next((event["at"] for event in reversed(timeline["activity"])), None)
        yield {
            **timeline,
            "key": hashlib.sha256(f"{target}:{thread.id}".encode()).hexdigest()[:32],
            "updatedAt": updated or datetime.fromtimestamp(thread.updated_at, timezone.utc).isoformat(),
            "current": thread.id == current,
        }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("agents", type=Path)
    parser.add_argument("handle")
    parser.add_argument("target")
    args = parser.parse_args()
    if not re.fullmatch(r"#[a-z0-9-]+:[a-f0-9]{8}", args.target):
        parser.error("Expected one exact Raft channel thread")
    home = Path.home()
    raft_home = home / ".raft"
    identifier = canonical_uuid(json.loads(args.agents.read_text())[args.handle])
    binding = raft_home / "agent-session-summaries" / f"{identifier}.json"
    runtime, current = read_binding(binding)
    workspace = (raft_home / "agents" / identifier).resolve()
    threads = list(browser_threads(home / ".codex", workspace, current, args.target)) if runtime == "codex" else []
    if read_binding(binding) != (runtime, current):
        threads = []
    print(json.dumps(threads))


if __name__ == "__main__":
    main()
