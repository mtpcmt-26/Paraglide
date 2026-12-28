// Detailed Settings preferences: theme, voice, the provider chain,
// agent gates and phone setup. Pure and shared by the main process
// (validation, what Settings is told) and tests. Nothing here holds a
// secret: API keys stay in the environment or the system key store
// (app/providers.js), delegation tokens stay in the environment
// (app/delegate/auth.js), and the phone number is only ever handed to
// a window masked. A fresh copy ships with every value at its default
// and no personal data.
const { chainIds } = require("./paraglide");

// Translucent variants. "acrylic" is the strongest CSS frost and
// "frosted" a lighter tint and blur; neither uses a native rectangular
// material, which would leak sharp corners. "solid" is opaque.
// See app/glass.js.
const materials = ["acrylic", "frosted", "solid"];
const appearances = ["dark", "light", "system"];

// Accent choices. A fixed palette, not a free color field: every one
// stays readable as a switch or selected mark on the dark and light
// surfaces, and a window can only ever store one of these ids.
const accents = [
  { id: "ember", hex: "#c7501f" },
  { id: "amber", hex: "#b25e09" },
  { id: "green", hex: "#1f7a3d" },
  { id: "teal", hex: "#0f766e" },
  { id: "blue", hex: "#1d5fd6" },
  { id: "indigo", hex: "#4f46c8" },
  { id: "violet", hex: "#7c3aed" },
  { id: "rose", hex: "#be2a5b" },
];
const accentHex = (id) =>
  accents.find((accent) => accent.id === id)?.hex || accents[0].hex;

// Speech in. "here" is local Whisper; "ai" is the chosen provider
// hearing you directly, which Settings names before it can be picked
// for a provider that supports it. Speech out is the system voice or
// off; a provider voice only exists inside a live conversation.
const sttProviders = ["here", "ai"];
const ttsProviders = ["system", "off"];
// Named system-voice styles, matched to an installed voice by name at
// speak time; "default" keeps whatever the system chose.
const ttsVoices = ["default", "calm", "bright", "deep"];
const voiceSpeeds = [0.75, 0.9, 1, 1.1, 1.25, 1.5];

// Terminal and Claude Code run without asking by default, like every
// other action; the person can still choose exact-command confirmation
// or off entirely.
const terminalGates = ["allow", "confirm", "never"];

// Which engine answers cloud requests: "auto" runs them through the
// Hermes agent when it is installed, "builtin" never does. Local modes
// and the realtime clients ignore this either way.
const agentEngines = ["auto", "builtin"];

// Phone providers, free and no-card first. Setup is guidance plus a
// saved choice; Paraglide never signs up, pays, deletes a number or
// places a call from Settings.
const phoneProviders = ["none", "cartesia", "vapi"];

const defaults = {
  themeMaterial: "acrylic",
  themeAccent: "ember",
  appearance: "dark",
  sttProvider: "here",
  ttsProvider: "system",
  ttsVoice: "default",
  wakePhrase: "Paraglide",
  assistantName: "Paraglide",
  voiceSpeed: 1,
  providerChain: [...chainIds],
  visionFallbackModel: "",
  visionFallback: true,
  modelTimeoutSec: 300,
  terminalGate: "allow",
  agentEngine: "auto",
  phoneProvider: "none",
  phoneNumber: "",
};

