# Detailed Settings

Paraglide's Settings open inside the bar, one page at a time, and
changes apply at once. This page covers the detailed sections added
for the fork; the upstream pages (Your AI, Access, Shortcut, More)
keep their behavior.

| Page | What you can change | Starts as |
| --- | --- | --- |
| **Models** | Provider chain order (NVIDIA → Ollama → OpenRouter), per-provider key state and **Test**, add/manage a provider, vision fallback on/off and model, local vision timeout | Cloud-first chain, fallback on, 300s |
| **Theme** | Material (acrylic / frosted / solid), appearance (dark / light / system), accent color | Acrylic, dark, ember |
| **Voice** | Voice on/off, language, speech-to-text (on this computer / the provider hears you), speech out and voice style, speaking speed, wake phrase, auto-listen | Local speech, system voice, 1×, "Paraglide", **auto-listen off** |
| **Agent permissions** | Ask before (only when it matters / every click and keystroke / never), Abliterate, dry run, terminal and Claude Code gate (confirm the exact command / never), Hermes agent engine (on / off), email drafts only (always on), delegation tokens | Matters, Abliterate on, dry run off, confirm, engine on |
| **Routines and memory** | List, add, enable/disable and remove routines; view, add and forget memory entries | Empty: a fresh copy knows nothing about anyone |
| **Phone** | Call-Paraglide setup: provider (Cartesia free first / Vapi / not now), saved number (shown masked), gated test call | Not set up |

## Secrets

- NVIDIA and OpenRouter keys come from the environment only
  (`NVIDIA_API_KEY`, `OPENROUTER_API_KEY`) and are never saved.
  Other provider keys are encrypted in the system key store
  (Electron `safeStorage`) through the existing setup flow; a
  `basic_text` backend is refused.
- Settings only ever shows whether a key or token is set and where
  it comes from, masked (`••••`). Values never reach a window, are
  never logged, and there is no key field in detailed Settings.
- Delegation tokens live in the environment only
  (`PARAGLIDE_DELEGATE_TOKEN`, `PARAGLIDE_AGENT_TOKEN`). Rotate by
  changing the environment value and restarting. Dispatching work is
  not approving it: every delegated batch still asks in the bar.
- The phone number you save is stored in local preferences so you
  can recognize it; only the masked form (`••••4412`) reaches a
  window. The provider key is never typed into Settings.

## Honest limits

- The provider chain is a preference order and decides default
  selection. Paraglide never silently switches companies mid-request
  or sends a local screen to a cloud fallback; the vision fallback
  retry stays on this computer, on an installed local model.
- **Test** checks a connection without switching to it: a key check
  that carries no voice, screen or request, a local model list, or
  your own server's model list.
- The wake phrase is matched on this computer only, and auto-listen
  is off until you turn it on. Speech-out voice styles match an
  installed system voice by name where one exists.
- Email is drafts-only by construction, not a switch that can be
  turned off. The terminal gate can require confirmation of the
  exact command or block terminal/Claude Code entirely; it cannot
  be ungated.
- The Hermes agent engine only changes how cloud and Ollama
  requests are answered, and only when the
  [Hermes agent](https://hermesagent.com) is installed on the PATH;
  the other local modes, ChatGPT and the realtime clients keep the
  built-in engine either way. Without it, the built-in engine
  answers and nothing is missing. Screen frames are never sent to
  Hermes — its turns are text — and its tool output is treated as
  untrusted. See [SECURITY.md](../SECURITY.md#hermes-agent-runs).
- Phone setup is guidance plus a saved choice. Paraglide never
  signs up, pays, deletes a number or places a call from Settings;
  the test-call button is gated and dials nothing. Free plans
  usually allow one number a month: if you already have a free
  Cartesia number, keep it, because deleting it can lose that
  month's allowance and a second free number may not be offered.

## Implementation

- `app/settings-detail.js` — pure defaults, allowlist validators,
  masked state and the detail block of the settings payload.
- `app/options.js` — every detailed preference is validated before
  it is stored; the material and the older Translucent switch are
  one choice.
- `app/settings.js` — the pages, built from the shared builders in
  `app/ui.js`; every string goes through `tr()` with Korean and
  Chinese translations in `app/i18n.js`.
- `app/main.js` — one narrow `detail` IPC channel (allowlisted
  actions, main-process-only secrets): `testConnection`, routines
  and memory CRUD over `app/agent/routines.js` /
  `app/agent/memory.js`, and the gated `phoneTest`.
- `app/glass.js` — acrylic (system material where available),
  frosted (tint and CSS blur) and solid, applied live.
- `app/agent/hermes.js` — the engine switch: endpoint map, the
  one-time `hermes` probe, and the `hermes -q … --format stream-json`
  subprocess per turn, resumed by session id.
- Tests: `test/settings-detail.test.js`,
  `test/hermes-engine.test.js`.
