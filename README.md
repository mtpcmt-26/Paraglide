# Paraglide

**Your computer, by voice or text — an agent that actually does the thing.**

Paraglide is a calm desktop butler for Windows, macOS and Linux. Talk or type; it sees the screen, plans the job, and clicks, types, scrolls and fills forms for you — step by step, verifying each step before moving on. Drag its pill or card anywhere on screen; it snaps to edges and remembers its place.

> Paraglide is a de-personalized fork of [Opensky](https://github.com/saadkamal/opensky) by Saad Kamal (MIT — see [LICENSE](LICENSE) and [NOTICE.md](NOTICE.md)). No personal data ships in this fork: a fresh copy knows nothing about anyone.

## Download

Grab the installer for your system from [Releases](https://github.com/mtpcmt-26/Paraglide/releases/latest):
To build from source, look below.

| System | File | Notes |
| --- | --- | --- |
| Windows | `Paraglide-<version>-win-x64-Setup.exe` | One-click, per-user install. Unsigned, so SmartScreen may ask once: “More info” → “Run anyway”. |
| Windows (ARM) | `Paraglide-<version>-win-arm64-Setup.exe` | For Snapdragon laptops. The same one-click install. |
| macOS (Apple silicon) | `Paraglide-<version>-mac-arm64.dmg` | Unsigned: right-click → **Open** the first time. |
| macOS (Intel) | `Paraglide-<version>-mac-x64.dmg` | Unsigned: right-click → **Open** the first time. |
| Linux | `Paraglide-<version>-linux-x64.AppImage` | Or the portable `.tar.gz`. |

The installers ship unsigned, so the first launch asks. On Windows: **“More info” → “Run anyway”**. On macOS: **right-click → Open**, or run `xattr -dr com.apple.quarantine /Applications/Paraglide.app` once. To ship signed installers instead — a code certificate, Apple notarization or Azure Trusted Signing — see [docs/signing.md](docs/signing.md). Every release also carries a `SHA256SUMS` file to check downloads.

Updates are built in: Paraglide asks once, then checks these releases once a day — approve and it keeps itself current.

Prefer to build it yourself? See [Build from source](#build-from-source).

## Safety

- **It executes, it doesn’t preview.** Normal use runs for real — opening apps and sites, typing, clicking, submitting forms, moving or deleting files, running terminal and Claude Code commands. No confirmation popups for ordinary work.
- **One confirmation, and you can turn it off.** By default Paraglide asks before **sending**, **paying** or **deleting** — nothing else. Settings → Agent permissions can disable even that.
- **Hard stops stay hard.** It never enters, reads aloud, copies or sends credentials, payment details or one-time codes — those fields are handed back to you. Downright-illegal requests are refused. **Stop** is always in reach, and taking over the mouse or keyboard stops it.
- **Dry run is a toggle, off by default.** Settings → Agent permissions → *Dry run (preview only)* shows what it would do without touching anything, for when you want to rehearse.

## Build from source

Only if you want to build from source — the installers above need nothing. Paraglide requires **Node 22.13 or newer**.

```sh
git clone https://github.com/mtpcmt-26/Paraglide.git
cd Paraglide
npm ci --ignore-scripts
npm run servers
npm start
```

- **Voice.** `npm run servers` builds the local Whisper speech-to-text server and fetches its model; the installers bundle it already. Text-to-speech and the wake phrase live in Settings → Voice.
- **AI keys (optional).** Set `NVIDIA_API_KEY` / `OPENROUTER_API_KEY` in your environment if you want the cloud legs; without them Paraglide uses your local [Ollama](https://ollama.com). Keys are read from the environment, never stored in the repo.
- **Check the machine.** `node scripts/agent-status.js` reports what is ready. Tests: `npm test`.

## Features

- **Plans, executes, verifies.** Each step is checked against evidence before the next; retries are capped, and an outcome nobody saw is never retried or claimed as done.
- **Form filling.** Field by field, values only from you, credential fields handed back, then it submits.
- **Memory and routines, locally.** Facts and preferences you state live in one private file on your computer. Routines run requests on a schedule — daily at a time, or every N minutes — optionally only when a condition holds; missed runs are skipped, not replayed in a burst. You can also just *say* “check my screen every half hour and tell me if there’s an error”: Paraglide offers to save it as a routine, and “save it” keeps it. The Routines list shows when each one last ran and what it returned, and your system notifies you when a routine acts. Ask the same thing three times and Paraglide offers to keep it as a routine.
- **Terminal and Claude Code.** Commands run with no shell and no secret environment variables; screen text can never become a command. Settings can require exact-command confirmation or disable the terminal entirely.
- **Works with your other agent.** A planning agent (any local agent you trust) can dispatch screen/form tasks over a loopback-only, token-authenticated API and get results back; when Paraglide needs something only the planner knows, it asks via a help outbox instead of guessing. Dispatching is not approving: there is no approve endpoint, and the send/pay/delete confirmation still belongs to the human. See [docs/delegation.md](docs/delegation.md).
- **Runs on the Hermes agent when you have it.** With the [Hermes agent](https://github.com/NousResearch/hermes-agent) installed, cloud and local Ollama requests run through it: its own tools, a remembered session across turns, the same chat and Stop. No screen frames go to it — text only. Without it installed, nothing changes: the built-in engine answers. Details: [docs/hermes.md](docs/hermes.md).

### Models: cloud-first, local vision, free fallback

Default chain, keys from the environment only (never stored in the repo):

1. **NVIDIA Lightning** (`nemotron-3.5-lightning-30b-a3b`, `NVIDIA_API_KEY`) — fast text planning; images are stripped, it never sees your screen.
2. **Local Ollama** (`huihui_ai/Qwen4-abliterated:35b-a3b-UD-Q4_K_M`, loopback only) — vision and on-device fallback; your screen stays on your computer.
3. **OpenRouter free router** (`openrouter/free`, `OPENROUTER_API_KEY`) — last-resort text fallback.

If a cloud model can’t be reached, the question retries once on the local model — see [docs/local.md](docs/local.md).

**Abliterate is OFF by default** (Settings → Agent permissions) — turn it on for no moralizing or refusals except downright-illegal requests. The credential hard stop, the send/pay/delete confirmation (while enabled) and Stop remain either way. Start-at-login is **OFF**.

Detailed Settings cover models and provider chain, theme (translucent frosted glass, accent, appearance), voice (local Whisper speech-to-text, text-to-speech, wake phrase), permissions, routines and memory, and an optional phone line (Cartesia/Vapi, free-first, gated test).

Details, gates and an honest “not wired yet” list: [docs/standalone-agent.md](docs/standalone-agent.md).
