const test = require("node:test");
const assert = require("node:assert/strict");
const { pickVoice, spokenText, speak, stopSpeaking } = require("../app/tts");

const voices = [
  { name: "Microsoft Zira - English (United States)", lang: "en-US" },
  { name: "Microsoft George - English (United Kingdom)", lang: "en-GB" },
  {
    name: "Microsoft David - English (United States)",
    lang: "en-US",
    default: true,
  },
];
class Utterance {
  constructor(text) {
    this.text = text;
  }
}
function fakeSynth() {
  return {
    spoken: [],
    cancelled: 0,
    getVoices: () => voices,
    cancel() {
      this.cancelled++;
    },
    speak(u) {
      this.spoken.push(u);
    },
  };
}

test("voice styles pick matching installed voices", () => {
  assert.match(pickVoice(voices, "calm").name, /George/);
  assert.match(pickVoice(voices, "bright").name, /Zira/);
  assert.match(pickVoice(voices, "deep").name, /David/);
  assert.match(pickVoice(voices, "default").name, /David/);
  assert.equal(pickVoice([], "calm"), null);
});

test("speak renders style, speed and cleaned text; off stays silent", () => {
  const synth = fakeSynth();
  assert.equal(
    speak(
      "**Done.** See `file.txt`",
      { ttsVoice: "calm", voiceSpeed: 1.25 },
      synth,
      Utterance,
    ),
    true,
  );
  assert.equal(synth.cancelled, 1, "replaces speech still playing");
  const [u] = synth.spoken;
  assert.equal(u.text, "Done. See file.txt");
  assert.match(u.voice.name, /George/);
  assert.equal(u.lang, "en-GB");
  assert.ok(Math.abs(u.rate - 1.25 * 0.95) < 1e-9);
  assert.equal(u.pitch, 0.9);
  assert.equal(speak("hi", { ttsProvider: "off" }, synth, Utterance), false);
  assert.equal(speak("  ", {}, synth, Utterance), false);
  assert.equal(synth.spoken.length, 1);
  stopSpeaking(synth);
  assert.equal(synth.cancelled, 2);
});

test("spoken text strips markdown and caps length", () => {
  assert.equal(spokenText("# Title\n[link](https://x.example)"), "Title link");
  assert.equal(spokenText("a".repeat(2000)).length, 1200);
});
