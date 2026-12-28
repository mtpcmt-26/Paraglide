const test = require("node:test");
const assert = require("node:assert/strict");
const {
  providerEnvNames,
  cleanValue,
  parseRegistryEnvironment,
  readWindowsUserEnvironment,
  createProviderEnvironment,
} = require("../app/provider-env");
const { variables, takeProviderEnvironment } = require("../app/providers");
const { checkKey } = require("../app/connections");
const { verifyOllama, discover } = require("../app/local-services");
const { catalog } = require("../app/openrouter");
const LocalVision = require("../app/local-vision");

test("the registry allowlist covers every provider variable", () => {
  for (const name of Object.values(variables))
    assert(providerEnvNames.includes(name), name);
});

test("registry output is parsed allowlist-only, case-insensitively", () => {
  const text = [
    "",
    "HKEY_CURRENT_USER\\Environment",
    "    Path    REG_EXPAND_SZ    C:\\Users\\x\\bin;%SystemRoot%\\System32",
    "    nvidia_api_key    REG_SZ    nvapi-synthetic  ",
    '    OPENROUTER_API_KEY    REG_SZ    "sk-or-synthetic"',
    "    SOME_OTHER_SECRET    REG_SZ    must-not-be-kept",
    "    GEMINI_API_KEY    REG_SZ    ",
    "    OPENSKY_MODEL    REG_EXPAND_SZ    %PARAGLIDE_TEST_MODEL%",
    "",
  ].join("\r\n");
  const found = parseRegistryEnvironment(text, providerEnvNames, {
    PARAGLIDE_TEST_MODEL: "model-x",
  });
  assert.deepEqual(
    { ...found },
    {
      NVIDIA_API_KEY: "nvapi-synthetic",
      OPENROUTER_API_KEY: "sk-or-synthetic",
      OPENSKY_MODEL: "model-x",
    },
  );
  assert(!JSON.stringify(found).includes("must-not-be-kept"));
});

test("only Windows reads the registry, and a failed read is unknown", async () => {
  let ran = false;
  const run = (file, args, options, done) => {
    ran = true;
    assert.match(file, /reg\.exe$/);
    assert.deepEqual(args, ["query", "HKCU\\Environment"]);
    done(Error("nope"), "");
  };
  assert.equal(
    await readWindowsUserEnvironment({ platform: "linux", run }),
    null,
  );
  assert.equal(ran, false);
  assert.equal(
    await readWindowsUserEnvironment({
      platform: "win32",
      env: { SystemRoot: "C:\\Windows" },
      run,
    }),
    null,
  );
});

test("a key set after launch is adopted, rotated and removed on refresh", async () => {
  const values = Object.create(null);
  let registry = {};
  const environment = createProviderEnvironment(values, {
    read: async () => registry,
    ttlMs: 0,
  });
  // Electron launched before setx: nothing detected.
  assert.deepEqual(await environment.refresh({ force: true }), []);
  registry = { NVIDIA_API_KEY: "nvapi-one", OPENROUTER_API_KEY: "sk-or-one" };
  assert.deepEqual((await environment.refresh({ force: true })).sort(), [
    "NVIDIA_API_KEY",
    "OPENROUTER_API_KEY",
  ]);
  assert.equal(values.NVIDIA_API_KEY, "nvapi-one");
  assert.equal(environment.source("NVIDIA_API_KEY"), "registry");
  // Rotation and removal via setx are reflected too.
  registry = { NVIDIA_API_KEY: "nvapi-two" };
  await environment.refresh({ force: true });
  assert.equal(values.NVIDIA_API_KEY, "nvapi-two");
  assert.equal(values.OPENROUTER_API_KEY, undefined);
});

test("an explicit launch value wins, an inherited one follows rotation", async () => {
  const values = { NVIDIA_API_KEY: "explicit", OPENROUTER_API_KEY: "same" };
  let registry = { NVIDIA_API_KEY: "registry", OPENROUTER_API_KEY: "same" };
  const environment = createProviderEnvironment(values, {
    read: async () => registry,
    ttlMs: 0,
  });
  await environment.refresh({ force: true });
  assert.equal(values.NVIDIA_API_KEY, "explicit");
  assert.equal(environment.source("OPENROUTER_API_KEY"), "registry");
  registry = { NVIDIA_API_KEY: "registry", OPENROUTER_API_KEY: "rotated" };
  await environment.refresh({ force: true });
  assert.equal(values.NVIDIA_API_KEY, "explicit");
  assert.equal(values.OPENROUTER_API_KEY, "rotated");
  // A failed registry read never clears working keys.
  const failing = createProviderEnvironment(values, {
    read: async () => null,
    ttlMs: 0,
  });
  assert.deepEqual(await failing.refresh({ force: true }), []);
  assert.equal(values.OPENROUTER_API_KEY, "rotated");
});

