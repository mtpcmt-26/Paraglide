# Works with your other agent: delegation

Paraglide is built to be one half of a pair. A planning agent — Jarvis
(Muse), or any local agent/script you trust — does the thinking, research
and drafting; Paraglide does the part that needs eyes and hands on this
desktop: reading the screen, filling the form, saving the draft. The
planner dispatches a task over a loopback-only API, Paraglide executes it
through the same agent path as the desktop app and `paraglide-cli` (same
model clients, whole-batch validation, target binding and human approval),
and the result, status and event summary come back to the planner. When
Paraglide is missing something only the planner would know, it files a
help request in an outbox instead of guessing; answering it resumes the
task.

That split is the speed-up: the planner never waits on screenshots it
doesn't need, and Paraglide never re-derives context the planner already
has — it arrives with the task.

## Safety model

- **Loopback only, hardcoded.** The server binds `127.0.0.1`; there is no
  host option. Non-loopback peers and non-loopback `Host` headers are
  refused (DNS-rebinding guard), no CORS headers are sent, bodies are
  capped at 64 KiB.
- **Token required, fails closed.** Without `PARAGLIDE_DELEGATE_TOKEN`
  (or `..._TOKEN_FILE`) the server refuses to start. Tokens are read from
  the environment only — never hardcoded, never accepted on a command
  line, never logged or stored in the queue.
- **Two roles.** The dispatcher token (your planner) may dispatch, read
  and cancel tasks and read/answer the outbox. The optional agent token
  (`PARAGLIDE_AGENT_TOKEN`) is Paraglide's own: it may only file a help
  request and read its answer. It cannot dispatch work.
- **Dispatching is not approving.** There is deliberately no approve
  endpoint. Every click/typing batch still goes through the existing human
  review (controlling-terminal code in headless mode); a batch that needs
  review is rejected when no terminal can answer. The planner cannot
  pre-approve, disable confirmations, or auto-submit: attempts are refused
  with `400`, loudly, rather than ignored.
- **Fixed policy on every task:** confirmations required, email/messages
  drafts-only (never Send), Submit/Send/Pay/Confirm force-reviewed by the
  human, credentials never. A dispatch containing a credential-shaped
  field (`password`, `api_key`, `otp`, `card`, …) anywhere in the JSON is
  rejected before anything is stored.
- **Dry run** (`"dryRun": true`) previews every batch and sends no input
  at all, built-in commands included.
- **Queue file hygiene.** Task text/results persist to
  `PARAGLIDE_DELEGATE_QUEUE` (atomic write, owner-only permissions) so
  state survives restarts; a task left `running` by a crash is requeued,
  never reported as done. Event summaries record which actions ran, never
  the text typed, so the queue cannot become a keystroke log. Treat the
  file as sensitive anyway — it holds task text and results.

## Setup

Generate a token locally and keep it out of shell history and git:

```sh
export PARAGLIDE_DELEGATE_TOKEN="$(openssl rand -hex 32)"
export PARAGLIDE_AGENT_TOKEN="$(openssl rand -hex 32)"   # optional
export PARAGLIDE_DELEGATE_QUEUE="$HOME/.paraglide/delegate-queue.json"
node bin/paraglide-delegate.js serve
```

On Windows PowerShell, set the same variables with `$env:NAME = "..."`
(generate the token with any local CSPRNG), or point
`PARAGLIDE_DELEGATE_TOKEN_FILE` at a file only your user can read.
Provider keys for the executor are the usual env-only ones
(`NVIDIA_API_KEY`, `OPENROUTER_API_KEY`, or local Ollama); pin a provider
with `PARAGLIDE_DELEGATE_PROVIDER` / `PARAGLIDE_DELEGATE_MODEL`. Port
defaults to `47831` (`PARAGLIDE_DELEGATE_PORT`).

## API

All endpoints need `Authorization: Bearer <token>` (or `X-Paraglide-Token`).

| Method & path                 | Role       | What it does                                  |
| ----------------------------- | ---------- | --------------------------------------------- |
| `GET /v1/health`              | either     | `{ ok, version, busy }`                       |
| `GET /v1/status`              | dispatcher | Queue/outbox counts + busy                    |
| `POST /v1/tasks`              | dispatcher | Dispatch; `202` + task (see below)            |
| `GET /v1/tasks?status=&limit=`| dispatcher | Recent tasks, newest first                    |
| `GET /v1/tasks/:id`           | dispatcher | One task: status, result/error, events        |
| `POST /v1/tasks/:id/cancel`   | dispatcher | Cancel queued/waiting, abort running          |
| `POST /v1/outbox`             | either     | File a help request `{ question, context?, taskId? }` |
| `GET /v1/outbox?status=`      | dispatcher | Help requests (default filter via query)      |
| `GET /v1/outbox/:id`          | either     | One help request and its answer               |
| `POST /v1/outbox/:id/answer`  | dispatcher | `{ answer }`; resumes the parked task         |

Task body:

```json
{
  "kind": "form",
  "instruction": "Fill the signup form with the details in context. Stop before Submit.",
  "context": "Name: Ada Lovelace. Email: ada@example.org.",
  "dryRun": false,
  "idempotencyKey": "signup-2026-12-26",
  "timeoutMs": 600000
}
```

`kind` is `screen` | `form` | `draft` | `general`. Re-dispatching the same
`idempotencyKey` returns the existing task (`200`) instead of duplicating
work. Task status flows `queued → running → done | failed | cancelled`,
or `waiting` while a help request is pending in the outbox. One task runs
at a time — there is one screen, one pointer and one human approving.

```sh
curl -s http://127.0.0.1:47831/v1/tasks \
  -H "Authorization: Bearer $PARAGLIDE_DELEGATE_TOKEN" \
  -H 'content-type: application/json' \
  -d '{"kind":"screen","instruction":"What app is in front and what does it show?"}'
```

## CLI and client library

```sh
node bin/paraglide-delegate.js dispatch --kind form --wait "Fill the form on screen; stop before Submit"
node bin/paraglide-delegate.js dispatch --dry-run "Open downloads and scroll down"
node bin/paraglide-delegate.js status            # counts
node bin/paraglide-delegate.js outbox            # help Paraglide is waiting on
node bin/paraglide-delegate.js answer <id> "Use ada@example.org"
node bin/paraglide-delegate.js cancel <task-id>
```

From Node (how a planner agent integrates):

```js
const { createClient } = require("./app/delegate/client");
const paraglide = createClient(); // token + port from the environment
const task = await paraglide.dispatchAndWait({
  kind: "draft",
  instruction: "Draft a reply to the open email thanking them; save the draft, do not send.",
});
if (task.status === "waiting") {
  const [help] = await paraglide.outbox();
  await paraglide.answer(help.id, "…");
}
console.log(task.status, task.result);
```

## Limits, honestly

- Headless approval is read from the controlling terminal (`/dev/tty`).
  On Windows, or with no terminal attached, batches that need review are
  rejected and nothing is sent — screen-reading, labels and dry runs
  still work. Wiring delegation into the desktop app's own review window
  is the planned fix.
- The dispatcher token is a real credential for this machine: whoever
  holds it can queue screen work (still human-approved batch by batch).
  Rotate it by restarting `serve` with a new token.
- Delegation never handles credentials, one-time codes or payment fields;
  those stop and wait for the human, by design.

Paraglide is a fork of Paraglide (MIT, see [LICENSE](../LICENSE) and
[NOTICE.md](../NOTICE.md)); delegation is a fork addition.
