"""Tests for the rollout projection before Raft verifies the message IDs."""
import unittest

from live_codex import project


TARGET = "#agent-office:12345678"
AT = "2026-12-16T10:24:00.000Z"


def event(kind, **fields):
    return {"timestamp": AT, "type": "event_msg", "payload": {"type": kind, **fields}}


def item(kind, **fields):
    return {"timestamp": AT, "type": "response_item", "payload": {"type": kind, **fields}}


class LiveCodexTests(unittest.TestCase):
    def test_native_activity_uses_scoped_requests_and_omits_raw_tool_data(self):
        records = [
            event("task_started"),
            item("message", role="user", content=[{
                "type": "input_text",
                "text": f"[target={TARGET} msg=abcdef12 time=2026-12-16 10:24:00Z type=human] @owner: Check it",
            }]),
            item("function_call", name="shell", arguments="private command and token"),
            item("function_call", name="shell", arguments="second command"),
            event("task_complete", duration_ms=2500, last_agent_message="private output"),
            event("task_started"),
            event("user_message", message="[target=dm:@private msg=12345678 time=2026-12-16 10:24:00Z type=human]"),
            item("function_call", name="shell"),
            event("task_complete", duration_ms=9000),
        ]
        self.assertEqual(project(records, TARGET), {
            "activeSource": None,
            "candidates": [{"id": "abcdef12", "kind": "request"}],
            "activity": [
                {"at": AT, "kind": "request", "source": "abcdef12"},
                {"at": AT, "kind": "tool", "source": "abcdef12"},
                {"at": AT, "kind": "completed", "source": "abcdef12", "durationMs": 2500},
            ],
        })


if __name__ == "__main__":
    unittest.main()
