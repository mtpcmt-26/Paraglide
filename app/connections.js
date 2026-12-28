const { serviceName } = require("./ai");
const { googleLocationError } = require("./trouble");
const { wholeMessage } = require("./chat-stream");
const {
  normalizeBaseUrl,
  chatCompletionsPath,
  isLoopback,
  isPrivateHost,
} = require("./gateway-url");

// Prove that a key works before replacing the connection someone already has.
// These reads cost nothing and carry no voice, screen or request.
const checks = {
  openai: (model) => ["https://api.openai.com/v1/models/" + model],
  gemini: (model) => [
    "https://generativelanguage.googleapis.com/v1beta/models/" + model,
    "x-goog-api-key",
  ],
  openrouter: () => ["https://openrouter.ai/api/v1/key"],
  vercel: () => ["https://ai-gateway.vercel.sh/v1/credits"],
  deepseek: () => ["https://api.deepseek.com/models"],
  nvidia: () => ["https://integrate.api.nvidia.com/v1/models"],
};
checks.api = checks.openai;
checks.google = checks.gemini;
checks.routerlive = checks.openrouter;

class Refused extends Error {
  constructor(text, values) {
    super(text.replace(/\{(\w+)\}/g, (match, name) => values?.[name] ?? match));
    Object.assign(this, { text, values });
  }
}
class Unusable extends Error {}
// A Google 400 can mean the service is unavailable in this location.
// Read only a small error envelope, within the existing key-check deadline.
async function googleRejection(body, signal) {
  if (!body?.getReader) return;
  const reader = body.getReader();
  const cancel = () => reader.cancel().catch(() => {});
  signal.addEventListener("abort", cancel, { once: true });
  try {
    const bytes = Buffer.alloc(4096);
    let size = 0;
    while (!signal.aborted) {
      const { done, value } = await reader.read();
      if (signal.aborted) return;
      if (done) {
        const result = JSON.parse(bytes.toString("utf8", 0, size));
        return googleLocationError(result?.error?.message);
      }
      if (size + value.byteLength > bytes.length) return;
      bytes.set(value, size);
      size += value.byteLength;
    }
  } catch {
    // A malformed or interrupted reply is still a refusal.
  } finally {
    signal.removeEventListener("abort", cancel);
    reader.releaseLock();
  }
}
async function checkKey(id, model, key, request = fetch) {
  const service = serviceName(id);
  const values = { service };
  // Sending an empty key would come back as a 401 and read as "wrong
  // key" when nothing is set at all.
  if (typeof key !== "string" || !key.trim())
    throw new Refused("No key is set for {service} yet.", values);
  key = key.trim();
  // TrustedRouter lists its models to anyone, so only a real request can tell.
  const [url, header] = checks[id]?.(encodeURIComponent(model)) || [
    "https://api.trustedrouter.com/v1/chat/completions",
  ];
  const init = checks[id]
    ? {}
    : {
        method: "POST",
        body: JSON.stringify({
          model,
          max_tokens: 1,
          messages: [{ role: "user", content: "Hi" }],
        }),
      };
  const signal = AbortSignal.timeout(10000);
  const response = await request(url, {
    ...init,
    headers: {
      ...(header ? { [header]: key } : { Authorization: "Bearer " + key }),
      ...(init.body ? { "Content-Type": "application/json" } : {}),
    },
    redirect: "error",
    signal,
  }).catch(() => {
    throw new Refused(
      "Couldn’t reach {service}. Check your internet connection, then try again.",
      values,
    );
  });
  const { status } = response;
  const location =
    header === "x-goog-api-key" &&
    status === 400 &&
    (await googleRejection(response.body, signal));
  response.body?.cancel().catch(() => {});
  if (location) throw new Refused(location);
  // Name the actual cause: a 403 is usually model/plan permission, a
  // 429 is a rate limit, and a 404 on a key-only check says nothing
  // about the model. The status code is safe to show; the body, which
  // can quote the key back, is never read into a message.
  if (status === 401 || (header && (status === 400 || status === 403)))
    throw new Refused(
      "{service} didn’t accept this key (HTTP {status}). Copy the whole key and try again.",
      { ...values, status },
    );
  if (status === 403)
    throw new Refused(
      "{service} refused this key for that model or plan (HTTP 403). Check the key’s permissions or choose another model.",
      values,
    );
  if (status === 404)
    throw new Refused(
      // Only the OpenAI/Google checks name a model in the URL; the
      // others check the key alone, so their 404 is not about a model.
      id === "openai" || id === "api" || header
        ? "This key can’t use that model (HTTP 404). Choose another one."
        : "{service} didn’t accept the request (HTTP 404). The key check itself was not found, so this says nothing about the model.",
      values,
    );
  if (status === 402)
    throw new Refused(
      "{service} accepted the key, but the account is out of credit (HTTP 402).",
      values,
    );
  if (status === 429)
    throw new Refused(
      "{service} accepted the key, but the account is over its rate limit (HTTP 429). Wait a little and try again.",
      values,
    );
  if (status >= 500)
    throw new Refused(
      "{service} isn’t answering (HTTP {status}). Try again soon.",
      { ...values, status },
    );
  if (!(status >= 200 && status < 300))
    throw new Refused(
      "{service} didn’t accept the request (HTTP {status}). Check your access or try again.",
      { ...values, status },
    );
}

