const test = require("node:test");
const assert = require("node:assert/strict");
const { EventEmitter } = require("node:events");
const hermes = require("../app/agent/hermes");

// A stand-in for child_process.spawn: the script drives the fake
// child's streams and exit the way the real hermes would. The script
// runs a microtask later, because the real handlers attach only after
// spawnFn returns — a synchronous emit would be lost. kill() behaves
// like the real one — it ends the child with a close event.
function fakeSpawn(script) {
  const spawned = [];
  const spawnFn = (command, args, options) => {
    const child = new EventEmitter();
    child.stdout = new EventEmitter();
    child.stderr = new EventEmitter();
    child.killCount = 0;
    child.kill = () => {
      child.killCount += 1;
      queueMicrotask(() => child.emit("close", null));
    };
    spawned.push({ command, args, options, child });
    if (script) queueMicrotask(() => script(child, spawned.length - 1));
    return child;
  };
  return { spawnFn, spawned };
}

const emitLines = (child, lines) =>
  child.stdout.emit(
    "data",
    lines.map((line) => JSON.stringify(line)).join("\n") + "\n",
  );
const init = (sessionId) => ({
  type: "system",
  subtype: "init",
  session_id: sessionId,
  model: "some-model",
});
const result = (over = {}) => ({
  type: "result",
  exit_code: 0,
  text: "the answer",
  session_id: "sid-1",
  ...over,
});

test("the endpoint map covers cloud providers, custom gateways and Ollama", () => {
  assert.equal(hermes.endpoint("openai"), "https://api.openai.com/v1");
  assert.equal(hermes.endpoint("openrouter"), "https://openrouter.ai/api/v1");
  assert.equal(
    hermes.endpoint("google"),
    "https://generativelanguage.googleapis.com/v1beta/openai",
  );
  assert.equal(hermes.endpoint("gemini"), hermes.endpoint("google"));
  assert.equal(
    hermes.endpoint("nvidia"),
    "https://integrate.api.nvidia.com/v1",
  );
  assert.equal(hermes.endpoint("deepseek"), "https://api.deepseek.com/v1");
  assert.equal(hermes.endpoint("vercel"), "https://ai-gateway.vercel.sh/v1");
  assert.equal(
    hermes.endpoint("trustedrouter"),
    "https://api.trustedrouter.com/v1",
  );
  assert.equal(
    hermes.endpoint("custom", { customBaseUrl: "https://gw.example/v1" }),
    "https://gw.example/v1",
  );
  // Local Ollama resolves its port from the environment; main.js
  // supplies the placeholder key.
  assert.equal(hermes.endpoint("ollama"), "http://127.0.0.1:11434/v1");
  assert.equal(hermes.endpoint("custom", {}), null);
  for (const mode of [
    "here",
    "studio",
    "minicpm",
    "chatgpt",
    "api",
    "routerlive",
    "unknown",
  ])
    assert.equal(hermes.endpoint(mode), null);
});

test("the Ollama endpoint follows OPENSKY_OLLAMA_PORT like every other local client", () => {
  const saved = process.env.OPENSKY_OLLAMA_PORT;
  process.env.OPENSKY_OLLAMA_PORT = "9999";
  try {
    assert.equal(hermes.endpoint("ollama"), "http://127.0.0.1:9999/v1");
  } finally {
    if (saved === undefined) delete process.env.OPENSKY_OLLAMA_PORT;
    else process.env.OPENSKY_OLLAMA_PORT = saved;
  }
});

test("ask hands endpoint, model and key to hermes, and never the key on argv", async () => {
  const { spawnFn, spawned } = fakeSpawn((child) => {
    emitLines(child, [init("sid-1"), result({ text: "hello" })]);
    child.emit("close", 0);
  });
  const turn = hermes.ask({
    baseUrl: "https://api.openai.com/v1",
    model: "gpt-5.2",
    key: "sk-secret",
    prompt: "hi",
    spawnFn,
    env: {},
  });
  const outcome = await turn.promise;
  assert.equal(outcome.text, "hello");
  assert.equal(outcome.sessionId, "sid-1");
  const [{ command, args, options }] = spawned;
  assert.equal(command, "hermes");
  assert.deepEqual(args, [
    "chat",
    "-q",
    "hi",
    "--format",
    "stream-json",
    "--model",
    "gpt-5.2",
    "--base-url",
    "https://api.openai.com/v1",
  ]);
  assert.ok(!args.includes("sk-secret"));
  assert.equal(options.env.OPENAI_API_KEY, "sk-secret");
  assert.equal(options.env.OPENAI_BASE_URL, "https://api.openai.com/v1");
  assert.equal(options.env.OPENROUTER_API_KEY, undefined);
});

test("openrouter gets the provider flag and its own key variable", async () => {
  const { spawnFn, spawned } = fakeSpawn((child) => {
    emitLines(child, [init("sid-1"), result()]);
    child.emit("close", 0);
  });
  await hermes.ask({
    baseUrl: "https://openrouter.ai/api/v1",
    key: "or-key",
    prompt: "hi",
    spawnFn,
    env: {},
  }).promise;
  const [{ args, options }] = spawned;
  assert.ok(args.includes("--provider"));
  assert.equal(args[args.indexOf("--provider") + 1], "openrouter");
  assert.equal(options.env.OPENROUTER_API_KEY, "or-key");
  assert.equal(options.env.OPENAI_API_KEY, "or-key");
});

