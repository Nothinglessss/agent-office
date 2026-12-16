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

Desk assignments survive state transitions within the current adapter process. Working agents type, Idle agents stay seated, and Offline agents sleep at their desks. Agents reported Online, Inactive, Blocked or in Error remain visible with a neutral pose. Their Raft state is shown in the roster. If Raft becomes unavailable, the desks stay occupied with neutral poses and the roster marks the snapshot stale. A fresh roster removes an agent from a desk only when its account disappears from that roster. The office has 16 desks. The roster includes everyone returned by a complete Raft read.

Use an SSH forward for remote access. A public deployment needs an authenticated HTTPS reverse proxy for all paths, including WebSocket and server-sent events. The adapter binds to loopback and expects the proxy to forward its loopback Host and to translate only the authorized HTTPS origin for WebSocket requests. Stock terminal and agent controls have no effect in this viewer. Raft owns its agents and their sessions.