// Red on the left, blue on the right. Only a model that sees can say so.
const testPicture =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAEAAAAAgCAIAAAAt/+nTAAAAO0lEQVR42u3PMQ0AAAgDMKRMCv5VIAUNHHxNaqA1yav0vCoBAQEBAQEBAQEBAQEBAQEBAQEBAQEBgasFzfqAiJsnL68AAAAASUVORK5CYII=";
const likelySighted = (id) =>
  /vl|vision|llava|gemma|pixtral|mini-?cpm|gpt-|claude|gemini|moondream|internvl|glm.*v|llama-?4|qwen3\.5|omni/i.test(
    id,
  );
const unlikely = (id) =>
  /embed|whisper|tts|rerank|moderation|dall-e|speech|guard/i.test(id);

const modelId = /^[^\p{Cc}]{1,256}$/u;
// The server can’t test a model right now. That says nothing about the model.
class Busy extends Refused {}

async function serverRequest(root, path, key, request, data, ms = 8000) {
  const response = await request(root + path, {
    ...(data ? { method: "POST", body: JSON.stringify(data) } : {}),
    headers: {
      ...(key ? { Authorization: "Bearer " + key } : {}),
      ...(data ? { "Content-Type": "application/json" } : {}),
    },
    redirect: "error",
    signal: AbortSignal.timeout(ms),
  });
  if (response.status === 401 || response.status === 403)
    throw new Refused(
      "This server needs a key, or didn’t accept the one you entered.",
    );
  // Not 500. Some servers answer that when a model can’t take pictures.
  const limit = response.status === 402 || response.status === 429;
  if (data && (limit || response.status > 501))
    throw new Busy(
      key && limit
        ? "{service} accepted the key, but the account is out of credit or over its limit."
        : "{service} isn’t answering. Try again soon.",
      { service: new URL(root).hostname },
    );
  if (!response.ok)
    throw Object.assign(Error("The server returned " + response.status), {
      status: response.status,
    });
  return response.json().catch(() => {
    throw new Unusable();
  });
}
async function look(root, model, key, request) {
  const ask = (limit) =>
    serverRequest(
      root,
      chatCompletionsPath(root),
      key,
      request,
      {
        model,
        ...limit,
        messages: [
          {
            role: "user",
            content: [
              {
                type: "text",
                text: "This picture has two colors side by side. Name the color on the left, then the color on the right. Answer with two words.",
              },
              { type: "image_url", image_url: { url: testPicture } },
            ],
          },
        ],
      },
      60000,
    );
  // Newer OpenAI and Azure models refuse this way of limiting a reply.
  let limited = true;
  let reply = await ask({ max_tokens: 300 }).catch((error) => {
    if (error.status !== 400) throw error;
    limited = false;
    return ask();
  });
  // A model that thinks before it answers may need more room than that.
  if (limited && reply?.choices?.[0]?.finish_reason === "length")
    reply = await ask({ max_tokens: 4000 });
  const text = answer(reply);
  return /red\b[\s\S]*\bblue/i.test(text);
}
// The same rules as for a real request. Anything else would fail later, after
// replacing a connection that worked.
function answer(reply) {
  let message;
  try {
    message = wholeMessage(reply);
  } catch {}
  const text = message?.content;
  if (typeof text !== "string" || !text.trim() || message.tool_calls?.length)
    throw new Unusable();
  return text;
}
function localServer(root) {
  const { hostname } = new URL(root);
  return isLoopback(hostname) || isPrivateHost(hostname);
}

