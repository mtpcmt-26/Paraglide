const { languageCode } = require("./languages");
const { pointerMode } = require("./input-guard");
const { validators: detail } = require("./settings-detail");

// Settings apply one at a time, as soon as someone changes them. Each has its
// own check, so a window can't store anything else.
const flag = (value) => typeof value === "boolean";
const options = {
  voice: flag,
  autoListen: flag,
  localVoice: flag,
  slow: flag,
  shareControls: flag,
  oneWindow: flag,
  automaticUpdates: flag,
  abliterate: flag,
  offlineFallback: flag,
  dryRun: flag,
  confirmSendBuy: flag,
  translucent: flag,
  reviewMode: (value) => ["matters", "all", "never"].includes(value),
  speed: (value) => ["", "priority", "ultrafast"].includes(value),
  pointerMode: (value) => value === pointerMode(value),
  language: (value) =>
    typeof value === "string" && languageCode(value) === value,
  preferences: (value) => typeof value === "string" && value.length <= 3000,
  show: (value) => ["bar", "dock", "both"].includes(value),
  setupStep: (value) =>
    typeof value === "string" && /^[a-z]{1,20}$/.test(value),
  // Detailed Settings (app/settings-detail.js): theme, voice, the
  // provider chain, agent gates and phone setup. Each validator is an
  // allowlist, so a window can only store a known value.
  ...detail,
};
function setOption(config, name, value) {
  if (!Object.hasOwn(options, name) || !options[name](value))
    throw Error("That setting couldn’t be changed.");
  const stored =
    name === "wakePhrase" || name === "assistantName"
      ? value.trim()
      : name === "providerChain"
        ? [...value]
        : value;
  const next = { ...config, [name]: stored };
  // This is their own choice now, so an update leaves it alone.
  if (name === "reviewMode") next.asksLess = true;
  // A dry-run choice made here is deliberate and survives the one-time
  // migration that clears test-harness leftovers (app/paraglide.js).
  if (name === "dryRun") next.dryRunChosen = true;
  // The material and the older Translucent switch are one choice.
  if (name === "themeMaterial") next.translucent = value !== "solid";
  if (name === "translucent") next.themeMaterial = value ? "acrylic" : "solid";
  return next;
}
module.exports = { setOption };
