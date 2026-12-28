const ChatCompletions = require("./chat-completions");
const { WhisperGateway } = require("./vercel");
const { routerModels } = require("./providers");

// The catalogue changes rarely; reopening the model list should not
// refetch it. Cached briefly per request function, shared while in
// flight, and a failure is never cached.
const catalogs = new WeakMap();
function catalog(request = fetch) {
  let entry = catalogs.get(request);
  if (!entry || Date.now() - entry.at > 300000) {
    entry = {
      at: Date.now(),
      promise: (async () => {
        const response = await request("https://openrouter.ai/api/v1/models", {
          signal: AbortSignal.timeout(8000),
          redirect: "error",
        });
        if (!response.ok) throw Error("OpenRouter model list unavailable.");
        return routerModels((await response.json()).data);
      })(),
    };
    catalogs.set(request, entry);
    entry.promise.catch(() => {
      if (catalogs.get(request) === entry) catalogs.delete(request);
    });
  }
  return entry.promise;
}

// Short answers matter more than long thinking for one click at a time.
const quick = (model) =>
  ["google/gemini-3.5-flash", "google/gemini-4-neon"].includes(model) ||
  model.startsWith("openai/gpt-6")
    ? { reasoning: { effort: "low" } }
    : {};

class OpenRouter extends ChatCompletions {
  static stream = true;
  static label = "OpenRouter";
  static endpoint = "https://openrouter.ai/api/v1/chat/completions";
  static headers = { "X-Title": "Paraglide" };
  static rate = 24000;
  options() {
    return quick(this.model);
  }
  async voiceReady() {
    if (!this.audioEnabled)
      throw Error("Choose an OpenRouter model with audio input in Settings.");
  }
}
// The same service, with speech turned into text on this computer. It works
// with every model that can see the screen, not only those that hear audio.
class OpenRouterText extends WhisperGateway {
  static stream = true;
  static label = OpenRouter.label;
  static endpoint = OpenRouter.endpoint;
  static headers = OpenRouter.headers;
  options() {
    return quick(this.model);
  }
}
module.exports = { OpenRouter, OpenRouterText, catalog };