test("stream-json lines parse in order, malformed ones are skipped, text is cumulative", async () => {
  const seen = [];
  const tools = [];
  const { spawnFn } = fakeSpawn((child) => {
    child.stdout.emit(
      "data",
      'not json at all\n{"type":"text","text":"Hel"}\n{"type":"te' +
        // second text event split across writes, like a real pipe
        'xt","text":"lo"}\n{"type":"tool_use","name":"web_search"}\n',
    );
    emitLines(child, [result({ text: undefined })]);
    child.emit("close", 0);
  });
  const turn = hermes.ask({
    baseUrl: "https://api.openai.com/v1",
    key: "k",
    prompt: "hi",
    onText: (text) => seen.push(text),
    onTool: (name) => tools.push(name),
    spawnFn,
    env: {},
  });
  const outcome = await turn.promise;
  assert.deepEqual(seen, ["Hel", "Hello"]);
  assert.deepEqual(tools, ["web_search"]);
  // A result without its own text falls back to what streamed.
  assert.equal(outcome.text, "Hello");
});

test("a close without a result fails with the stderr tail, or the exit code", async () => {
  const boom = fakeSpawn((child) => {
    child.stderr.emit("data", "hermes: credentials or agent init failed\n");
    child.emit("close", 1);
  });
  await assert.rejects(
    hermes.ask({
      baseUrl: "https://api.openai.com/v1",
      key: "k",
      prompt: "hi",
      spawnFn: boom.spawnFn,
      env: {},
    }).promise,
    /credentials or agent init failed/,
  );
  const silent = fakeSpawn((child) => child.emit("close", 7));
  await assert.rejects(
    hermes.ask({
      baseUrl: "https://api.openai.com/v1",
      key: "k",
      prompt: "hi",
      spawnFn: silent.spawnFn,
      env: {},
    }).promise,
    /hermes exited with code 7/,
  );
  const errored = fakeSpawn((child) => {
    emitLines(child, [result({ error: "credentials or agent init failed" })]);
    child.emit("close", 1);
  });
  await assert.rejects(
    hermes.ask({
      baseUrl: "https://api.openai.com/v1",
      key: "k",
      prompt: "hi",
      spawnFn: errored.spawnFn,
      env: {},
    }).promise,
    /credentials or agent init failed/,
  );
});

test("a resume carries no preamble; a failed resume retries once, fresh, with it", async () => {
  const healthy = fakeSpawn((child) => {
    emitLines(child, [init("sid-2"), result({ session_id: "sid-2" })]);
    child.emit("close", 0);
  });
  const resumed = hermes.ask({
    baseUrl: "https://api.openai.com/v1",
    key: "k",
    prompt: "hi",
    preamble: "PRE",
    sessionId: "sid-1",
    spawnFn: healthy.spawnFn,
    env: {},
  });
  await resumed.promise;
  const [first] = healthy.spawned;
  assert.ok(first.args.includes("--resume"));
  assert.equal(first.args[first.args.indexOf("--resume") + 1], "sid-1");
  assert.equal(first.args[2], "hi"); // the session already carries the preamble

  const stale = fakeSpawn((child, index) => {
    if (index === 0) {
      child.stderr.emit("data", "unknown session\n");
      child.emit("close", 1);
    } else {
      emitLines(child, [init("sid-3"), result({ session_id: "sid-3" })]);
      child.emit("close", 0);
    }
  });
  const recovered = hermes.ask({
    baseUrl: "https://api.openai.com/v1",
    key: "k",
    prompt: "hi",
    preamble: "PRE",
    sessionId: "sid-1",
    spawnFn: stale.spawnFn,
    env: {},
  });
  const outcome = await recovered.promise;
  assert.equal(outcome.sessionId, "sid-3");
  assert.equal(stale.spawned.length, 2);
  assert.equal(stale.spawned[1].args[2], "PRE\n\nhi");
  assert.ok(!stale.spawned[1].args.includes("--resume"));
});

test("kill cancels at once, kills the child, and never retries", async () => {
  const { spawnFn, spawned } = fakeSpawn(() => {});
  const turn = hermes.ask({
    baseUrl: "https://api.openai.com/v1",
    key: "k",
    prompt: "hi",
    sessionId: "sid-1",
    spawnFn,
    env: {},
  });
  turn.kill();
  turn.kill(); // a second kill is a no-op, not a crash
  await assert.rejects(turn.promise, /Cancelled/);
  assert.equal(spawned.length, 1);
  assert.equal(spawned[0].child.killCount, 1);
});

