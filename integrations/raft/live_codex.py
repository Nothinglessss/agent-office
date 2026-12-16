"""Project one approved Raft conversation from a verified Codex rollout."""
import argparse
import json
from pathlib import Path
import re

from resolve_session import canonical_uuid, read_binding, verify_codex

MAX_TAIL = 2 * 1024 * 1024
UUID = r"[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}"
STAMP = r"\d{4}-\d\d-\d\d \d\d:\d\d:\d\dZ"



def cli_outputs(payload):
    parts = payload.get("output")
    if not isinstance(parts, list):
        return []
    results = []
    for part in parts:
        try:
            obj = json.loads(part.get("text", ""))
        except (AttributeError, ValueError, TypeError):
            continue
        if not isinstance(obj, dict):
            continue
        if obj.get("status") == "fulfilled" and isinstance(obj.get("value"), dict):
            obj = obj["value"]
        if obj.get("exit_code") == 0 and isinstance(obj.get("output"), str):
            results.append(obj["output"])
    return results


def project(records, target):
    literal = re.escape(target)
    inbound = re.compile(
        rf"^\[target={literal} msg=([a-f0-9]{{8}}|{UUID}) time={STAMP} type=human\]",
        re.MULTILINE,
    )
    receipt = re.compile(rf'^Message sent to {literal}\. Message ID: ({UUID})\.', re.MULTILINE)
    read = re.compile(rf' inbox read --target ["\']{literal}["\'](?:`|\s)')
    messages = {}
    activity = []
    read_calls = set()
    turn_open = False
    source = None
    reported_tool = False

    def note(kind, record, message, duration=None):
        timestamp = record.get("timestamp")
        if not message or not isinstance(timestamp, str):
            return
        event = {"kind": kind, "at": timestamp, "source": message}
        if isinstance(duration, int) and not isinstance(duration, bool) and duration >= 0:
            event["durationMs"] = duration
        activity.append(event)

    def add_inbound(text, record):
        nonlocal source
        for identifier in inbound.findall(text):
            short_id = identifier[:8]
            if short_id not in messages:
                if turn_open:
                    source = short_id
                note("request", record, short_id)
            messages[short_id] = "request"

    for record in records:
        if not isinstance(record, dict):
            continue
        payload = record.get("payload")
        if not isinstance(payload, dict):
            continue
        kind = payload.get("type")
        if record.get("type") == "event_msg":
            if kind == "task_started":
                turn_open = True
                source = None
                reported_tool = False
            if kind in ("task_complete", "turn_aborted"):
                outcome = "interrupted" if kind == "turn_aborted" else ("failed" if payload.get("error") else "completed")
                note(outcome, record, source, payload.get("duration_ms"))
                turn_open = False
                source = None
            if kind == "user_message" and isinstance(payload.get("message"), str):
                text = payload["message"]
                if inbound.match(text):
                    add_inbound(text.split("\n", 1)[0], record)
            continue
        if record.get("type") != "response_item":
            continue
        if kind == "message" and payload.get("role") == "user":
            for part in payload.get("content", ()):
                if not isinstance(part, dict) or part.get("type") != "input_text":
                    continue
                text = part.get("text")
                if isinstance(text, str) and inbound.match(text):
                    add_inbound(text.split("\n", 1)[0], record)
        if kind in ("function_call", "custom_tool_call") and source and not reported_tool:
            note("tool", record, source)
            reported_tool = True
        if kind == "custom_tool_call" and payload.get("name") == "exec":
            command = payload.get("input")
            if isinstance(command, str) and read.search(command):
                read_calls.add(payload.get("call_id"))
        if kind == "custom_tool_call_output":
            call_id = payload.get("call_id")
            is_read = call_id in read_calls
            read_calls.discard(call_id)
            for output in cli_outputs(payload):
                if is_read:
                    add_inbound(output, record)
                for identifier in receipt.findall(output):
                    short_id = identifier[:8]
                    if short_id not in messages:
                        note("reply", record, short_id)
                    messages[short_id] = "reply"
    return {
        "activeSource": source,
        "candidates": [{"id": identifier, "kind": kind}
                       for identifier, kind in list(messages.items())[-20:]],
        "activity": activity[-30:],
    }


def read_records(rollout):
    with rollout.open("rb") as stream:
        size = stream.seek(0, 2)
        if size > MAX_TAIL:
            stream.seek(size - MAX_TAIL)
            stream.readline(MAX_TAIL)
        else:
            stream.seek(0)
        for line in stream.read(MAX_TAIL).splitlines():
            try:
                yield json.loads(line)
            except ValueError:
                continue


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("agents", type=Path)
    parser.add_argument("handle")
    parser.add_argument("target")
    args = parser.parse_args()
    if not re.fullmatch(r"#[a-z0-9-]+:[a-f0-9]{8}", args.target):
        parser.error("Expected one exact Raft channel thread")
    try:
        identifier = canonical_uuid(json.loads(args.agents.read_text())[args.handle])
        raft_home = Path.home() / ".raft"
        codex_home = Path.home() / ".codex"
        binding = raft_home / "agent-session-summaries" / f"{identifier}.json"
        runtime, session_id = read_binding(binding)
        if runtime != "codex":
            raise ValueError("Expected a verified Codex session")
        verify_codex(codex_home, (raft_home / "agents" / identifier).resolve(), session_id)
        rollout, = (codex_home / "sessions").rglob(f"rollout-*-{session_id}.jsonl")
        snapshot = project(read_records(rollout), args.target)
        if read_binding(binding) != (runtime, session_id):
            raise ValueError("Codex session changed during the read")
    except (OSError, KeyError, TypeError, ValueError):
        print(json.dumps({"available": False, "active": False, "candidates": []}))
        return
    print(json.dumps({"available": True, "target": args.target, **snapshot}))


if __name__ == "__main__":
    main()
