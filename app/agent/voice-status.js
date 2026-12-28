// Voice status, honestly: a pure read of injected probe results, so the
// UI/CLI can say exactly what is ready and what the next step is instead
// of a vague "voice unavailable". Probing itself stays with the existing
// microphone permission and Whisper code (app/permissions.js,
// app/whisper.js); this module never touches the microphone.
//
// voiceStatus({ voiceEnabled, micPermission, whisperReady, hears,
//               platform }) ->
//   { state, ready, detail, nextStep }
// hears: "here" (local Whisper) | "ai" (live provider hears you)
function voiceStatus({
  voiceEnabled = true,
  micPermission = "unknown",
  whisperReady = false,
  hears = "here",
  platform = process.platform,
} = {}) {
  if (!voiceEnabled)
    return {
      state: "off",
      ready: false,
      detail: "Voice is off. Typing still works.",
      nextStep: "Turn on Settings > Voice > Say it instead of typing.",
    };
  if (micPermission === "denied")
    return {
      state: "needs-microphone",
      ready: false,
      detail: "The microphone is not allowed, so Paraglide cannot hear you.",
      nextStep:
        platform === "darwin"
          ? "Allow the microphone in System Settings > Privacy & Security > Microphone."
          : platform === "win32"
            ? "Allow the microphone in Windows Settings > Privacy > Microphone."
            : "Allow microphone access for Paraglide, then try again.",
    };
  if (micPermission !== "granted")
    return {
      state: "needs-microphone",
      ready: false,
      detail: "Microphone permission has not been granted yet.",
      nextStep: "Open Settings > Access > Microphone and allow it.",
    };
  if (hears === "ai")
    return {
      state: "ready-live",
      ready: true,
      detail:
        "Voice is ready. Your chosen AI hears you directly while " +
        "listening, including silence.",
      nextStep: null,
    };
  if (!whisperReady)
    return {
      state: "needs-whisper",
      ready: false,
      detail:
        platform === "linux"
          ? "Local speech recognition is not set up on this Linux machine."
          : "Local speech recognition is still starting.",
      nextStep:
        platform === "linux"
          ? "Add Whisper yourself (docs/local.md) or choose an AI that hears you."
          : "Wait a moment and try again; typing works meanwhile.",
    };
  return {
    state: "ready-local",
    ready: true,
    detail:
      "Voice is ready. Speech becomes text on this computer; only the " +
      "text request goes to your chosen AI.",
    nextStep: null,
  };
}

module.exports = { voiceStatus };
