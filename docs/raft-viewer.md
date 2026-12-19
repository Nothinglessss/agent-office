# Raft roster viewer

The Raft adapter uses the built Agent Office browser client. It reads the server roster once every 30 seconds and shares each snapshot through WebSockets and server-sent events. A change to the local Semantic Development Harness v3.4 state file can also trigger a refresh. The adapter reads the file name from the watcher and leaves the file contents private.

## Run locally

Build the Agent Office client and run the adapter from this checkout with an authenticated Raft CLI.

```sh
npm ci
npm run build
node integrations/raft/office.mjs /path/to/raft
```

Open `http://127.0.0.1:48600/` for 3D or `http://127.0.0.1:48600/lite` for 2D. Set `RAFT_OFFICE_PORT` to change the loopback port or `RAFT_OFFICE_HARNESS_STATE` to change the watched file.

Set `RAFT_OFFICE_GITHUB_REPO=owner/repository` to show a public GitHub repository’s issues on the native Issues board. Open, unassigned issues appear as notes on the 3D tackboard. Open the board to see in-progress and recently closed issues too. Click a note or press **E** while pointing at it to read the issue preview and open the original ticket on GitHub. The 2D **Issues** button opens the same board. The viewer refreshes the board every five minutes using the public GitHub API and preserves the last successful snapshot if GitHub is temporarily unavailable. Issue edits take place on GitHub.

Set `RAFT_OFFICE_GH_CONFIG_DIR` to the directory for an authenticated GitHub CLI profile. The PR board uses `gh` to show recent pull requests for the same public repository. Open a card to see its description and a link to GitHub for reviews and merges. The board follows the browser’s project focus.

Set `RAFT_OFFICE_SERVICES` to a JSON array of VPS services you want to show. Each entry uses a `title` and a TCP `port`, with an optional Docker `container` name and an existing HTTPS `url`. A Docker entry is listed when the container is running and its port is published. A host entry is listed while its port is listening. Links open the existing endpoints. Services without HTTPS links display their port for VPS access. The Services board reads existing state and does not publish ports or configure the firewall.

Set `RAFT_OFFICE_SESSION_AGENTS` to a private JSON file mapping Raft handles to stable agent UUIDs on this Computer. Verified local sessions appear on the roster and desks. Click a runtime label or walk to its desk and press **E** to see the runtime, live work state, and a command for your SSH shell. To use that command, place the mapping at `~/.config/agent-office-viewer/session-agents.json` and link `integrations/raft/raft-office-session` into the SSH account’s PATH. The browser receives the verified client label. The SSH command resolves the native identifier locally.

Set `RAFT_OFFICE_CODEX_LIVE_HANDLE` and `RAFT_OFFICE_CODEX_LIVE_TARGET` to enable live activity for one mapped Codex agent and one Raft thread. The thread must belong to the approved public task channel. Open the agent’s **Codex IDE** panel and select a native thread. The browser lists verified current and saved threads that reference the approved Raft conversation. The timeline shows its verified requests and replies, tool activity, turn completion, and saved user-visible reasoning summaries for completed turns directly tied to that conversation. Switch to **Raft messages** to read the verified requests and published replies. The panel refreshes while open and keeps the selected thread in view. **New request** lets you draft and copy a message, then open the server in Raft to paste and send it as yourself. Use the displayed thread reference to locate the conversation. The browser history is limited to the approved conversation and recent saved data. Its service reads the native rollout locally and verifies message references with Raft before displaying them.

An operator can open **Live progress** on one approved DeepSeek Harness desk through a private SSH connection. Run a separate adapter with `RAFT_OFFICE_DSH_PROGRESS_HANDLE` set to the agent’s stable handle, `RAFT_OFFICE_DSH_PROGRESS_AGENT` set to its local Raft UUID, and `RAFT_OFFICE_DSH_HOME` set to the agent’s DSH home. The adapter uses the UUID to resolve the current DSH session and serves recent assistant progress text preceding a tool call. It excludes thoughts, tool input and output, credential-like text, and native session IDs from the response. The browser refreshes while the desk is open.

Set `RAFT_OFFICE_PRIVATE_SOCKET` to an absolute socket path inside a directory with mode 0700 owned by the adapter user. This mode listens only on that Unix socket and enables the DSH progress route. Leave the socket option unset for the regular viewer. Do not proxy this socket through the shared HTTPS site. Use the same port for `RAFT_OFFICE_PORT` and the local side of your SSH forward.

```sh
ssh -N -L 127.0.0.1:48602:/path/to/private/office.sock your-computer
```

Open `http://127.0.0.1:48602/lite` or `http://127.0.0.1:48602/` and select the configured agent’s desk.

Set `RAFT_OFFICE_TASK_CHANNEL=#channel` to enable the Raft queue for the primary project. Add other approved public boards through `RAFT_OFFICE_PROJECTS`, a JSON array such as `[{"channel":"#Example","label":"Example"}]`. Use each channel’s exact Raft spelling. The viewer verifies public visibility before and after each read, and drops a board from the viewer whenever it cannot verify it. Set `RAFT_OFFICE_SERVER_SLUG` to link to the server’s Raft Tasks page.

The **Work view** starts on **All projects**. Open items from each available board appear on the task wall, and the queue window includes completed and closed items. Pick a project to focus its queue. The Issues board shows the configured GitHub repository for the primary project. The Issues and Queue windows each let you switch back to **Across projects** without changing the room focus. Changing project focus resets those board overrides. The selection is specific to each browser view and carries over between 3D and 2D.

Desk assignments survive state transitions within the current adapter process. Working agents type, Idle agents stay seated, and Offline agents sleep at their desks. Agents reported Online, Inactive, Blocked or in Error remain visible with a neutral pose. Their Raft state is shown in the roster. If Raft becomes unavailable, the desks stay occupied with neutral poses and the roster marks the snapshot stale. A fresh roster removes an agent from a desk only when its account disappears from that roster. The office has 16 desks. The roster includes everyone returned by a complete Raft read.

To preview a custom desk avatar, set `RAFT_OFFICE_AVATAR_HANDLE` to the agent’s stable Raft handle without `@` and `RAFT_OFFICE_AVATAR_GLB` to a local self-contained, Y-up GLB facing +Z. The 3D viewer loads it for that agent’s desk and retains the worker’s name, status and interaction. The default worker remains visible if the model fails to load. Set `RAFT_OFFICE_AVATAR_PREVIEW` to a local PNG to serve a review image at `/raft-avatar-preview.png`. Use approved assets and keep team-only files outside the public repository and behind the viewer’s authentication.

Use an SSH forward for remote access. A public deployment needs an authenticated HTTPS reverse proxy for all paths, including WebSocket and server-sent events. The adapter binds to loopback and expects the proxy to forward its loopback Host and to translate only the authorized HTTPS origin for WebSocket requests. Stock terminal and agent controls have no effect in this viewer. Raft owns its agents and their sessions.
