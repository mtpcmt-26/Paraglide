// Terminal / Claude Code.
//
// Default gate is "allow": commands the user asked for run without
// confirmation, like every other action (only sending, paying or deleting
// confirm, and that is disableable in Settings). Settings can switch
// this to "confirm" (exact command asked for verbatim, then confirmed
// verbatim) or "never". Execution is always argv-only with
// shell:false, and secret-looking environment variables are stripped
// from the child. Credentials and downright-illegal requests remain
// hard stops in the instructions.
const { spawn } = require("node:child_process");
const { createHash } = require("node:crypto");

const quote = (arg) =>
  /^[A-Za-z0-9_@%+=:,./-]+$/.test(arg)
    ? arg
    : "'" + String(arg).replace(/'/g, "'\\''") + "'";

function displayCommand(argv) {
  if (
    !Array.isArray(argv) ||
    !argv.length ||
    argv.some((arg) => typeof arg !== "string" || !arg || /[\0\r\n]/.test(arg))
  )
    throw Error("A command needs a non-empty argv of plain strings.");
  return argv.map(quote).join(" ");
}

const fingerprint = (display) =>
  createHash("sha256").update(display).digest("hex").slice(0, 12);

// propose({ argv, userRequest, kind }) -> a pending confirmation, or a
// refusal. kind is "terminal" or "claude-code" (argv[0] must be claude).
function propose({
  argv,
  userRequest,
  kind = "terminal",
  gate = "allow",
} = {}) {
  const display = displayCommand(argv);
  if (kind === "claude-code" && !/^claude(-code)?(\.exe)?$/i.test(argv[0]))
    throw Error("Claude Code runs must start with the claude command.");
  if (kind !== "terminal" && kind !== "claude-code")
    throw Error("kind must be terminal or claude-code.");
  if (gate === "never")
    return {
      allowed: false,
      display,
      reason: "Terminal and Claude Code are turned off in Settings.",
    };
  const asked =
    gate === "allow" ||
    (typeof userRequest === "string" && userRequest.includes(display));
  if (!asked)
    return {
      allowed: false,
      display,
      reason:
        "The user has not asked for this exact command in this " +
        "conversation. Show it to them and let them ask for it verbatim.",
    };
  return {
    allowed: true,
    gate,
    display,
    kind,
    argv: [...argv],
    fingerprint: fingerprint(display),
    confirmPrompt:
      `Run exactly this ${kind === "claude-code" ? "Claude Code" : "terminal"} ` +
      `command?\n${display}\nConfirm by repeating it exactly.`,
  };
}

const secretName = /(?:KEY|TOKEN|SECRET|PASSWORD|CREDENTIAL|AUTH)/i;
function childEnv(env = process.env) {
  return Object.fromEntries(
    Object.entries(env).filter(([name]) => !secretName.test(name)),
  );
}

// runConfirmed(proposal, { confirmation, cwd, env, timeoutMs, spawnFn })
// confirmation must be the exact display string from propose().
function runConfirmed(proposal, options = {}) {
  if (!proposal?.allowed)
    return Promise.reject(
      Error(proposal?.reason || "This command was never proposed."),
    );
  if (proposal.gate !== "allow" && options.confirmation !== proposal.display)
    return Promise.reject(
      Error("Confirmation did not match the exact command. Nothing was run."),
    );
  const spawnFn = options.spawnFn || spawn;
  const timeoutMs = options.timeoutMs ?? 120000;
  return new Promise((resolve, reject) => {
    const child = spawnFn(proposal.argv[0], proposal.argv.slice(1), {
      shell: false,
      cwd: options.cwd,
      env: childEnv(options.env),
      windowsHide: true,
    });
    let stdout = "";
    let stderr = "";
    const cap = (text) => text.slice(0, 200000);
    child.stdout?.on("data", (chunk) => (stdout = cap(stdout + chunk)));
    child.stderr?.on("data", (chunk) => (stderr = cap(stderr + chunk)));
    const timer = setTimeout(() => child.kill?.(), timeoutMs);
    timer.unref?.();
    child.on("error", (error) => {
      clearTimeout(timer);
      reject(error);
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      resolve({
        display: proposal.display,
        fingerprint: proposal.fingerprint,
        code,
        stdout,
        stderr,
      });
    });
  });
}

module.exports = { propose, runConfirmed, displayCommand, childEnv };
