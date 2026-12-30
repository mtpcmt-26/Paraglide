// Whether a failure means the connection gave out — not the key, the quota
// or the answer. Clients fail with words, never causes, so this matches the
// messages app/chat-completions.js, app/gemini.js and app/realtime.js build.
// Only these retry the request on the local model.
const network =
  /timed out|network|DNS|connection|resolve|\breach\b|refused|certificate|disconnected|proxy|ended early|fetch failed/i;

function offlineNetwork(message) {
  return network.test(String(message || ""));
}

// A local fallback clears the retry arm only while it still owns it: a newer
// request may have re-armed it with a later epoch, or moved on entirely.
function ownsArm(arm, epoch) {
  return arm?.phase === "local" && arm.epoch === epoch;
}

module.exports = { offlineNetwork, ownsArm };
