// Speech out through the system voice (speechSynthesis). Settings choose
// provider/style/speed; this is the only place that turns a reply into
// sound. No network, no key: the voices installed on this computer speak.
(function (root) {
  const styles = {
    default: { rate: 1, pitch: 1, names: [] },
    // Calm, precise, British where one is installed (the Jarvis mould).
    calm: {
      rate: 0.95,
      pitch: 0.9,
      names: ["george", "ryan", "daniel", "arthur", "brian", "thomas"],
      lang: "en-GB",
    },
    bright: {
      rate: 1.02,
      pitch: 1.15,
      names: ["zira", "aria", "jenny", "samantha", "hazel", "sonia"],
    },
    deep: { rate: 0.95, pitch: 0.7, names: ["david", "christopher", "eric"] },
  };
  function pickVoice(voices, style = "default", lang = "") {
    const list = voices || [];
    if (!list.length) return null;
    const want = styles[style] || styles.default;
    const byName = want.names
      .map((name) => list.find((v) => v.name.toLowerCase().includes(name)))
      .find(Boolean);
    if (byName) return byName;
    const wanted = want.lang || lang;
    if (wanted) {
      const match = list.find(
        (v) =>
          v.lang &&
          v.lang.toLowerCase().startsWith(wanted.toLowerCase().slice(0, 2)),
      );
      if (match && style !== "default") return match;
    }
    return list.find((v) => v.default) || list[0];
  }
  // Strip markdown so it is not read aloud as punctuation.
  function spokenText(text) {
    return String(text ?? "")
      .replace(/```[\s\S]*?```/g, " code block ")
      .replace(/`([^`]*)`/g, "$1")
      .replace(/\*\*([^*]*)\*\*/g, "$1")
      .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
      .replace(/^#{1,6}\s+/gm, "")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, 1200);
  }
  function speak(text, detail = {}, synth, Utterance) {
    const say = spokenText(text);
    if (!say || detail.ttsProvider === "off") return false;
    synth = synth || root.speechSynthesis;
    Utterance = Utterance || root.SpeechSynthesisUtterance;
    if (!synth || !Utterance) return false;
    const style = styles[detail.ttsVoice] || styles.default;
    const utterance = new Utterance(say);
    utterance.rate = Math.min(
      2,
      Math.max(0.5, (detail.voiceSpeed || 1) * style.rate),
    );
    utterance.pitch = style.pitch;
    const voice = pickVoice(
      synth.getVoices ? synth.getVoices() : [],
      detail.ttsVoice,
      detail.lang,
    );
    if (voice) {
      utterance.voice = voice;
      utterance.lang = voice.lang;
    }
    // A new reply replaces any speech still playing.
    synth.cancel();
    synth.speak(utterance);
    return true;
  }
  function stopSpeaking(synth) {
    (synth || root.speechSynthesis)?.cancel?.();
  }
  const api = { pickVoice, spokenText, speak, stopSpeaking, styles };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  root.ParaglideTts = api;
})(typeof window !== "undefined" ? window : globalThis);
