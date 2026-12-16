#!/usr/bin/env python3
"""Resolve a Raft agent to its saved native session from the Computer that owns it."""

import argparse
from contextlib import closing
import json
import os
from pathlib import Path
import sqlite3
import sys
from uuid import UUID


def canonical_uuid(value):
    if not isinstance(value, str):
        raise ValueError("Expected a UUID")
    parsed = str(UUID(value))
    if parsed != value.lower():
        raise ValueError("Expected a hyphenated UUID")
    return parsed


def read_binding(summary_path):
    summary = json.loads(summary_path.read_text(encoding="utf-8"))
    if not isinstance(summary, dict):
        raise ValueError("Raft session summary has an unexpected format")
    runtime = summary.get("runtime")
    if runtime not in ("antigravity", "codex"):
        raise ValueError("Raft session is not AGY or Codex")
    try:
        session_id = canonical_uuid(summary.get("sessionId"))
    except ValueError as error:
        raise ValueError("Raft summary does not contain a native session UUID") from error
    return runtime, session_id


def read_codex_metadata(rollout, workspace, session_id):
    record = json.loads(rollout.readline(4 * 1024 * 1024))
    if not isinstance(record, dict) or record.get("type") != "session_meta":
        raise ValueError("Codex rollout does not begin with session metadata")
    meta = record.get("payload")
    if not isinstance(meta, dict) or meta.get("id") != session_id:
        raise ValueError("Codex rollout belongs to a different session")
    if meta.get("session_id", session_id) != session_id:
        raise ValueError("Codex rollout session identifiers disagree")
    cwd = meta.get("cwd")
    if not isinstance(cwd, str) or Path(cwd).resolve() != workspace:
        raise ValueError("Codex rollout belongs to a different workspace")
    return meta


def verify_codex(codex_home, workspace, session_id):
    matches = list((codex_home / "sessions").rglob(f"rollout-*-{session_id}.jsonl"))
    if len(matches) != 1:
        raise ValueError("Expected exactly one Codex rollout for the Raft session")
    with matches[0].open("rb") as rollout:
        # The first record contains the session identity. Leave turn history unread.
        meta = read_codex_metadata(rollout, workspace, session_id)
    return "vscode" if meta.get("source") == "vscode" else None


def verify_agy(agy_home, session_id):
    database = agy_home / "conversations" / f"{session_id}.db"
    with closing(sqlite3.connect(database.as_uri() + "?mode=ro", uri=True, timeout=2)) as conn:
        conn.execute("PRAGMA query_only = ON")
        rows = conn.execute("SELECT trajectory_id, cascade_id FROM trajectory_meta").fetchall()
    if len(rows) != 1 or session_id not in rows[0]:
        raise ValueError("AGY database belongs to a different session")


def resolve_session(agent_id, raft_home, codex_home, agy_home):
    agent_id = canonical_uuid(agent_id)
    workspace = (raft_home / "agents" / agent_id).resolve()
    if not workspace.is_dir():
        raise ValueError("This Computer has no workspace for that Raft agent")
    summary_path = raft_home / "agent-session-summaries" / f"{agent_id}.json"
    runtime, session_id = read_binding(summary_path)

    client = None
    if runtime == "codex":
        client = verify_codex(codex_home, workspace, session_id)
    else:
        verify_agy(agy_home, session_id)

    if read_binding(summary_path) != (runtime, session_id):
        raise ValueError("Raft changed the session during lookup. Retry the lookup.")

    native_args = (
        ["codex", "resume", session_id]
        if runtime == "codex"
        else ["agy", "--conversation", session_id]
    )
    return {
        "agentId": agent_id,
        "runtime": runtime,
        **({"client": client} if client else {}),
        "sessionId": session_id,
        "workspace": str(workspace),
        "resumeArguments": native_args,
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("agent_id", help="Stable Raft agent UUID")
    parser.add_argument("--raft-home", type=Path, default=Path.home() / ".raft")
    parser.add_argument(
        "--codex-home",
        type=Path,
        default=Path(os.environ.get("CODEX_HOME") or Path.home() / ".codex"),
    )
    parser.add_argument(
        "--agy-home", type=Path, default=Path.home() / ".gemini" / "antigravity-cli"
    )
    args = parser.parse_args()

    try:
        result = resolve_session(
            args.agent_id,
            args.raft_home.expanduser().resolve(),
            args.codex_home.expanduser().resolve(),
            args.agy_home.expanduser().resolve(),
        )
    except (json.JSONDecodeError, UnicodeDecodeError):
        print("Session metadata is incomplete or malformed. Retry the lookup.", file=sys.stderr)
        return 1
    except FileNotFoundError:
        print("The Raft session summary or native session is missing on this Computer.", file=sys.stderr)
        return 1
    except (OSError, sqlite3.Error):
        print("Could not read the Raft summary or native session metadata.", file=sys.stderr)
        return 1
    except ValueError as error:
        print(error, file=sys.stderr)
        return 1
    print(json.dumps(result, indent=2))
    return 0


if __name__ == "__main__":
    sys.exit(main())
