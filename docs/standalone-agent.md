# Paraglide as a standalone agent

Paraglide is not only a voice remote for one screen. Under the GUI sits a
standalone agent layer (`app/agent/`) that can plan a job, run it step by
step, check each step actually worked, remember what you told it, repeat
jobs on a schedule, and — only when you ask for the exact command — use a
terminal or Claude Code. This page says what exists, what is gated, and
what is not wired into the GUI yet, so the claims stay checkable.

Run `node scripts/agent-status.js` (add `--json` for machine-readable
output) to list the tools and the voice status this machine can prove
without opening the GUI or microphone.

## Plan, execute, verify (`app/agent/planner.js`)

Every multi-step job is a plan. Each step runs, then a verify step checks
the result and records evidence before the next step starts.

- A step with no verify check is reported **unverified**, never "done".
- A failed check retries up to a cap (2 retries by default, configurable
  0–5), then stops and reports the failure.
- An **uncertain outcome is never retried**: if nobody saw the effect of
  a click, a send or a command, repeating it could do it twice. The loop
  stops and says so.
- Stop/abort is honoured between and during steps.

The desktop executor underneath already re-reads the screen between
batches (1–8 actions per batch, up to 20 rounds per request) and refuses
to replay input when an outcome is uncertain; the planner adds the
explicit per-step evidence trail above it.

## Tools (`app/agent/tools.js`)

One registry lists everything the agent can do, what each tool needs
(screen, browser, microphone, terminal) and which ones are gated. The
desktop action list is read from the model tool contract in
`app/commands.js`, so the listing cannot drift from what can actually
run: open, move, click, double/right click, scroll, press, type, label,
box, line, copy region, record, wait — plus saved workflows, browser
form filling, memory, routines, gated terminal/Claude Code and voice.

## Form filling

Field by field, by visible name in the browser window or from the latest
screenshot on the desktop. Values come only from you — Paraglide never
invents a form value; a missing value is a question, not a guess.
Password, one-time-code and payment fields are handed back to you to
fill yourself. Before any Submit/Send/Pay, it summarises what is filled
and asks.

## Memory (`app/agent/memory.js`)

Facts and preferences you state are kept in one private file
(`memory.json`, owner-only, replaced atomically) in the app's data
folder on your computer. The shipped profile is **empty** — no name, no
facts, nothing about whoever built this fork; a fresh copy knows nothing
about anyone until its user tells it. Secret-looking entries (API keys,
passwords, tokens) are refused, not stored. An unreadable memory file is
left untouched and reported, never silently wiped. You can ask what it
remembers and tell it to forget any entry.

## Routines (`app/agent/routines.js`)

Save a request or workflow to run every N minutes, daily at a time, or
on chosen weekdays. Routines persist across restarts. If the computer
was asleep, missed runs are **skipped**, not replayed in a burst, and a
routine never overlaps itself. A routine is data, not authority: gated
steps inside a routine still ask you, exactly as if you typed them.

## Terminal and Claude Code, gated (`app/agent/terminal.js`)

Terminal access is the sharpest tool, so it has the strictest gate:

1. You must have asked for that **exact command** in this conversation —
   a model paraphrase or text read off the screen is not a request.
2. You confirm that exact command again before it runs, by repeating it
   verbatim, not by clicking a generic "yes".
3. It runs as an argument list with no shell, so model or screen text is
   never interpreted by a shell, and secret-looking environment
   variables (keys, tokens, passwords) are stripped from the child.

Claude Code runs follow the same gate and must start with the `claude`
command.

## Voice (`app/agent/voice-status.js`)

Talk or type. Where local Whisper is packaged (Mac and Windows), speech
becomes text on your computer and only the text request goes to your
chosen AI; a live provider conversation is available when you choose it,
and the status says plainly that the provider then hears you directly.
`voiceStatus` reports one of: off, needs-microphone, needs-whisper,
ready-local or ready-live, each with the exact next step. On Linux,
local voice needs Whisper added yourself (see [local.md](local.md)).

## What is not wired yet

Honesty section: the modules above are complete and tested
(`test/agent-standalone.test.js`), and `createStandaloneAgent` wires
them together for scripts. The planner is live in the GUI as well: the
shared client loop offers it as a `plan` tool next to `desktop`, every
step runs on a fresh screen with the desktop guard checking the batch,
progress streams per step, and the evidence trail goes back to the
model as the tool result. That covers the ChatCompletions clients
(OpenAI, OpenRouter, Vercel, DeepSeek, Nvidia, TrustedRouter and custom
gateways); Gemini, local vision, MiniCPM and the realtime clients keep
their own loops and offer desktop actions only. There is still no
dedicated plan screen, and `formFillPlan` stays script-only — in the
GUI, form filling is the browser commands. Routine firing is hooked up
inside the running app: a scheduled request runs with the same
semantics as typing it in the bar or the chat window, and a run missed
while busy or unconfigured is consumed, not replayed. Desktop control,
workflows, form filling, voice and the confirmation gates are live in
the GUI now, alongside routines and memory.
