const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const {
  defaults,
  detailPrefs,
  maskPhone,
  moveInChain,
  validators,
} = require("../app/settings-detail");
const { setOption } = require("../app/options");
const { availableKey, listensOnOpen } = require("../app/providers");
const { Memory } = require("../app/agent/memory");
const { Routines } = require("../app/agent/routines");

test("a fresh copy ships detailed Settings at safe defaults, with no personal data", () => {
  const detail = detailPrefs({});
  assert.equal(detail.themeMaterial, "acrylic");
  assert.equal(detail.appearance, "dark");
  assert.equal(detail.sttProvider, "here");
  assert.equal(detail.wakePhrase, "Paraglide");
  assert.equal(detail.assistantName, "Paraglide");
  assert.deepEqual(detail.providerChain, ["nvidia", "ollama", "openrouter"]);
  assert.equal(detail.terminalGate, "allow");
  assert.equal(detail.agentEngine, "auto");
  assert.equal(detail.emailDraftsOnly, false);
  assert.equal(detail.phoneProvider, "none");
  assert.equal(detail.phoneNumberMasked, "");
  assert.equal(detail.phoneReady, false);
  assert.equal(detail.delegation.dispatcher.set, false);
  // Auto-listen is off until chosen.
  assert.equal(listensOnOpen({}, { voiceHere: true, direct: false }), false);
});

test("invalid saved values fall back to defaults instead of reaching a window", () => {
  const detail = detailPrefs({
    themeMaterial: "chrome",
    themeAccent: "#ff0000; background:url(x)",
    appearance: "sepia",
    wakePhrase: "run; rm -rf",
    assistantName: "42",
    voiceSpeed: 3,
    providerChain: ["nvidia", "nvidia", "evil"],
    modelTimeoutSec: 5,
    terminalGate: "off",
    agentEngine: "magic",
    phoneProvider: "twilio",
    phoneNumber: "not a number!!",
  });
  assert.equal(detail.themeMaterial, defaults.themeMaterial);
  assert.equal(detail.themeAccent, defaults.themeAccent);
  assert.equal(detail.appearance, defaults.appearance);
  assert.equal(detail.wakePhrase, defaults.wakePhrase);
  assert.equal(detail.assistantName, defaults.assistantName);
  assert.equal(detail.voiceSpeed, defaults.voiceSpeed);
  assert.deepEqual(detail.providerChain, defaults.providerChain);
  assert.equal(detail.modelTimeoutSec, defaults.modelTimeoutSec);
  assert.equal(detail.terminalGate, "allow");
  assert.equal(detail.agentEngine, "auto");
  assert.equal(detail.phoneProvider, "none");
  assert.equal(detail.phoneNumberMasked, "");
});

test("every detailed option is validated before it is stored", () => {
  for (const [name, value] of [
    ["themeMaterial", "frosted"],
    ["themeAccent", "teal"],
    ["appearance", "light"],
    ["sttProvider", "ai"],
    ["ttsProvider", "off"],
    ["ttsVoice", "calm"],
    ["wakePhrase", "Hey Paraglide"],
    ["assistantName", "Jarvis"],
    ["assistantName", ""],
    ["voiceSpeed", 1.25],
    ["providerChain", ["ollama", "nvidia"]],
    ["visionFallbackModel", "qwen3-vl:4b"],
    ["visionFallback", false],
    ["modelTimeoutSec", 600],
    ["terminalGate", "never"],
    ["agentEngine", "builtin"],
    ["phoneProvider", "cartesia"],
    ["phoneNumber", "+1 (555) 010-2030"],
  ])
    assert.deepEqual(setOption({}, name, value)[name], value, name);
  for (const [name, value] of [
    ["themeMaterial", "glass"],
    ["themeAccent", "red"],
    ["appearance", "auto"],
    ["sttProvider", "cloud"],
    ["ttsVoice", "robot"],
    ["wakePhrase", "x"],
    ["wakePhrase", "open; sesame"],
    ["assistantName", "42"],
    ["assistantName", "<b>"],
    ["assistantName", "a".repeat(41)],
    ["voiceSpeed", 2],
    ["providerChain", []],
    ["providerChain", ["ollama", "ollama"]],
    ["providerChain", ["openai"]],
    ["visionFallbackModel", "model name with spaces"],
    ["modelTimeoutSec", 29],
    ["modelTimeoutSec", 901],
    ["terminalGate", "off"],
    ["agentEngine", "magic"],
    ["phoneProvider", "skype"],
    ["phoneNumber", "call-me"],
    // Secrets are never a preference.
    ["apiKey", "sk-example"],
    ["delegateToken", "secret"],
  ])
    assert.throws(() => setOption({}, name, value), name);
  // The name is trimmed on store, so stray spaces never reach a prompt.
  assert.equal(
    setOption({}, "assistantName", " Jarvis ").assistantName,
    "Jarvis",
  );
  // The material and the older Translucent switch stay in step.
  assert.equal(setOption({}, "themeMaterial", "solid").translucent, false);
  assert.equal(setOption({}, "translucent", true).themeMaterial, "acrylic");
  // A stored chain is a copy, not the window's array.
  const chain = ["ollama"];
  assert.notEqual(setOption({}, "providerChain", chain).providerChain, chain);
});

