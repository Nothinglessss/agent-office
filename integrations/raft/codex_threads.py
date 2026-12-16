"""Read the displayable parts of saved Codex threads without loading a session."""
from collections import deque
from dataclasses import dataclass
from datetime import datetime, timezone
import json
from pathlib import Path
import re
import unicodedata

from resolve_session import canonical_uuid, read_codex_metadata

TAIL_LIMIT = 8 * 1024 * 1024
ENTRY_LIMIT = 280
SECRET = re.compile(
    r"(?:-----BEGIN [A-Z ]*PRIVATE KEY-----|sk[-_][\w-]{16,}|gh[pousr]_[a-z0-9]{16,}|"
    r"github_pat_[a-z0-9_]+|xox[baprs]-[a-z0-9-]+|AKIA[A-Z0-9]{16}|"
    r"\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}|"
    r"(?:authorization|api[ _-]?key|access[ _-]?token|password)\s*[:=]\s*\S+)",
    re.IGNORECASE,
)
TERMINAL_ESCAPE = re.compile(r"\x1b(?:\[[0-?]*[ -/]*[@-~]|\][^\x07\x1b]*(?:\x07|\x1b\\)|.)")


@dataclass(frozen=True)
class Thread:
    id: str
    path: Path
    updated_at: float
    archived: bool

    @property
    def timestamp(self):
        return datetime.fromtimestamp(self.updated_at, timezone.utc).strftime("%Y-%m-%d %H:%M UTC")


def list_threads(codex_home, workspace, current):
    threads = {}
    ambiguous = set()
    for directory in ("sessions", "archived_sessions"):
        for path in (codex_home / directory).rglob("rollout-*.jsonl"):
            try:
                identifier = canonical_uuid(path.stem[-36:])
                with path.open("rb") as rollout:
                    read_codex_metadata(rollout, workspace, identifier)
                thread = Thread(identifier, path, path.stat().st_mtime, directory == "archived_sessions")
            except (OSError, ValueError):
                continue
            if identifier in threads:
                ambiguous.add(identifier)
            threads[identifier] = thread
    return sorted(
        (thread for identifier, thread in threads.items() if identifier not in ambiguous),
        key=lambda thread: (thread.id != current, -thread.updated_at),
    )


def safe_text(value):
    text = TERMINAL_ESCAPE.sub("", value)
    text = "".join(ch for ch in text if ch in "\n\t" or unicodedata.category(ch)[0] != "C")
    if SECRET.search(text):
        return "[Credential-like text omitted]"
    text = text.strip().expandtabs(4)
    return text[:12000] + ("\n[Long entry shortened]" if len(text) > 12000 else "")


def message_parts(parts, types):
    if not isinstance(parts, list):
        return ""
    return "\n".join(
        part["text"] for part in parts if isinstance(part, dict)
        and part.get("type") in types and isinstance(part.get("text"), str)
    )


def reasoning_summary(parts):
    if not isinstance(parts, list):
        return ""
    return "\n".join(part for part in parts if isinstance(part, str))


def display_item(record):
    payload = record.get("payload")
    if not isinstance(payload, dict):
        return None
    event_type = payload.get("type")
    if record.get("type") == "event_msg" and event_type == "item_completed":
        item = payload.get("item")
        if not isinstance(item, dict):
            return None
        kind = item.get("type")
        if kind == "UserMessage":
            return "Request", message_parts(item.get("content"), {"text"})
        if kind == "AgentMessage":
            return "Codex", message_parts(item.get("content"), {"Text"})
        if kind == "Reasoning":
            return "Reasoning summary", reasoning_summary(item.get("summary_text"))
        if kind == "Plan" and isinstance(item.get("text"), str):
            return "Plan", item["text"]
        if kind == "CommandExecution":
            return "Tool", "Command executed"
        if kind == "FileChange":
            return "Tool", "File change recorded"
        if kind in ("McpToolCall", "DynamicToolCall", "WebSearch"):
            return "Tool", "Tool call completed"
    if record.get("type") == "event_msg":
        legacy_label = {"user_message": "Request", "agent_message": "Codex"}.get(event_type)
        if legacy_label and isinstance(payload.get("message"), str):
            return legacy_label, payload["message"]
    if record.get("type") == "response_item" and event_type == "reasoning":
        return "Reasoning summary", message_parts(payload.get("summary"), {"summary_text"})
    return None


def read_entries(thread, workspace):
    entries = deque(maxlen=ENTRY_LIMIT)
    seen_in_turn = set()
    older = False
    with thread.path.open("rb") as rollout:
        read_codex_metadata(rollout, workspace, thread.id)
        start = rollout.tell()
        end = rollout.seek(0, 2)
        offset = end - TAIL_LIMIT
        if offset > start:
            older = True
            rollout.seek(offset)
            rollout.readline(TAIL_LIMIT)
        else:
            rollout.seek(start)
        for line in rollout.read(TAIL_LIMIT).splitlines():
            try:
                record = json.loads(line)
            except ValueError:
                continue
            if not isinstance(record, dict):
                continue
            payload = record.get("payload")
            if record.get("type") == "event_msg" and isinstance(payload, dict) and payload.get("type") == "task_started":
                seen_in_turn.clear()
                stamp = record.get("timestamp")
                if isinstance(stamp, str) and re.fullmatch(r"\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?Z", stamp):
                    entries.append(("Turn", stamp[:19].replace("T", " ") + " UTC"))
            entry = display_item(record)
            if entry is None:
                continue
            label, raw = entry
            text = safe_text(raw)
            if not text or (label, text) in seen_in_turn:
                continue
            if label != "Tool":
                seen_in_turn.add((label, text))
            older = older or len(entries) == ENTRY_LIMIT
            entries.append((label, text))
    return list(entries), older


def thread_text(thread, workspace):
    entries, older = read_entries(thread, workspace)
    lines = ["Recent history" if older else "Thread history"]
    if not any(label == "Reasoning summary" for label, _ in entries):
        lines.append("No user-visible reasoning summaries in this history.")
    for label, text in entries:
        lines.extend(("", label, *text.splitlines()))
    return lines
