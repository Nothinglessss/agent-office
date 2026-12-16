# Resolve a Raft session over SSH

Open an SSH shell on the Computer that runs the agent, using an account that can read that agent's local Raft metadata and native AGY or Codex session store. Use the permanent agent UUID from Raft agent diagnostics. That UUID stays stable when Raft starts a fresh runtime session.

```sh
python3 integrations/raft/resolve_session.py RAFT_AGENT_UUID
```

The resolver reads the Computer's last saved Raft session binding, verifies the native record, and reads the binding again to catch a session change during lookup. It prints the verified runtime, session UUID, working directory and native resume arguments inside the SSH session. It fails if the binding is missing, ambiguous or mismatched. For a renamed agent, use the same UUID. For an agent moved to another Computer, run the resolver on that Computer.

The default layout matches Raft Computer 1.49 on the tested Linux host. Use `--raft-home`, `--agy-home` or `--codex-home` for non-default store paths. The Codex store also follows its standard `CODEX_HOME` setting when present.

The resolver reads metadata and leaves command execution to the operator. The native resume commands start a new client that can write to the stored conversation. Before using them against the original conversation, stop the corresponding Raft agent from its profile to prevent simultaneous writers. For inspection while an agent is running, use a read-only view or a separate snapshot. The shared Agent Office viewer has no terminal endpoint or session lookup route.

## Browse Codex threads from SSH

In the office, open **Codex IDE → Open thread viewer over SSH**. Copy the command and run it on the agent’s Computer. For example, run `raft-office-session --view Carnation` for the configured Carnation desk.

The viewer lists the agent’s verified local Codex threads, with the active thread first. Use the arrow keys and Enter to open one, Page Up and Page Down to scroll, End to follow new entries, Esc to return to the thread list, and q to quit. Use `--view --plain` to print recent entries from the active thread without an interactive terminal.

The terminal viewer reads saved public-facing messages, plan entries, tool activity, and any user-visible reasoning summaries emitted by Codex. It keeps recent history bounded and refreshes as the rollout grows. The viewer uses the existing SSH permissions, reads the saved files, and leaves the running agent connected. The office browser receives the command to copy. See [Codex’s user-visible summary events](https://learn.chatgpt.com/docs/app-server#item-deltas).