test("secrets cross into Settings only as masked state", () => {
  const detail = detailPrefs(
    { phoneProvider: "cartesia", phoneNumber: "+1 (555) 010-4412" },
    { delegateToken: true, agentToken: false },
  );
  assert.equal(detail.phoneNumberMasked, "••••4412");
  assert.equal(detail.phoneReady, true);
  assert.deepEqual(detail.delegation.dispatcher, {
    set: true,
    source: "PARAGLIDE_DELEGATE_TOKEN",
  });
  const shown = JSON.stringify(detail);
  assert.ok(!shown.includes("555"));
  assert.equal(maskPhone("123"), "");
  assert.equal(maskPhone(""), "");
});

test("the chain reorders, and decides default preference without rerouting", () => {
  assert.deepEqual(
    moveInChain(["nvidia", "ollama", "openrouter"], "ollama", -1),
    ["ollama", "nvidia", "openrouter"],
  );
  assert.deepEqual(moveInChain(["nvidia", "ollama"], "nvidia", -1), [
    "nvidia",
    "ollama",
  ]);
  const env = { NVIDIA_API_KEY: "n", OPENROUTER_API_KEY: "o" };
  assert.equal(availableKey({}, env), "nvidia");
  assert.equal(
    availableKey({ providerChain: ["openrouter", "nvidia"] }, env),
    "openrouter",
  );
  // A local-first chain with no cloud key still falls back to local.
  assert.equal(availableKey({ providerChain: ["ollama"] }, {}), undefined);
});

test("validators reject markup and command-shaped wake phrases", () => {
  assert.equal(validators.wakePhrase("Paraglide"), true);
  assert.equal(validators.wakePhrase("<script>"), false);
  assert.equal(validators.wakePhrase("a".repeat(41)), false);
});

test("routines and memory stores behind Settings start empty and round-trip", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "paraglide-settings-"));
  try {
    const memory = new Memory(dir);
    assert.deepEqual(memory.recall(), {
      profile: { name: null, addressAs: null },
      facts: [],
      preferences: [],
      lessons: [],
    });
    memory.add("facts", "Prefers metric units");
    assert.throws(() => memory.add("facts", "api_key: hunter2"));
    assert.equal(memory.forget("Prefers metric units"), 1);

    const routines = new Routines(dir);
    assert.deepEqual(routines.list(), []);
    routines.add({
      name: "morning-brief",
      request: "Summarize my day",
      schedule: { dailyAt: "08:00" },
    });
    assert.equal(routines.list()[0].enabled, true);
    routines.setEnabled("morning-brief", false);
    assert.equal(routines.list()[0].enabled, false);
    assert.equal(routines.remove("morning-brief"), true);
    assert.deepEqual(routines.list(), []);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("Settings memory search/clear and API detected-vs-tested are wired", () => {
  const settings = fs.readFileSync(
    path.join(__dirname, "..", "app", "settings.js"),
    "utf8",
  );
  const main = fs.readFileSync(
    path.join(__dirname, "..", "app", "main.js"),
    "utf8",
  );
  // Memory: view/search/add/delete/clear all reach the detail IPC.
  for (const action of [
    "memory",
    "memorySearch",
    "memoryAdd",
    "memoryRemove",
    "memoryClear",
  ])
    assert.ok(settings.includes(`"detail", "${action}"`), action);
  assert.match(settings, /Clear all memory/);
  assert.match(settings, /Tap again to clear all memory/);
  // A memory change restarts an idle live session so recall is fresh.
  assert.match(main, /restartSessionForMemory/);
  assert.match(main, /memoryPromptBlock\(\),/);
  // API rows: detected is not tested; tested:false never says Works.
  assert.match(settings, /not tested yet/);
  assert.match(settings, /result\?\.tested === false/);
  assert.match(settings, /Not tested/);
  assert.match(settings, /setx NVIDIA_API_KEY/);
  assert.match(settings, /no restart needed/);
  assert.match(main, /tested: false/);
  assert.match(main, /tested: true/);
  // Day-to-day + memory requests run locally; only email/buy confirms.
  assert.match(main, /parseDayToday/);
  assert.match(main, /runLocalRequest/);
});