// Find out what a server has and which models can see.
// Azure lists its base models, not the names people gave their own copies, so
// a typed name is tested by itself.
async function inspectServer(address, key, request = fetch, name = "") {
  const root = normalizeBaseUrl(address);
  const open = root.startsWith("http:") && !isLoopback(new URL(root).hostname);
  if (name) {
    if (typeof name !== "string" || !modelId.test(name.trim()))
      throw new Refused("That model name can’t be used.");
    const id = name.trim();
    try {
      const passed = await look(root, id, key, request);
      return {
        root,
        open,
        models: [{ id, sees: passed || null, named: true }],
      };
    } catch (error) {
      if (error instanceof Refused) throw error;
      throw new Refused(
        error instanceof Unusable || error.status === 500
          ? "“{name}” didn’t give a usable answer. Check the name, or try another model."
          : error.status
            ? "The server didn’t accept “{name}”. Check the name."
            : "No answer from this address.",
        { name: id },
      );
    }
  }
  const listPath = chatCompletionsPath(root).replace(
    "/chat/completions",
    "/models",
  );
  const list = await serverRequest(root, listPath, key, request).catch(
    (error) => {
      if (error instanceof Refused) throw error;
      // A server can reject the list request but still accept a named model.
      if ([400, 404, 405, 422, 501].includes(error.status)) return {};
      throw new Refused("No answer from this address.");
    },
  );
  const deferred = localServer(root);
  const listed = (Array.isArray(list?.data) ? list.data : [])
    .map((m) => m?.id)
    .filter((id) => typeof id === "string" && modelId.test(id))
    // Testing a name trims it. Never test a different ID from the selection.
    .filter((id) => !deferred || id === id.trim())
    .filter((id) => !unlikely(id));
  const ids = [...new Set(listed)];
  if (!ids.length)
    throw new Refused(
      "This server didn’t list any models. Load one, or type its name.",
    );
  ids.sort((a, b) => Number(likelySighted(b)) - Number(likelySighted(a)));
  // A completion can load gigabytes of weights and displace the running
  // model. Let people choose from the catalogue before asking for a picture.
  if (deferred)
    return {
      root,
      open,
      deferred,
      models: ids.slice(0, 200).map((id) => ({ id, sees: null })),
    };
  // A hosted catalogue can have hundreds. Test a few and leave the rest open.
  const test = ids.slice(0, 4);
  const models = [];
  const refused = [];
  for (const id of test) {
    const result = await look(root, id, key, request).then(
      (sees) => ({ sees }),
      (error) => {
        // Setup tests this one again before it replaces a connection.
        if (error instanceof Busy) return { sees: null, busy: true };
        if (error instanceof Refused) refused.push(error);
        return { sees: false };
      },
    );
    models.push({ id, ...result });
  }
  // One model can need another plan. If all of them refuse, it's the key.
  if (refused.length === test.length) throw refused[0];
  for (const id of ids.slice(4, 200)) models.push({ id, sees: null });
  models.sort(
    (a, b) =>
      Number(b.sees ?? 0.5) - Number(a.sees ?? 0.5) || a.id.localeCompare(b.id),
  );
  return { root, models, open };
}
module.exports = { checkKey, inspectServer, localServer, Refused, testPicture };