test("the installed check treats a missing or broken hermes as false", async () => {
  const ok = fakeSpawn((child) => child.emit("close", 0));
  assert.equal(await hermes.probe(ok.spawnFn, 50), true);
  const bad = fakeSpawn((child) => child.emit("close", 1));
  assert.equal(await hermes.probe(bad.spawnFn, 50), false);
  const missing = fakeSpawn((child) =>
    child.emit("error", Object.assign(new Error("spawn ENOENT"), {})),
  );
  assert.equal(await hermes.probe(missing.spawnFn, 50), false);
  const hangs = fakeSpawn(() => {});
  assert.equal(await hermes.probe(hangs.spawnFn, 20), false);
  assert.equal(hangs.spawned[0].child.killCount, 1);
  assert.equal(
    await hermes.probe(() => {
      throw new Error("cannot spawn");
    }, 50),
    false,
  );
});

// The setup install path takes `run` (a promisified execFile) so these
// tests can drive it without git, uv, or a network.
function fakeRun(script) {
  const calls = [];
  const run = async (command, args, options) => {
    calls.push({ command, args, options });
    return script(command, args, calls.length - 1);
  };
  return { run, calls };
}
const shim = (bin) =>
  require("node:path").join(
    bin,
    process.platform === "win32" ? "hermes.exe" : "hermes",
  );

test("install checks both tools, installs editable on 3.14, and verifies the shim by absolute path", async () => {
  const stages = [];
  const { run, calls } = fakeRun((command, args) => {
    if (command === "git") return { stdout: "git version 2.51" };
    if (command === "uv" && args[0] === "tool" && args[1] === "dir")
      return { stdout: "/uv/bin\n" };
    if (command === "uv" && args[0] === "tool") return { stdout: "" };
    if (command === "uv") return { stdout: "uv 0.9" };
    return { stdout: "hermes, version 1.0.6\n" };
  });
  const result = await hermes.install({
    dir: "/home/dev/hermes-agent",
    run,
    onStage: (stage) => stages.push(stage),
  });
  assert.deepEqual(stages, ["download", "install", "check"]);
  assert.deepEqual(
    calls.map((call) => call.command),
    ["git", "uv", "git", "uv", "uv", shim("/uv/bin")],
  );
  assert.deepEqual(calls[2].args, [
    "-C",
    "/home/dev/hermes-agent",
    "pull",
    "--ff-only",
  ]);
  assert.deepEqual(calls[3].args, [
    "tool",
    "install",
    "-e",
    "/home/dev/hermes-agent",
    "--python",
    "3.14",
  ]);
  assert.deepEqual(calls[4].args, ["tool", "dir", "--bin"]);
  assert.deepEqual(calls[5].args, ["--version"]);
  assert.deepEqual(result, {
    dir: "/home/dev/hermes-agent",
    version: "hermes, version 1.0.6",
    bin: "/uv/bin",
  });
  // The 15-minute ceiling keeps a slow first install from hanging setup.
  assert.equal(calls[3].options.timeout, 900000);
});

test("install falls back to a fresh clone when the pull fails", async () => {
  const { run, calls } = fakeRun((command, args) => {
    if (command === "git" && args[0] === "-C")
      throw Object.assign(new Error("diverged"), { code: 128 });
    if (command === "git") return { stdout: "git version 2.51" };
    if (command === "uv" && args[0] === "tool" && args[1] === "dir")
      return { stdout: "/uv/bin\n" };
    if (command === "uv") return { stdout: "ok" };
    return { stdout: "hermes, version 1.0.6\n" };
  });
  const result = await hermes.install({ dir: "/d", run });
  assert.deepEqual(
    calls.map((call) => [call.command, call.args[0]]),
    [
      ["git", "--version"],
      ["uv", "--version"],
      ["git", "-C"],
      ["git", "clone"],
      ["uv", "tool"],
      ["uv", "tool"],
      [shim("/uv/bin"), "--version"],
    ],
  );
  assert.deepEqual(calls[3].args, ["clone", hermes.REPO, "/d"]);
  assert.equal(result.version, "hermes, version 1.0.6");
});

test("install names the missing tool when git or uv is not on the PATH", async () => {
  const noGit = fakeRun(() => {
    throw Object.assign(new Error("spawn git ENOENT"), { code: "ENOENT" });
  });
  await assert.rejects(
    hermes.install({ dir: "/d", run: noGit.run }),
    /Git isn’t installed/,
  );
  const noUv = fakeRun((command) => {
    if (command === "git") return { stdout: "git version 2.51" };
    throw Object.assign(new Error("spawn uv ENOENT"), { code: "ENOENT" });
  });
  await assert.rejects(
    hermes.install({ dir: "/d", run: noUv.run }),
    /uv isn’t installed/,
  );
});

test("install keeps the tail of a real failure instead of the command noise", async () => {
  const broke = fakeRun((command, args) => {
    if (command === "git") return { stdout: "git version 2.51" };
    if (command === "uv" && args[0] === "tool" && args[1] === "dir")
      return { stdout: "/uv/bin\n" };
    throw Object.assign(new Error("uv failed"), {
      stderr: "  × no distribution found for hermes-agent",
    });
  });
  await assert.rejects(
    hermes.install({ dir: "/d", run: broke.run }),
    /no distribution found for hermes-agent/,
  );
});
