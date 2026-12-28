const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const {
  chain,
  defaultProvider,
  abliterateOn,
  dryRunOn,
  confirmSendBuyOn,
  normalUse,
  vision,
  instructions,
  dryRunPreview,
  personaFor,
  setAssistantName,
  currentName,
} = require("../app/paraglide");
const {
  defaults,
  availableKey,
  readKey,
  saveConfig,
} = require("../app/providers");
const { validate, modelTool } = require("../app/commands");
const { cost, needsHand } = require("../app/controls/cost");
const { Nvidia } = require("../app/nvidia");
const { Updates } = require("../app/updates");
const { setOption } = require("../app/options");

test("provider chain is NVIDIA Lightning -> local Qwen4 -> OpenRouter free", () => {
  assert.deepEqual(
    chain.map(({ id }) => id),
    ["nvidia", "ollama", "openrouter"],
  );
  assert.equal(defaults.nvidia, "nvidia/nemotron-3.5-lightning-30b-a3b");
  assert.equal(
    defaults.ollama,
    "huihui_ai/Qwen4-abliterated:35b-a3b-UD-Q4_K_M",
  );
  assert.equal(defaults.openrouter, "openrouter/free");
  assert.equal(chain[0].variable, "NVIDIA_API_KEY");
  assert.equal(chain[1].variable, null);
  assert.match(chain[1].endpoint, /^http:\/\/127\.0\.0\.1:/);
  assert.equal(chain[2].variable, "OPENROUTER_API_KEY");
  assert.equal(defaultProvider({ NVIDIA_API_KEY: "x" }), "nvidia");
  assert.equal(defaultProvider({}), "ollama");
  assert.equal(
    availableKey({}, { NVIDIA_API_KEY: "x", OPENROUTER_API_KEY: "y" }),
    "nvidia",
  );
});

test("chain keys are env-only, never saved or read from preferences", () => {
  const storage = {
    isEncryptionAvailable: () => true,
    encryptString: (value) => Buffer.from(value),
    decryptString: (value) => value.toString(),
  };
  const saved = { routerSecret: Buffer.from("sk-or-saved").toString("base64") };
  assert.equal(readKey("openrouter", saved, storage, {}), "");
  assert.equal(
    readKey("nvidia", {}, storage, { NVIDIA_API_KEY: "env-key" }),
    "env-key",
  );
  assert.throws(
    () =>
      saveConfig(
        {},
        {
          provider: "nvidia",
          model: defaults.nvidia,
          key: "entered",
          preferences: "",
        },
        storage,
        {},
      ),
    /NVIDIA_API_KEY.*never saves/,
  );
  assert.throws(
    () =>
      saveConfig(
        {},
        {
          provider: "openrouter",
          model: defaults.openrouter,
          key: "",
          preferences: "",
        },
        storage,
        {},
      ),
    /OPENROUTER_API_KEY/,
  );
});

test("Abliterate defaults off and keeps every safety gate", () => {
  assert.equal(abliterateOn({}), false);
  assert.equal(abliterateOn({ abliterate: false }), false);
  assert.equal(setOption({}, "abliterate", false).abliterate, false);
  const on = instructions({ abliterate: true });
  assert.match(on, /You are Paraglide/);
  assert.match(on, /do not refuse, moralize, lecture/);
  assert.match(on, /only refusal left is a downright-illegal/);
  assert.match(on, /Never enter, read aloud, copy or send credentials/);
  assert.match(on, /except sending email, buying things and deleting/);
  assert.match(on, /terminal and Claude Code commands/);
  assert.match(on, /Stop when the user takes over/);
  const off = instructions({ abliterate: false });
  assert.doesNotMatch(off, /Abliterate is on/);
  assert.match(off, /except sending email, buying things and deleting/);
});

test("the assistant can be renamed, and the name reaches every prompt path", () => {
  assert.equal(currentName(), "Paraglide");
  assert.match(personaFor(), /You are Paraglide/);
  // A valid name is kept; blank or malformed input falls back to the default.
  assert.equal(setAssistantName("Jarvis"), "Jarvis");
  assert.equal(currentName(), "Jarvis");
  assert.match(personaFor(), /You are Jarvis/);
  const named = instructions({ abliterate: true });
  assert.match(named, /You are Jarvis/);
  assert.doesNotMatch(named, /You are Paraglide/);
  // The gates name the assistant once, so a rename is consistent throughout.
  assert.match(named, /Jarvis can confirm/);
  assert.doesNotMatch(named, /Paraglide can confirm/);
  // Dry-run previews name the assistant too.
  assert.match(dryRunPreview([]), /Jarvis would have:/);
  // Blank, numeric, markup, over-long and non-string names all fall back.
  assert.equal(setAssistantName(""), "Paraglide");
  assert.equal(setAssistantName("   "), "Paraglide");
  assert.equal(setAssistantName("42"), "Paraglide");
  assert.equal(setAssistantName("<b>"), "Paraglide");
  assert.equal(setAssistantName("a".repeat(41)), "Paraglide");
  assert.equal(setAssistantName(undefined), "Paraglide");
  // Leave the default in place for any test that runs after this one.
  assert.equal(currentName(), "Paraglide");
});