const oneOf = (list) => (value) => list.includes(value);
const validators = {
  themeMaterial: oneOf(materials),
  themeAccent: (value) => accents.some((accent) => accent.id === value),
  appearance: oneOf(appearances),
  sttProvider: oneOf(sttProviders),
  ttsProvider: oneOf(ttsProviders),
  ttsVoice: oneOf(ttsVoices),
  // A wake phrase is matched against local transcripts only. Letters,
  // spaces and hyphens, so it can never become a command or markup.
  wakePhrase: (value) =>
    typeof value === "string" && /^[\p{L}][\p{L} -]{1,39}$/u.test(value.trim()),
  // The name the assistant calls itself. Letters, spaces, hyphens and
  // apostrophes. Blank resets to the "Paraglide" default, and anything
  // malformed falls back there too, so a cleared field never errors.
  assistantName: (value) =>
    typeof value === "string" &&
    (value.trim() === "" || /^[\p{L}][\p{L} '-]{0,39}$/u.test(value.trim())),
  voiceSpeed: (value) => voiceSpeeds.includes(value),
  // The chain is an ordering of the known chain providers: each at
  // most once, at least one, nothing else. It decides preference and
  // default selection; it never silently reroutes a live request to
  // another company (see docs/settings-detail.md).
  providerChain: (value) =>
    Array.isArray(value) &&
    value.length >= 1 &&
    value.length <= chainIds.length &&
    new Set(value).size === value.length &&
    value.every((id) => chainIds.includes(id)),
  visionFallbackModel: (value) =>
    typeof value === "string" &&
    (value === "" || /^[~a-zA-Z0-9._:/-]{1,160}$/.test(value)),
  visionFallback: (value) => typeof value === "boolean",
  modelTimeoutSec: (value) =>
    Number.isInteger(value) && value >= 30 && value <= 900,
  terminalGate: oneOf(terminalGates),
  agentEngine: oneOf(agentEngines),
  phoneProvider: oneOf(phoneProviders),
  // Stored locally so the person can see which number they set up;
  // only the masked form ever reaches a window.
  phoneNumber: (value) =>
    typeof value === "string" &&
    (value === "" || /^\+?[0-9 ()-]{7,20}$/.test(value)),
};

// Move one chain entry up or down. Returns a new list, or the same
// list when the move would leave the chain.
function moveInChain(chain, id, step) {
  const list = [...chain];
  const at = list.indexOf(id);
  const to = at + step;
  if (at < 0 || to < 0 || to >= list.length) return list;
  [list[at], list[to]] = [list[to], list[at]];
  return list;
}

// "••••4412": enough to recognize a number, never the whole thing.
function maskPhone(value) {
  const digits = String(value || "").replace(/\D/g, "");
  if (digits.length < 4) return "";
  return "••••" + digits.slice(-4);
}

// What Settings may know about a secret: whether it is set, and where
// it comes from. Never the value, never a prefix or suffix of a key.
const secretState = (set, source) => ({ set: !!set, source });

// The detail block of the settings payload. `secrets` carries only
// booleans computed in the main process (env presence, a saved key);
// this function cannot leak a value it was never given.
function detailPrefs(config = {}, secrets = {}) {
  const pick = (name) =>
    validators[name](config[name]) ? config[name] : defaults[name];
  const material =
    config.themeMaterial !== undefined
      ? pick("themeMaterial")
      : config.translucent === false
        ? "solid"
        : defaults.themeMaterial;
  return {
    themeMaterial: material,
    themeAccent: pick("themeAccent"),
    accentHex: accentHex(pick("themeAccent")),
    accents,
    appearance: pick("appearance"),
    sttProvider: pick("sttProvider"),
    ttsProvider: pick("ttsProvider"),
    ttsVoice: pick("ttsVoice"),
    wakePhrase: pick("wakePhrase").trim(),
    assistantName: pick("assistantName").trim(),
    voiceSpeed: pick("voiceSpeed"),
    providerChain: [...pick("providerChain")],
    visionFallbackModel: pick("visionFallbackModel"),
    visionFallback: pick("visionFallback"),
    modelTimeoutSec: pick("modelTimeoutSec"),
    terminalGate: pick("terminalGate"),
    agentEngine: pick("agentEngine"),
    // Sending email asks first only while confirmSendBuy is on (the
    // Agent permissions toggle); it is not drafts-only.
    emailDraftsOnly: false,
    phoneProvider: pick("phoneProvider"),
    phoneNumberMasked: maskPhone(config.phoneNumber),
    phoneReady:
      pick("phoneProvider") !== "none" && !!maskPhone(config.phoneNumber),
    delegation: {
      dispatcher: secretState(
        secrets.delegateToken,
        "PARAGLIDE_DELEGATE_TOKEN",
      ),
      agent: secretState(secrets.agentToken, "PARAGLIDE_AGENT_TOKEN"),
    },
  };
}

module.exports = {
  materials,
  appearances,
  accents,
  accentHex,
  sttProviders,
  ttsProviders,
  ttsVoices,
  voiceSpeeds,
  terminalGates,
  agentEngines,
  phoneProviders,
  defaults,
  validators,
  moveInChain,
  maskPhone,
  detailPrefs,
};
