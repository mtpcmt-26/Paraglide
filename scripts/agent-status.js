#!/usr/bin/env node
// Standalone check: list the agent's tools and report voice status from
// what this machine can prove without opening the GUI or microphone.
// Usage: node scripts/agent-status.js [--json]
const { listTools, voiceStatus } = require("../app/agent");

const capabilities = [];
if (process.env.DISPLAY || process.platform !== "linux")
  capabilities.push("screen");
const report = {
  tools: listTools({ capabilities }),
  voice: voiceStatus({
    // Without the GUI we cannot prove microphone permission or Whisper
    // readiness, so say so instead of guessing.
    micPermission: "unknown",
    whisperReady: false,
    platform: process.platform,
  }),
};
if (process.argv.includes("--json")) {
  console.log(JSON.stringify(report, null, 2));
} else {
  for (const entry of report.tools)
    console.log(
      `${entry.id}: ${entry.title}` +
        (entry.available === false ? " (not available here)" : "") +
        (entry.gated ? " [gated]" : ""),
    );
  console.log(`voice: ${report.voice.state} - ${report.voice.detail}`);
  if (report.voice.nextStep) console.log(`next: ${report.voice.nextStep}`);
}
