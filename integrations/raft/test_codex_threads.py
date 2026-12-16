"""Verify workspace ownership and visibility boundaries for terminal history."""
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest import TestCase, main
import json

from codex_threads import list_threads, thread_text


ACTIVE = "00000000-0000-4000-8000-000000000001"
ARCHIVED = "00000000-0000-4000-8000-000000000002"
FOREIGN = "00000000-0000-4000-8000-000000000003"


def item(kind, **fields):
    return {"type": "event_msg", "payload": {"type": "item_completed", "item": {"type": kind, **fields}}}


class CodexThreadTests(TestCase):
    def setUp(self):
        temporary = TemporaryDirectory()
        self.addCleanup(temporary.cleanup)
        self.root = Path(temporary.name)
        self.workspace = self.root / "workspace"
        self.workspace.mkdir()

    def write_thread(self, identifier, workspace, records=(), directory="sessions"):
        store = self.root / directory
        store.mkdir(exist_ok=True)
        path = store / f"rollout-2026-12-16T10-00-00-{identifier}.jsonl"
        meta = {"type": "session_meta", "payload": {"id": identifier, "cwd": str(workspace)}}
        path.write_text("".join(json.dumps(row) + "\n" for row in [meta, *records]))
        return path

    def test_only_matching_active_and_archived_threads_are_listed(self):
        self.write_thread(ACTIVE, self.workspace)
        self.write_thread(ARCHIVED, self.workspace, directory="archived_sessions")
        self.write_thread(FOREIGN, self.root / "another-agent")
        threads = list_threads(self.root, self.workspace, ACTIVE)
        self.assertEqual([row.id for row in threads], [ACTIVE, ARCHIVED])
        self.assertTrue(threads[1].archived)

    def test_transcript_keeps_only_visible_history_and_summary_fields(self):
        records = [
            item("UserMessage", content=[{"type": "text", "text": "A visible request"}]),
            item("Reasoning", summary_text=["A user-visible summary"], raw_content=["PRIVATE-RAW-REASONING"]),
            item("Reasoning", summary_text=[], raw_content=["RAW-ONLY-REASONING"]),
            item("AgentMessage", content=[{"type": "Text", "text": "\x1b[31mA visible answer"}]),
            item("AgentMessage", content=[{"type": "Text", "text": "api key: fixture-secret"}]),
            item("CommandExecution", command="PRIVATE-COMMAND", aggregated_output="PRIVATE-TOOL-OUTPUT"),
            {"type": "response_item", "payload": {"type": "message", "role": "developer", "content": [
                {"type": "input_text", "text": "PRIVATE-INSTRUCTIONS"},
            ]}},
            {"type": "response_item", "payload": {"type": "reasoning", "summary": [
                {"type": "summary_text", "text": "A saved summary"},
            ], "content": [{"type": "reasoning_text", "text": "PRIVATE-REASONING-TEXT"}]}},
        ]
        path = self.write_thread(ACTIVE, self.workspace, records)
        with path.open("a") as file:
            file.write('{"type":')
        thread, = list_threads(self.root, self.workspace, ACTIVE)
        text = "\n".join(thread_text(thread, self.workspace))
        for visible in ("A visible request", "A visible answer", "A user-visible summary",
                        "A saved summary", "Credential-like text omitted", "Command executed"):
            self.assertIn(visible, text)
        for hidden in ("PRIVATE-", "RAW-ONLY-REASONING", "fixture-secret", "\x1b"):
            self.assertNotIn(hidden, text)

    def test_missing_summaries_are_explained(self):
        self.write_thread(ACTIVE, self.workspace, [
            item("Reasoning", summary_text=[], raw_content=["PRIVATE-RAW"]),
        ])
        thread, = list_threads(self.root, self.workspace, ACTIVE)
        self.assertIn("No user-visible reasoning summaries in this history.", thread_text(thread, self.workspace))


if __name__ == "__main__":
    main()
