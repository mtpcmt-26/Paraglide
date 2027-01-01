// The OpenClaw agent (https://openclaw.ai, MIT)
// as an optional engine under Paraglide's agent: one
// `openclaw agent --agent default --message <prompt> --model <model> --session-id <id> --json`
// subprocess per turn. Keys travel through the child environment, never through argv.
// OpenClaw routes models itself through its Gateway or a local run; it takes no
// --base-url or --api-key flag. Pure logic; the UI and the fallback decision stay in main.js.
const { spawn, execFile } = require("node:child_process");
const { promisify } = require("node:util");
const path = require("node:path");
const exec = promisify(execFile);

// Endpoints OpenClaw can reach. OpenClaw routes models itself, so these are
// advisory for model selection; the base URL is not handed to the CLI.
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

function endpoint(mode, config = {}) {
  if (mode === "custom")
    return config.customBaseUrl ? String(config.customBaseUrl) : null;
  if (mode === "ollama") return "http://127.0.0.1:11434/v1";
  return endpoints[mode] || null;
}

const onOpenRouter = (url) => {
  try {
    return /(^|\.)openrouter\.ai$/i.test(new URL(url).hostname);
  } catch {
    return false;
  }
};

// True when an `openclaw` executable answers on the PATH. Cached so a turn
// never re-probes; reset() clears it after an in-session PATH update.
let detected;
function probe(spawnFn = spawn, timeoutMs = 10000) {
  return new Promise((resolve) => {
    let child;
    const timer = setTimeout(() => child?.kill(), timeoutMs);
    try {
      child = spawnFn("openclaw", ["--version"], {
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

// One turn of the agent. Resumes `sessionId` when given so OpenClaw keeps
// the conversation. Output is a single JSON envelope (not streaming); the
// whole reply is collected and parsed at the end. Returns { promise, kill }.
function ask({
  baseUrl,
  model,
  key,
  prompt,
  sessionId = "",
  onText = () => {},
  onTool = () => {},
  spawnFn = spawn,
  env = process.env,
}) {
  const openRouter = onOpenRouter(baseUrl);
  // Provider keys travel through the environment; OpenRouter needs its own
  // variable on the openrouter.ai host. Never on argv.
  const childEnv = { ...env };
  if (key) childEnv.OPENAI_API_KEY = key;
  if (openRouter) childEnv.OPENROUTER_API_KEY = key;

  let current;
  let killed = false;
  let cancelTurn;
  let tail = "";

  const attempt = () =>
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
      const args = [
        "agent",
        "--agent",
        "default",
        "--message",
        prompt,
        "--model",
        model,
        "--session-id",
        sessionId || "default",
        "--json",
      ];
      try {
        current = spawnFn("openclaw", args, {
          windowsHide: true,
          env: childEnv,
          stdio: ["ignore", "pipe", "pipe"],
        });
      } catch (error) {
        return fail(error);
      }
      let buffer = "";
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
            continue;
          }
          if (event?.ok === false) {
            fail(
              Error((event.error && event.error.message) || "openclaw failed"),
            );
            return;
          }
          if (typeof event.text === "string") {
            onText(event.text);
            succeed({
              text: event.text,
              sessionId: event.session_id || sessionId,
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
                tail.trim().slice(-400) || `openclaw exited with code ${code}`,
              ),
        );
      });
    });

  const run = async () => {
    try {
      return await attempt();
    } catch (error) {
      throw error;
    }
  };

  const promise = new Promise((resolve, reject) => {
    cancelTurn = reject;
    run().then(resolve, reject);
  });
  promise.catch(() => {});

  function kill() {
    if (killed) return;
    killed = true;
    current?.kill();
    cancelTurn(Error("Cancelled"));
  }

  return { promise, kill };
}

module.exports = {
  endpoints,
  endpoint,
  probe,
  detect,
  reset,
  ask,
  install,
  REPO: "https://github.com/openclawai/openclaw",
};

// OpenClaw is a Node package installed globally with npm, then its daemon is
// set up with `openclaw onboard --install-daemon`. Reports stages through
// onStage; returns { dir, version, bin }.
// Unlike Hermes, OpenClaw is not vendored or cloned — it is fetched from npm
// and runs from the global Node bin dir.
async function install({ dir, run = exec, onStage = () => {} } = {}) {
  const tool = async (command, args) => {
    try {
      return (await run(command, args, { timeout: 900000 })).stdout.trim();
    } catch (error) {
      if (error.code === "ENOENT")
        throw Error(
          command === "npm"
            ? "npm isn’t installed. Install Node.js from nodejs.org, then try again."
            : "npx isn’t installed. Install Node.js from nodejs.org, then try again.",
        );
      throw Error(
        String(error.stderr || error.message || error)
          .trim()
          .slice(-400),
      );
    }
  };
  await tool("npm", ["--version"]);
  onStage("download");
  await tool("npm", [
    "install",
    "-g",
    "openclaw@latest",
    "--allow-scripts=openclaw",
  ]);
  onStage("install");
  try {
    await tool("openclaw", ["onboard", "--install-daemon"]);
  } catch {
    // onboarding is best-effort: the CLI itself still works without it.
  }
  onStage("check");
  const bin = (await tool("npm", ["bin", "-g"])).split("\n")[0].trim();
  const exe = path.join(
    bin,
    process.platform === "win32" ? "openclaw.exe" : "openclaw",
  );
  const version = (await tool(exe, ["--version"])).split("\n")[0];
  return { dir: dir || bin, version, bin };
}
