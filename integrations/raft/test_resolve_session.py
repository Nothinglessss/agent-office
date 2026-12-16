import json
from pathlib import Path
import sqlite3
import tempfile
import unittest
from unittest.mock import patch
from uuid import uuid4

from resolve_session import resolve_session


class ResolveSessionTest(unittest.TestCase):
    def setUp(self):
        temporary = tempfile.TemporaryDirectory()
        self.addCleanup(temporary.cleanup)
        self.root = Path(temporary.name)
        self.raft = self.root / "raft"
        self.codex = self.root / "codex"
        self.agy = self.root / "agy"
        self.agent = str(uuid4())
        self.workspace = self.raft / "agents" / self.agent
        self.workspace.mkdir(parents=True)
        self.summary = self.raft / "agent-session-summaries" / f"{self.agent}.json"
        self.summary.parent.mkdir()
        self.session = str(uuid4())

    def save_binding(self, runtime, session):
        self.summary.write_text(json.dumps({"runtime": runtime, "sessionId": session}))

    def save_rollout(self, session, cwd=None):
        rollouts = self.codex / "sessions" / "2026" / "12" / "16"
        rollouts.mkdir(parents=True, exist_ok=True)
        rollout = rollouts / f"rollout-sample-{session}.jsonl"
        rollout.write_text(json.dumps({
            "type": "session_meta",
            "payload": {"id": session, "cwd": str(cwd or self.workspace)},
        }) + "\nturn data is not read\n")
        return rollout

    def resolve(self):
        return resolve_session(self.agent, self.raft, self.codex, self.agy)

    def test_agent_uuid_survives_codex_session_reset(self):
        self.save_binding("codex", self.session)
        self.save_rollout(self.session)
        self.assertEqual(self.resolve()["resumeArguments"], ["codex", "resume", self.session])

        replacement = str(uuid4())
        self.save_binding("codex", replacement)
        self.save_rollout(replacement)
        self.assertEqual(self.resolve()["resumeArguments"], ["codex", "resume", replacement])

    def test_codex_requires_matching_workspace_and_unambiguous_rollout(self):
        self.save_binding("codex", self.session)
        rollout = self.save_rollout(self.session, self.root)
        with self.assertRaisesRegex(ValueError, "different workspace"):
            self.resolve()

        rollout = self.save_rollout(self.session)
        rollout.with_name(f"rollout-duplicate-{self.session}.jsonl").write_bytes(rollout.read_bytes())
        with self.assertRaisesRegex(ValueError, "exactly one"):
            self.resolve()

    def test_agy_requires_matching_native_database(self):
        self.save_binding("antigravity", self.session)
        database = self.agy / "conversations" / f"{self.session}.db"
        database.parent.mkdir(parents=True)
        conn = sqlite3.connect(database)
        self.addCleanup(conn.close)
        conn.execute("CREATE TABLE trajectory_meta (trajectory_id TEXT, cascade_id TEXT)")
        conn.execute("INSERT INTO trajectory_meta VALUES (?, ?)", (str(uuid4()), self.session))
        conn.commit()

        self.assertEqual(self.resolve()["resumeArguments"], ["agy", "--conversation", self.session])
        conn.execute("UPDATE trajectory_meta SET cascade_id = ?", (str(uuid4()),))
        conn.commit()
        with self.assertRaisesRegex(ValueError, "different session"):
            self.resolve()

    def test_binding_change_during_lookup_is_rejected(self):
        self.save_rollout(self.session)
        with patch("resolve_session.read_binding", side_effect=[
            ("codex", self.session), ("codex", str(uuid4())),
        ]):
            with self.assertRaisesRegex(ValueError, "changed the session"):
                self.resolve()


if __name__ == "__main__":
    unittest.main()
