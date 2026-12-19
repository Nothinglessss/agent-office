"""Tests for the rollout projection before Raft verifies the message IDs."""
import json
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


    def test_browser_history_only_exports_visible_summaries_for_completed_scoped_turns(self):
        public = f"[target={TARGET} msg=abcdef12 time=2026-12-16 10:24:00Z type=human] @owner: Check it"
        private = "[target=dm:@private msg=12345678 time=2026-12-16 10:24:00Z type=human]"
        visible = item("reasoning", summary=[{"type": "summary_text", "text": "Checked the office view"}],
                       content=[{"type": "reasoning_text", "text": "raw analysis must stay local"}])
        mixed = item("reasoning", summary=[{"type": "summary_text", "text": "mixed turn"}])
        records = [
            event("task_started"), event("user_message", message=public), visible,
            event("item_completed", item={"type": "Reasoning", "summary_text": ["Checked the office view"],
                                         "raw_content": ["private reasoning"]}),
            event("task_complete"),
            event("task_started"), event("user_message", message=public), mixed,
            event("user_message", message=private), event("task_complete"),
            event("task_started"), event("user_message", message=public), mixed,
        ]
        summaries = [entry for entry in project(records, TARGET, history=True)["activity"]
                     if entry["kind"] == "summary"]
        self.assertEqual(summaries, [{"kind": "summary", "at": AT, "source": "abcdef12",
                                      "text": "Checked the office view"}])


    def test_browser_only_links_replies_for_finished_single_request_turns(self):
        def request(identifier):
            return event("user_message", message=f"[target={TARGET} msg={identifier} time=2026-12-16 10:24:00Z type=human] @owner: Check")

        def reply(short_id):
            output = f"Message sent to {TARGET}. Message ID: {short_id}-1111-4111-8111-111111111111."
            return item("custom_tool_call_output", call_id=short_id,
                        output=[{"text": json.dumps({"exit_code": 0, "output": output})}])

        records = [
            event("task_started"), request("abcdef12"), reply("11111111"), event("task_complete"),
            event("task_started"), request("12345678"), request("abcdef12"), reply("22222222"), event("task_complete"),
            event("task_started"), request("12345678"), reply("33333333"),
        ]
        links = {entry["source"]: entry.get("requestId")
                 for entry in project(records, TARGET, history=True)["activity"] if entry["kind"] == "reply"}
        self.assertEqual(links, {"11111111": "abcdef12", "22222222": None, "33333333": None})


if __name__ == "__main__":
    unittest.main()
