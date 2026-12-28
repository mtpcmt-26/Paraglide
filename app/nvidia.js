const { WhisperGateway } = require("./vercel");
const { chain } = require("./paraglide");

const entry = chain.find(({ id }) => id === "nvidia");
const noScreenshot =
  "[Paraglide: the screenshot was omitted because this NVIDIA model is " +
  "text-only. Plan from the task and any named controls; use " +
  "click_control refs when offered, and do not guess pixel coordinates " +
  "you cannot see. If the task needs the picture, say so and the local " +
  "Qwen4 model will take it.]";

// NVIDIA NIM (OpenAI-compatible). Lightning is text-only: never send it
// an image part, it rejects multimodal input. Speech stays local via
// WhisperGateway. The key comes only from NVIDIA_API_KEY (providers.js).
class Nvidia extends WhisperGateway {
  static stream = true;
  static label = "NVIDIA";
  static endpoint = entry.endpoint;
  payload(messages, dialogue) {
    const textOnly = messages.map((message) => {
      if (!Array.isArray(message.content)) return message;
      const content = message.content.filter(
        (part) => part?.type !== "image_url",
      );
      if (content.length !== message.content.length)
        content.push({ type: "text", text: noScreenshot });
      return { ...message, content };
    });
    return {
      ...super.payload(textOnly, dialogue),
      // Nemotron reasoning models can spend the whole budget thinking.
      reasoning_effort: "none",
    };
  }
}
module.exports = { Nvidia, noScreenshot };