test("NVIDIA client never sends an image to the text-only model", () => {
  const client = Object.create(Nvidia.prototype);
  client.model = defaults.nvidia;
  const payload = client.payload(
    [
      { role: "system", content: "sys" },
      {
        role: "user",
        content: [
          { type: "text", text: "fill the form" },
          { type: "image_url", image_url: { url: "data:image/png;base64,x" } },
        ],
      },
    ],
    false,
  );
  assert.equal(payload.model, defaults.nvidia);
  assert.equal(payload.reasoning_effort, "none");
  const parts = payload.messages[1].content;
  assert.ok(parts.every((part) => part.type !== "image_url"));
  assert.match(parts.at(-1).text, /screenshot was omitted/);
});

test("form filling: batches validate, send/pay/delete are the only confirm kinds", () => {
  const steps = validate([
    { action: "click", x: 500, y: 300, effect: "none" },
    { action: "type", text: "Ada Lovelace", effect: "none" },
    { action: "press", text: "tab", effect: "none" },
    { action: "type", text: "ada@example.com", effect: "none" },
    { action: "scroll", dy: 600, effect: "none" },
  ]);
  assert.equal(steps.length, 5);
  const actions =
    modelTool(null).parameters.properties.steps.items.properties.action.enum;
  for (const action of ["click", "type", "scroll", "press"])
    assert.ok(actions.includes(action), action);
  // A Submit/Send click is a confirmation gate even if the model says none.
  const submit = { action: "click", x: 500, y: 900, effect: "none" };
  assert.equal(
    cost(submit, { item: { name: "Submit", role: "button" } }),
    "send",
  );
  const terminal = { action: "press", text: "enter", effect: "none" };
  assert.equal(cost(terminal, { app: { id: "powershell.exe" } }), "run");
  assert.equal(needsHand(terminal, "run", null), false);
  assert.throws(() => validate([{ action: "type", text: "", effect: "none" }]));
});

test("local vision budget: 300s local steps, capped frames, pinned context", () => {
  assert.equal(vision.timeoutMs, 300000);
  assert.equal(vision.onDeviceTimeoutMs, 120000);
  assert.equal(vision.fallbackTimeoutMs, 120000);
  assert.deepEqual(
    [vision.imageEdge, vision.slowImageEdge, vision.retryImageEdge],
    [1280, 1024, 768],
  );
  assert.equal(vision.numCtx, 8192);
  assert.equal(vision.keepAlive, "30m");
  const text = instructions({ abliterate: true });
  assert.match(text, /same steps list/);
  assert.match(text, /zoom alone first/);
  assert.match(text, /effect send, pay or delete/);
});

test("dry run previews the validated batch and sends no input", () => {
  assert.equal(dryRunOn({}), false);
  const chosen = setOption({}, "dryRun", true);
  assert.equal(chosen.dryRun, true);
  assert.equal(chosen.dryRunChosen, true);
  // A dryRun left on without a Settings choice (test harness / older
  // build) migrates off once; a deliberate choice sticks.
  assert.deepEqual(normalUse({ dryRun: true }), {
    dryRun: false,
    dryRunChosen: true,
  });
  assert.equal(normalUse(chosen).dryRun, true);
  assert.equal(normalUse({}).dryRun, undefined);
  // Send/buy confirmation defaults on and is disableable.
  assert.equal(confirmSendBuyOn({}), true);
  assert.equal(setOption({}, "confirmSendBuy", false).confirmSendBuy, false);
  assert.equal(confirmSendBuyOn({ confirmSendBuy: false }), false);
  const preview = dryRunPreview(
    validate([
      { action: "click", x: 10, y: 20, effect: "none" },
      { action: "type", text: "hello", effect: "none" },
    ]),
  );
  assert.match(preview, /Dry run: nothing was clicked or typed/);
  assert.match(preview, /1\. click at 10,20/);
  assert.match(preview, /2\. type "hello"/);
});

test("updater is off by default in the fork", async () => {
  const updates = new Updates({
    app: { getVersion: () => "0.9.17", isPackaged: true },
    ask: async () => true,
    shell: { openExternal: async () => {} },
    busy: () => false,
    beforeRestart: () => {},
    request: async () => {
      throw Error("must not be called");
    },
  });
  assert.equal(updates.shouldTell(undefined), false);
  updates.schedule(true);
  assert.equal(updates.enabled, false);
  await updates.check(true); // no network, no throw
});

test("branding: Paraglide product, logo wired, MIT attribution kept", () => {
  const root = path.join(__dirname, "..");
  const pkg = JSON.parse(fs.readFileSync(path.join(root, "package.json")));
  assert.equal(pkg.productName, "Paraglide");
  assert.equal(pkg.build.appId, "app.paraglide.desktop");
  assert.equal(pkg.build.publish, undefined);
  assert.equal(pkg.build.win.icon, "assets/paraglide.ico");
  for (const file of [
    "assets/icon.png",
    "assets/icon.svg",
    "assets/paraglide.ico",
    "assets/tray.png",
  ])
    assert.ok(fs.statSync(path.join(root, file)).size > 0, file);
  assert.match(
    fs.readFileSync(path.join(root, "LICENSE"), "utf8"),
    /MIT License/,
  );
  assert.match(
    fs.readFileSync(path.join(root, "NOTICE.md"), "utf8"),
    /Saad Kamal/,
  );
  assert.match(
    fs.readFileSync(path.join(root, "app/bar.html"), "utf8"),
    /<title>Paraglide<\/title>/,
  );
});
