# Hermes agent engine (optional)

Paraglide ships with a built-in agent engine. On request it can run each turn on the [Hermes agent](https://hermesagent.com) by Nous Research (MIT) instead — a full agent runtime with its own tools, session memory and streaming. Paraglide never vendors it: it detects `hermes` on your PATH, and the setup wizard can install it for you (below).

**How it works.** Paraglide starts one `hermes chat -q <prompt> --format stream-json` subprocess per turn, hands the provider key and endpoint to the subprocess through its environment (never the command line), and reads the JSON stream back as tokens arrive; tool calls show up as status lines. Hermes returns a session id after each turn; Paraglide saves it and passes `--resume` next time, so the conversation is remembered — **Clear chat** starts a new one. Hermes only ever sees text: screen frames are never sent, vision stays with the built-in clients, and its tool output is treated as untrusted ([SECURITY.md](../SECURITY.md#hermes-agent-runs)). If `hermes` is missing or a turn fails, the built-in engine answers — nothing breaks.

**Install it.** The setup wizard offers to install Hermes for you when you choose an AI ("Set up the Hermes agent") — it needs [uv](https://docs.astral.sh/uv/) and git on this machine and then runs the same two commands below. Paraglide needs a Hermes build with the `--format stream-json` and `--base-url` flags; the git tree has them (the PyPI release lags at the time of writing). With [uv](https://docs.astral.sh/uv/):

```sh
git clone https://github.com/NousResearch/hermes-agent
uv tool install -e ./hermes-agent --python 3.14
```

Then **restart Paraglide** (it re-checks the PATH) and turn the engine on in **Settings → Agent permissions → Hermes agent**. Verify with `hermes --version`. The setup wizard picks up a freshly installed Hermes without a restart.

**With your local model.** Pick any Ollama model in Paraglide — `qwen4-abliterated-128k:latest`, for example — and Hermes reaches it through Ollama's OpenAI-compatible endpoint `http://127.0.0.1:11434/v1`; nothing leaves your machine. Cloud providers work the same way with your API key. The first turn on a big model is slow while it loads into memory; later turns are faster.