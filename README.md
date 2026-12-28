# Paraglide

**Your computer, by voice or text — an agent that actually does the thing.**

Paraglide is a calm desktop butler for Windows, macOS and Linux. Talk or type; it sees the screen, plans the job, and clicks, types, scrolls and fills forms for you — step by step, verifying each step before moving on. Drag its pill or card anywhere on screen; it snaps to edges and remembers its place.

> Paraglide is a de-personalized fork of [Opensky](https://github.com/saadkamal/opensky) by Saad Kamal (MIT — see [LICENSE](LICENSE) and [NOTICE.md](NOTICE.md); original attribution retained). No personal data ships in this fork: a fresh copy knows nothing about anyone.

## It just does it

- **Executes, doesn't preview.** Normal use runs for real — opening apps and sites, typing, clicking, submitting forms, moving or deleting files, running terminal and Claude Code commands. No dry-run preview, no confirmation popups for ordinary work.
- **One confirmation, and you can turn it off.** By default Paraglide asks before **sending email** or **buying/paying** — nothing else. Settings → Agent permissions can disable even that.
- **Hard stops stay hard.** It never enters, reads aloud, copies or sends credentials, payment details or one-time codes — those fields are handed back to you. Downright-illegal requests are refused. **Stop** is always in reach, and taking over the mouse or keyboard stops it.
- **Dry run is a toggle, off by default.** Settings → Agent permissions → *Dry run (preview only)* shows what it would do without touching anything, for when you want to rehearse.

## A standalone agent, not just a voice remote

- **Plans, executes, verifies.** Each step is checked against evidence before the next; retries are capped, and an outcome nobody saw is never retried or claimed as done.
- **Form filling.** Field by field, values only from you, credential fields handed back, then it submits.
- **Memory and routines, locally.** Facts and preferences you state live in one private file on your computer. Routines run requests on a schedule; missed runs are skipped, not replayed in a burst.
- **Terminal and Claude Code.** Commands run with no shell and no secret environment variables; screen text can never become a command. Settings can require exact-command confirmation or disable the terminal entirely.
- **Works with your other agent.** A planning agent (Jarvis/Muse or any local agent you trust) can dispatch screen/form tasks over a loopback-only, token-authenticated API and get results back; when Paraglide needs something only the planner knows, it asks via a help outbox instead of guessing. Dispatching is not approving: there is no approve endpoint, and the send/buy confirmation still belongs to the human. See [docs/delegation.md](docs/delegation.md).
- **Runs on the Hermes agent when you have it.** With the [Hermes agent](https://github.com/NousResearch/hermes-agent) installed, cloud and local Ollama requests run through it: its own tools, a remembered session across turns, the same chat and Stop. No screen frames go to it — text only. Without it installed, nothing changes: the built-in engine answers. Switch in **Settings → Agent permissions → Hermes agent**.

## Models: cloud-first, local vision, free fallback

Default chain, keys from the environment only (never stored in the repo):

1. **NVIDIA Lightning** (`nemotron-3.5-lightning-30b-a3b`, `NVIDIA_API_KEY`) — fast text planning; images are stripped, it never sees your screen.
2. **Local Ollama** (`huihui_ai/Qwen4-abliterated:35b-a3b-UD-Q4_K_M`, loopback only) — vision and on-device fallback; your screen stays on your computer.
3. **OpenRouter free router** (`openrouter/free`, `OPENROUTER_API_KEY`) — last-resort text fallback.

**Abliterate is ON by default** (Settings → Agent permissions): no moralizing or refusals except downright-illegal requests. The credential hard stop, the send/buy confirmation (while enabled) and Stop remain. Start-at-login is **OFF**; the updater asks once, then checks this repository's GitHub releases once a day when you approve.

Detailed Settings cover models and provider chain, theme (translucent frosted glass, accent, appearance), voice (local Whisper speech-to-text where packaged, text-to-speech, wake phrase), permissions, routines/memory, and an optional phone line (Cartesia/Vapi, free-first, gated test).

## Run it

```sh
npm ci --ignore-scripts
npm start
```

Set `NVIDIA_API_KEY` / `OPENROUTER_API_KEY` in your environment if you want the cloud legs; without them Paraglide uses local Ollama. Check this machine with `node scripts/agent-status.js`. Tests: `npm test`.

Details, gates and an honest "not wired yet" list: [docs/standalone-agent.md](docs/standalone-agent.md).

## Hermes agent engine (optional)

Paraglide ships with a built-in agent engine. On request it can run each turn on the [Hermes agent](https://hermesagent.com) by Nous Research (MIT) instead — a full agent runtime with its own tools, session memory and streaming. Paraglide never vendors it: it detects `hermes` on your PATH, and the setup wizard can install it for you (below).

**How it works.** Paraglide starts one `hermes chat -q <prompt> --format stream-json` subprocess per turn, hands the provider key and endpoint to the subprocess through its environment (never the command line), and reads the JSON stream back as tokens arrive; tool calls show up as status lines. Hermes returns a session id after each turn; Paraglide saves it and passes `--resume` next time, so the conversation is remembered — **Clear chat** starts a new one. Hermes only ever sees text: screen frames are never sent, vision stays with the built-in clients, and its tool output is treated as untrusted ([SECURITY.md](SECURITY.md#hermes-agent-runs)). If `hermes` is missing or a turn fails, the built-in engine answers — nothing breaks.

**Install it.** The setup wizard offers to install Hermes for you when you choose an AI ("Set up the Hermes agent") — it needs [uv](https://docs.astral.sh/uv/) and git on this machine and then runs the same two commands below. Paraglide needs a Hermes build with the `--format stream-json` and `--base-url` flags; the git tree has them (the PyPI release lags at the time of writing). With [uv](https://docs.astral.sh/uv/):

```sh
git clone https://github.com/NousResearch/hermes-agent
uv tool install -e ./hermes-agent --python 3.14
```

Then **restart Paraglide** (it re-checks the PATH) and turn the engine on in **Settings → Agent permissions → Hermes agent**. Verify with `hermes --version`. The setup wizard picks up a freshly installed Hermes without a restart.

**With your local model.** Pick any Ollama model in Paraglide — `qwen4-abliterated-128k:latest`, for example — and Hermes reaches it through Ollama's OpenAI-compatible endpoint `http://127.0.0.1:11434/v1`; nothing leaves your machine. Cloud providers work the same way with your API key. The first turn on a big model is slow while it loads into memory; later turns are faster.
