// The Hermes agent (https://github.com/NousResearch/hermes-agent, MIT)
// as the engine under Paraglide's agent: one
// `hermes chat -q <prompt> --format stream-json` subprocess per turn
// (chat owns -q/--resume/--base-url; a bare `hermes -q` is not a
// command), resumed by session id so the agent keeps its memory.
// Keys travel through the child environment, never through argv.
// Pure logic; the UI and the fallback decision stay in main.js.
const { spawn, execFile } = require("node:child_process");
const { promisify } = require("node:util");
const path = require("node:path");
const { endpoint: localEndpoint } = require("../local-services");
const exec = promisify(execFile);

// Endpoints Hermes can reach, each a root that already includes
// /v1 because Hermes appends /chat/completions itself. The local modes
// (here, studio, minicpm), the realtime clients (api, routerlive) and
// ChatGPT's OAuth subscription have no key-and-URL pair to hand over
// and stay with the built-in clients; Ollama is resolved in endpoint()
// below because its port is configurable.
const endpoints = {
  openai: "https://api.openai.com/v1",
  google: "https://generativelanguage.googleapis.com/v1beta/openai",
  gemini: "https://generativelanguage.googleapis.com/v1beta/openai",
  nvidia: "https://integrate.api.nvidia.com/v1",
  openrouter: "https://openrouter.ai/api/v1",
  trustedrouter: "https://api.trustedrouter.com/v1",
  vercel: "https://ai-gateway.vercel.sh/v1",
  deepseek: "https://api.deepseek.com/v1",
};

// The root URL for a provider, or null when the built-in client
// handles it. "custom" answers with the saved gateway address. Ollama
// is the local exception: no key (main.js supplies a placeholder), and
// its port follows OPENSKY_OLLAMA_PORT like every other local client.
function endpoint(mode, config = {}) {
  if (mode === "custom")
    return config.customBaseUrl ? String(config.customBaseUrl) : null;
  if (mode === "ollama") return localEndpoint("ollama") + "/v1";
  return endpoints[mode] || null;
}

const onOpenRouter = (url) => {
  try {
    return /(^|\.)openrouter\.ai$/i.test(new URL(url).hostname);
  } catch {
    return false;
  }
};

// True when a `hermes` executable answers on the PATH. Cached so a turn
// never re-probes; reset() clears it after an in-session install updates
// the PATH, so Hermes is seen without restarting the app.
let detected;
function probe(spawnFn = spawn, timeoutMs = 10000) {
  return new Promise((resolve) => {
    let child;
    const timer = setTimeout(() => child?.kill(), timeoutMs);
    try {
      child = spawnFn("hermes", ["--version"], {
        windowsHide: true,
        stdio: "ignore",
      });
    } catch {
      clearTimeout(timer);
      return resolve(false);
    }
    child.on("error", () => {
      clearTimeout(timer);
      resolve(false);
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      resolve(code === 0);
    });
  });
}
function detect() {
  detected ||= probe();
  return detected;
}
// Forget the cached answer so the next detect() probes the PATH again.
function reset() {
  detected = undefined;
}

