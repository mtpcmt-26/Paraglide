const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const test = require("node:test");
const assert = require("node:assert/strict");

// ui.js is a renderer script of pure definitions, so it loads in an empty
// sandbox. It has no module.exports (it shares its helpers as script globals)
// and vm keeps a top-level const off the sandbox global, so append a one-line
// shim to hand reason back to the test.
function loadUi() {
  const source = fs.readFileSync(path.join(__dirname, "../app/ui.js"), "utf8");
  const sandbox = {};
  vm.runInNewContext(source + "\n;globalThis.reason = reason;", sandbox);
  return sandbox;
}

// Regression: codex rejects some pending requests with a plain
// { error: { message } } object, not an Error. reason() read error.message
// directly, so undefined.replace threw and the sign-in screen froze instead
// of showing the failure.
test("reason reads an Error, a codex rejection and a string without throwing", () => {
  const { reason } = loadUi();
  // A real Error keeps its message, minus the IPC technical prefix.
  assert.equal(
    reason(Error("Error invoking remote method 'x': Error: boom")),
    "boom",
  );
  // codex's plain-object rejection surfaces its nested message, not a crash.
  assert.equal(reason({ error: { message: "Cancelled" } }), "Cancelled");
  // A bare string rejection is shown as-is; a missing value shows nothing.
  assert.equal(reason("network down"), "network down");
  assert.equal(reason(undefined), "");
});
