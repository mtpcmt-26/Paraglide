const { test } = require("node:test");
const assert = require("node:assert/strict");
const { offlineNetwork, ownsArm } = require("../app/offline-retry");

// The messages app/chat-completions.js, app/gemini.js and app/realtime.js
// build when the connection, not the key or the answer, gave out.
test("connection failures retry on the local model", () => {
  for (const message of [
    "ChatGPT timed out. Try again.",
    "The response from ChatGPT ended early. Check your connection.",
    "Could not resolve OpenAI. Check your network and DNS.",
    "The OpenAI connection was refused. Check your network or proxy settings.",
    "Could not reach OpenAI. Check your network or proxy settings.",
    "Could not verify the OpenAI server certificate. Check your device clock or contact your network administrator.",
    "OpenAI request failed. Check your network and API key.",
    "Disconnected. Try again.",
    "OpenAI Realtime connection timed out. Try again.",
    "Lost the connection to Codex.",
    "Codex disconnected.",
    "Gemini Live connection timed out.",
    "Gemini Live connection was reset. Check your network and try again.",
    "Gemini Live upload stalled. Check your connection.",
    "Could not resolve the Gemini Live server. Check your network and DNS.",
    "fetch failed",
  ])
    assert.ok(offlineNetwork(message), message);
});

// Regression: failure messages reach the fallback check translated, but the
// regex is English — Korean and Chinese silently disabled the local-model
// retry. main.js keeps a translated→English map; the check resolves through it.
test("translated connection failures still retry on the local model", () => {
  // Real ko/zh-Hans renderings of "{provider} timed out. Try again." —
  // neither contains a keyword the English regex knows.
  const ko = "ChatGPT 응답 시간이 초과되었습니다. 다시 시도하세요.";
  const zh = "ChatGPT 响应超时。请重试。";
  const originals = new Map([
    [ko, "{provider} timed out. Try again."],
    [zh, "{provider} timed out. Try again."],
  ]);
  assert.ok(offlineNetwork(ko, originals), ko);
  assert.ok(offlineNetwork(zh, originals), zh);
  // Raw errors that never passed through translation still match directly.
  assert.ok(offlineNetwork("fetch failed"));
  // A translated message with no English original on file stays untranslated.
  assert.ok(!offlineNetwork("OpenAI가 반환한 응답입니다.", originals));
});

// Keys, credits, model choices and answers are not the network's fault.
test("everything else does not retry", () => {
  for (const message of [
    "Check your ChatGPT API key.",
    "OpenAI needs more credits.",
    "OpenAI rate limit reached. Try again shortly.",
    "OpenAI returned 500. Check model availability.",
    "No response from OpenAI.",
    "No answer from this model.",
    "Sign in with ChatGPT in Paraglide Settings.",
    "Codex stopped. Update the Codex CLI and retry.",
    "Paused · The target changed. Ask again.",
    "Unsupported tool request.",
    "Invalid tool arguments from OpenAI.",
    "Check your local server and try again.",
    "Start Ollama and install qwen3-vl:2b-instruct before sending a screenshot.",
    "",
    undefined,
  ])
    assert.ok(!offlineNetwork(message), String(message));
});

// A late local failure must not clear the arm of a newer request: the
// fallback only clears the exact arm it armed itself.
test("a local fallback only clears its own arm", () => {
  const own = { input: "hello", epoch: 7, phase: "local" };
  assert.ok(ownsArm(own, 7));
  // A newer request re-armed in the cloud phase.
  assert.ok(!ownsArm({ input: "next", epoch: 8, phase: "cloud" }, 7));
  // A newer request already fell back to its own local model.
  assert.ok(!ownsArm({ input: "next", epoch: 8, phase: "local" }, 7));
  // The same arm, but its epoch has moved on.
  assert.ok(!ownsArm(own, 8));
  // Nothing armed at all.
  assert.ok(!ownsArm(undefined, 7));
});