// One turn of the agent. Resumes `sessionId` when given, so the Hermes
// side keeps the conversation; the preamble rides only on a fresh
// first turn because a resumed session already carries it. Streaming
// text arrives through onText (cumulative), tool names through onTool.
// A resume that fails is retried once, fresh. Returns { promise, kill }.
function ask({
  baseUrl,
  model,
  key,
  prompt,
  preamble = "",
  sessionId = "",
  onText = () => {},
  onTool = () => {},
  spawnFn = spawn,
  env = process.env,
}) {
  const openRouter = onOpenRouter(baseUrl);
  // OPENAI_BASE_URL equal to the target makes OPENAI_API_KEY
  // authoritative for any host (hermes runtime_provider.py), and
  // OPENROUTER_API_KEY wins on the openrouter.ai host.
  const childEnv = { ...env, OPENAI_API_KEY: key, OPENAI_BASE_URL: baseUrl };
  if (openRouter) childEnv.OPENROUTER_API_KEY = key;

  let current;
  let killed = false;
  let cancelTurn;

  const attempt = (resumeId) =>
    new Promise((resolve, reject) => {
      let settled = false;
      const succeed = (value) => {
        if (settled) return;
        settled = true;
        resolve(value);
      };
      const fail = (error) => {
        if (settled) return;
        settled = true;
        reject(error);
      };
      const text = preamble && !resumeId ? `${preamble}\n\n${prompt}` : prompt;
      const args = ["chat", "-q", text, "--format", "stream-json"];
      if (resumeId) args.push("--resume", resumeId);
      if (model) args.push("--model", model);
      if (openRouter) args.push("--provider", "openrouter");
      args.push("--base-url", baseUrl);
      let answer = "";
      let found = "";
      let buffer = "";
      let tail = "";
      try {
        current = spawnFn("hermes", args, {
          windowsHide: true,
          env: childEnv,
          stdio: ["ignore", "pipe", "pipe"],
        });
      } catch (error) {
        return fail(error);
      }
      const line = (chunk) => {
        buffer += chunk;
        let at;
        while ((at = buffer.indexOf("\n")) >= 0) {
          const raw = buffer.slice(0, at);
          buffer = buffer.slice(at + 1);
          if (!raw.trim()) continue;
          let event;
          try {
            event = JSON.parse(raw);
          } catch {
            continue; // a partial or foreign line is not ours to judge
          }
          if (event?.type === "system" && event.subtype === "init") {
            found = event.session_id || found;
          } else if (event?.type === "text") {
            answer += event.text || "";
            onText(answer);
          } else if (event?.type === "tool_use") {
            if (event.name) onTool(String(event.name));
          } else if (event?.type === "result") {
            if (event.error) fail(Error(String(event.error)));
            else
              succeed({
                text: typeof event.text === "string" ? event.text : answer,
                sessionId: event.session_id || found,
              });
          }
        }
      };
      current.stdout?.on("data", line);
      current.stderr?.on("data", (chunk) => {
        tail = (tail + chunk).slice(-2000);
      });
      current.on("error", fail);
      current.on("close", (code) => {
        line(buffer); // a last line without its newline
        if (settled) return;
        fail(
          killed
            ? Error("Cancelled")
            : Error(
                tail.trim().slice(-400) || `hermes exited with code ${code}`,
              ),
        );
      });
    });

  const run = async () => {
    const resumeId = sessionId || undefined;
    try {
      return await attempt(resumeId);
    } catch (error) {
      // A session the CLI no longer knows about fails on resume; one
      // fresh retry, preamble intact, is the whole recovery.
      if (killed || !resumeId) throw error;
      return attempt(undefined);
    }
  };

  const promise = new Promise((resolve, reject) => {
    cancelTurn = reject;
    run().then(resolve, reject);
  });
  // kill() can reject before anyone is listening; that is not a crash.
  promise.catch(() => {});

  function kill() {
    if (killed) return;
    killed = true;
    current?.kill();
    cancelTurn(Error("Cancelled"));
  }

  return { promise, kill };
}

// The install setup offers: git and uv are needed, then the clone is
// refreshed and installed editable (a wheel build is refused without
// HERMES_NIX_BUILD, so -e is the way). Python 3.14 is required — the
// dependencies are pinned to it. Reports stages through onStage;
// returns { dir, version, bin }.
const REPO = "https://github.com/NousResearch/hermes-agent";
async function install({ dir, run = exec, onStage = () => {} } = {}) {
  const tool = async (command, args) => {
    try {
      return (await run(command, args, { timeout: 900000 })).stdout.trim();
    } catch (error) {
      if (error.code === "ENOENT")
        throw Error(
          command === "git"
            ? "Git isn’t installed. Install it from git-scm.com, then try again."
            : "uv isn’t installed. Install it from docs.astral.sh/uv, then try again.",
        );
      throw Error(
        String(error.stderr || error.message || error)
          .trim()
          .slice(-400),
      );
    }
  };
  await tool("git", ["--version"]);
  await tool("uv", ["--version"]);
  onStage("download");
  try {
    await tool("git", ["-C", dir, "pull", "--ff-only"]);
  } catch {
    await tool("git", ["clone", REPO, dir]);
  }
  onStage("install");
  await tool("uv", ["tool", "install", "-e", dir, "--python", "3.14"]);
  onStage("check");
  // uv puts the shim in its tool bin dir, which a fresh uv install has
  // not added to this process's PATH. Ask uv where it is and run the
  // shim by absolute path; main.js adds the dir to the PATH after.
  const bin = (await tool("uv", ["tool", "dir", "--bin"]))
    .split("\n")[0]
    .trim();
  const exe = path.join(
    bin,
    process.platform === "win32" ? "hermes.exe" : "hermes",
  );
  const version = (await tool(exe, ["--version"])).split("\n")[0];
  return { dir, version, bin };
}

module.exports = {
  endpoints,
  endpoint,
  probe,
  detect,
  reset,
  ask,
  install,
  REPO,
};