test("launch environment pickup trims values and ignores case", () => {
  const env = {
    nvidia_api_key: "  nvapi-synthetic\n",
    OPENROUTER_API_KEY: '"sk-or-synthetic"',
    GEMINI_API_KEY: "   ",
    PATH: "path",
  };
  const settings = takeProviderEnvironment(env);
  assert.equal(settings.NVIDIA_API_KEY, "nvapi-synthetic");
  assert.equal(settings.OPENROUTER_API_KEY, "sk-or-synthetic");
  assert.equal(settings.GEMINI_API_KEY, undefined);
  assert.equal(cleanValue(" 'x' "), "x");
});

test("key checks name the real cause and never send an empty key", async () => {
  let sent = 0;
  await assert.rejects(
    checkKey("nvidia", "m", "  ", async () => {
      sent++;
    }),
    /No key is set for NVIDIA yet/,
  );
  assert.equal(sent, 0);
  const answer = (status) => async () => new Response("", { status });
  await assert.rejects(checkKey("nvidia", "m", "k", answer(401)), (error) =>
    /didn’t accept this key \(HTTP 401\)/.test(error.message),
  );
  await assert.rejects(checkKey("nvidia", "m", "k", answer(403)), (error) =>
    /refused this key for that model or plan \(HTTP 403\)/.test(error.message),
  );
  await assert.rejects(checkKey("openrouter", "m", "k", answer(404)), (error) =>
    /says nothing about the model/.test(error.message),
  );
  await assert.rejects(checkKey("openai", "m", "k", answer(404)), (error) =>
    /can’t use that model \(HTTP 404\)/.test(error.message),
  );
  await assert.rejects(checkKey("openrouter", "m", "k", answer(402)), (error) =>
    /out of credit \(HTTP 402\)/.test(error.message),
  );
  await assert.rejects(checkKey("openrouter", "m", "k", answer(429)), (error) =>
    /rate limit \(HTTP 429\)/.test(error.message),
  );
});

test("Ollama verification is cached briefly, failures are not", async () => {
  let shows = 0;
  let vision = true;
  const request = async () => {
    shows++;
    return {
      ok: true,
      json: async () => ({
        capabilities: vision ? ["vision"] : ["completion"],
      }),
    };
  };
  await verifyOllama("qwen3-vl:2b", request);
  await verifyOllama("qwen3-vl:2b", request);
  assert.equal(shows, 1);
  vision = false;
  await assert.rejects(verifyOllama("qwen3-vl:4b", request), /vision support/);
  vision = true;
  await verifyOllama("qwen3-vl:4b", request);
  assert.equal(shows, 3);
});

test("concurrent discovery shares one probe", async () => {
  let tags = 0;
  const request = async () => {
    tags++;
    await new Promise((resolve) => setTimeout(resolve, 10));
    return {
      ok: true,
      json: async () => ({ models: [{ name: "qwen3-vl:2b" }] }),
    };
  };
  const [a, b] = await Promise.all([
    discover("ollama", request, false),
    discover("ollama", request, false),
  ]);
  assert.equal(tags, 1);
  assert.deepEqual(a.models, b.models);
});

test("the OpenRouter catalogue is cached and failures are not", async () => {
  let calls = 0;
  const request = async () => {
    calls++;
    if (calls === 1) return { ok: false, json: async () => ({}) };
    return {
      ok: true,
      json: async () => ({
        data: [
          {
            id: "openrouter/free",
            architecture: { input_modalities: ["text", "image"] },
            supported_parameters: ["tools"],
          },
        ],
      }),
    };
  };
  await assert.rejects(catalog(request), /unavailable/);
  assert.equal((await catalog(request)).length, 1);
  assert.equal((await catalog(request)).length, 1);
  assert.equal(calls, 2);
});

test("a large model warms once across concurrent turns, frames are cached", async () => {
  let generates = 0;
  const client = new LocalVision(
    null,
    {
      provider: "ollama",
      model: "huihui_ai/Qwen4-abliterated:35b-a3b-UD-Q4_K_M",
      preferences: "",
      arm() {},
      cancel() {},
      status() {},
      act: async () => {},
      done() {},
      error() {},
    },
    async (url) => {
      if (url.endsWith("/api/generate")) {
        generates++;
        await new Promise((resolve) => setTimeout(resolve, 10));
      }
      return { ok: true, json: async () => ({ done: true }) };
    },
  );
  const signal = new AbortController().signal;
  await Promise.all([
    client.warm(client.model, signal),
    client.warm(client.model, signal),
  ]);
  await client.warm(client.model, signal);
  assert.equal(generates, 1);

  let shrinks = 0;
  client.smaller = (frame, edge, quality) => {
    shrinks++;
    return `data:image/jpeg;base64,${edge}-${quality}`;
  };
  const frame = "data:image/jpeg;base64,AAAA";
  assert.equal(client.sized(frame), client.sized(frame));
  assert.equal(shrinks, 1);
  client.pace.slow = true;
  client.sized(frame);
  assert.equal(shrinks, 2, "a slower tier re-encodes at the new size");
});
