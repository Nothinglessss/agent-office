# Magpie and Raft-managed sessions

Reviewed the source corresponding to [yetone/magpie v0.1.6631](https://github.com/yetone/magpie-releases/releases/tag/v0.1.6631). Session discovery findings come from source review. The masking results below come from isolated runtime tests.

## What Magpie can find and reopen

| Source | What Magpie finds | What opening the session does |
| --- | --- | --- |
| Raft-specific reader | Pi and built-in Pi JSONL under each Raft agent workspace. The reader skips runtime handoff notes and has no AGY or Codex association. [Raft reader](https://github.com/yetone/magpie/blob/v0.1.6631/internal/sessions/raft.go#L12-L55) | Lists and reads those saved Pi conversations. The Raft entry provides no terminal resume command. [Session documentation](https://github.com/yetone/magpie/blob/v0.1.6631/docs/subsystems/gateway-sessions.md#L127-L143) |
| Antigravity CLI (AGY) | Native AGY history and summary rows, including supported ACP store layouts. A summary row with a matching conversation database can supply the title, folder and time without a transcript. The reader does not decode that database's message payloads. [AGY history reader](https://github.com/yetone/magpie/blob/v0.1.6631/internal/sessions/agy.go#L331-L385) · [ACP store discovery](https://github.com/yetone/magpie/blob/v0.1.6631/internal/sessions/calls_agy.go#L104-L155) | For a resumable local entry, starts `agy --conversation <id>` in a terminal. Certain app-isolated stores are read-only. AGY's role as an inference provider for Magpie is separate from its saved-session reader. [Resume command](https://github.com/yetone/magpie/blob/v0.1.6631/internal/sessions/sessions.go#L3452-L3461) · [Providers](https://github.com/yetone/magpie/blob/v0.1.6631/README.md#subscriptions) |
| Codex | Native rollouts in recognized Codex session directories. [Codex history reader](https://github.com/yetone/magpie/blob/v0.1.6631/internal/sessions/sessions.go#L1431-L1519) | Starts `codex resume <id>` with the appropriate native home and provider. Magpie can migrate saved provider metadata if that provider disappeared, so the action is unsuitable for a read-only probe of a live agent. [Codex resume implementation](https://github.com/yetone/magpie/blob/v0.1.6631/internal/sessions/codex_resume.go#L65-L94) |
| Model gateway | Requests that actually pass through Magpie. Magpie deduplicates recognized gateway identities against local native history. Gateway-only entries have no native path or terminal action. [Gateway and native identity](https://github.com/yetone/magpie/blob/v0.1.6631/docs/subsystems/gateway-sessions.md#L127-L143) · [Gateway-only sessions](https://github.com/yetone/magpie/blob/v0.1.6631/docs/subsystems/gateway-sessions.md#L253-L261) |

Magpie can make stored native conversations searchable under one interface. Its reopen action starts a native CLI against the saved conversation. Raft's live AGY ACP and Codex App Server workers communicate over stdio owned by the Raft Computer process. Magpie's AGY and Codex readers identify stored conversations by their native IDs. Matching those IDs to the current Raft agent still requires Raft metadata, and the saved-conversation reopen action starts a separate process. AGY sends no session header in the documented gateway pairing path. [Google ACP transport](https://antigravity.google/docs/ide/extensions/acp/) · [Codex App Server transport](https://learn.chatgpt.com/docs/app-server) · [AGY gateway pairing](https://github.com/yetone/magpie/blob/v0.1.6631/internal/sessions/calls_agy.go#L38-L52)

## What environment protection covers

Magpie's opt-in masking acts on requests **through its inference gateway**. It detects supported secret and personal-data patterns, can mask, warn or block, and can restore placeholders locally in replies. An environment value read into a prompt can benefit if it reaches that gateway and matches a rule. The environment, files and terminal remain available to processes with access, and replies can contain the restored value. An Agent Office stream and an SSH subprocess need their own controls for displayed data and inherited environment variables. Keep gateway conversation recording disabled for an evaluation and use synthetic secrets. [Masking behavior and limits](https://github.com/yetone/magpie/blob/v0.1.6631/README.md#privacy-masking) · [Gateway masking implementation](https://github.com/yetone/magpie/blob/v0.1.6631/internal/gateway/redact.go#L30-L105) · [Gateway recording](https://github.com/yetone/magpie/blob/v0.1.6631/docs/subsystems/gateway-sessions.md#L1167-L1212)

## Agent Office implication

Keep Raft as the session authority. A narrow SSH-side resolver can accept the stable Raft agent identity, resolve its latest runtime session at use time and hold the native ID server-side. That removes hand-maintained mappings and keeps transcripts, raw IDs and environment variables out of the shared viewer. Use a read-only view or an isolated snapshot while Raft owns an active session.

If a unified history viewer or gateway masking is useful later, test a pinned, attested Magpie build in an isolated account on copied fixtures. Check that it lists the exact AGY and Codex fixture sessions, distinguishes two conversations in the same workspace, and leaves source files unchanged. Validate masking with a synthetic environment value on routed and direct requests, and separately check that an SSH-side viewer or subprocess receives only its explicitly allowed environment variables. [Signed release documentation](https://usemagpie.ai/docs/start)

## Isolated masking pilot

On New Server we verified the GitHub Actions attestation for the pinned Magpie v0.1.6631 Linux CLI and ran it with a throwaway home, no external network, and a mock upstream on the same isolated loopback interface. The test scope had a 384 MiB memory cap and one CPU. Gateway recording and the optional local masking model were off. The fixture used synthetic values only.

| Test | Result |
| --- | --- |
| Default token rules | A synthetic API token reached the mock provider with masking off. With rules enabled it was masked on both OpenAI Chat and Responses requests. |
| Arbitrary values | An opaque synthetic environment value passed the default rules. An explicit word rule masked it. |
| Codex streaming | A real Codex CLI turn completed through Magpie against the mock Responses provider. Both synthetic values were absent from the upstream requests and restored in the local CLI reply. |
| Blocking and outage | An explicit block returned HTTP 400 with zero upstream requests. A stopped gateway caused a local connection failure with zero upstream requests. A missing masker inside a running gateway was covered by source review. |
| Local files | No recorded conversation archive was created. The full synthetic values were absent from the inspected gateway log and usage files. |
| Resource sample | Peak gateway RSS was 99.3 MiB. In 20 serial local Chat requests, the direct median/p95 was 0.65/1.04 ms, and the masked gateway median/p95 was 4.70/9.38 ms. These loopback numbers describe the fixture, without provider network latency. |

The rules-only Codex pilot supports evaluating Magpie as an additional control. Production Raft provider routing and performance under concurrent load remain unverified. The test changed no live provider configuration.

Raft pilot task: #agent-office:#5. Approval message: a3b39516.

## Isolated Antigravity gateway pilot

AGY 1.5.31 completed turns through Magpie v0.1.6631 in both headless CLI and ACP modes. The test used Google's enterprise gateway mode with the Gemini wire protocol, a synthetic gateway key and an explicit fixture model. ACP also had gateway authentication enabled in the disposable settings directories. The isolated loopback mock spoke OpenAI Chat upstream of Magpie. The test scope had a 512 MiB memory cap and one CPU. Gateway recording stayed off. [Google gateway configuration](https://docs.cloud.google.com/gemini/enterprise/docs/ai-developer-tools/connect-enterprise-gateway)

| Test | Result |
| --- | --- |
| Prompt content | Both synthetic values reached the mock with masking off. Built-in rules masked the token-shaped value in both CLI and ACP. An explicit rule was required for the opaque value. |
| ACP file-reader output | The mock asked AGY to read a fixture file with its built-in read tool. The resulting tool message carried both values with masking off. The built-in rules masked the token-shaped value, and an explicit rule masked the opaque value. |
| Local output | Magpie restored matched values in the local CLI and ACP replies when the mock echoed the masked text. |
| Configured block | The mock received zero requests. ACP returned an ordinary end-of-turn status with a visible Magpie block message and a partially masked token preview. |
| Gateway stopped | The CLI timed out and ACP returned no completed turn within the test deadline. The mock received zero requests. |
| Resource sample | Peak Magpie RSS was 95.8 MiB in the first serial AGY run. |

The isolated configuration used a gateway model catalog and synthetic authentication. Existing Google-signed-in Raft runs, subscription quota, remote control, and deployment through the Raft launcher remain untested. The network namespace had no external route. None of these turns used provider quota.

Raft pilot task: #agent-office:#6. Follow-up message: d4c65418.
