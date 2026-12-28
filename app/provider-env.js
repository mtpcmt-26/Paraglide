const { execFile } = require("node:child_process");

// Provider keys set with `setx` land in the Windows user environment
// (HKCU\Environment), but a process that is already running keeps the
// environment it was launched with. Electron launched before `setx` —
// or from a shell/Explorer that predates it — therefore never sees
// NVIDIA_API_KEY / OPENROUTER_API_KEY, and detection stayed "not set"
// until a full restart. This module re-reads only the allowlisted
// provider variables from the user registry key so a refresh (opening
// Settings, pressing Test, connecting) picks them up live.
//
// Values are secrets: they are returned only into the main process's
// provider-environment object, never logged, never put back into
// process.env (children must not inherit keys), and refresh results
// report variable names only.
const providerEnvNames = [
  "OPENAI_API_KEY",
  "GEMINI_API_KEY",
  "AI_GATEWAY_API_KEY",
  "DEEPSEEK_API_KEY",
  "OPENSKY_CUSTOM_API_KEY",
  "OPENROUTER_API_KEY",
  "TRUSTEDROUTER_API_KEY",
  "NVIDIA_API_KEY",
  "OPENSKY_CUSTOM_BASE_URL",
  "OPENSKY_MODEL",
];

// `setx VAR "value"` stores no quotes, but `setx VAR "\"value\""` and a
// pasted value with stray spaces do happen. A key with either fails as
// "didn't accept this key", which points at the wrong problem.
function cleanValue(value) {
  if (typeof value !== "string") return "";
  let cleaned = value.trim();
  if (
    cleaned.length >= 2 &&
    ((cleaned.startsWith('"') && cleaned.endsWith('"')) ||
      (cleaned.startsWith("'") && cleaned.endsWith("'")))
  )
    cleaned = cleaned.slice(1, -1).trim();
  return cleaned;
}

// Parse `reg.exe query HKCU\Environment` output. Lines look like
// "    NAME    REG_SZ    value with spaces". Only allowlisted names
// are kept (matched case-insensitively, as Windows treats them);
// everything else in the key is ignored and never retained.
function parseRegistryEnvironment(text, names = providerEnvNames, env = {}) {
  const wanted = new Map(names.map((name) => [name.toUpperCase(), name]));
  const found = Object.create(null);
  for (const line of String(text ?? "").split(/\r?\n/)) {
    const match = /^\s+(\S+)\s+(REG_(?:EXPAND_)?SZ)\s?(.*)$/.exec(line);
    if (!match) continue;
    const name = wanted.get(match[1].toUpperCase());
    if (!name) continue;
    let value = match[3] ?? "";
    if (match[2] === "REG_EXPAND_SZ")
      value = value.replace(/%([^%]+)%/g, (whole, inner) => {
        const fromEnv =
          env[inner] ??
          env[
            Object.keys(env).find(
              (key) => key.toUpperCase() === inner.toUpperCase(),
            )
          ];
        return typeof fromEnv === "string" ? fromEnv : whole;
      });
    const cleaned = cleanValue(value);
    if (cleaned) found[name] = cleaned;
    else delete found[name];
  }
  return found;
}

function readWindowsUserEnvironment({
  platform = process.platform,
  env = process.env,
  names = providerEnvNames,
  run = execFile,
} = {}) {
  if (platform !== "win32") return Promise.resolve(null);
  const root = /^[a-z]:\\[^"]*$/i.test(env.SystemRoot ?? "")
    ? env.SystemRoot.replace(/\\+$/, "")
    : null;
  const reg = root ? root + "\\System32\\reg.exe" : "reg.exe";
  return new Promise((resolve) => {
    try {
      run(
        reg,
        ["query", "HKCU\\Environment"],
        { timeout: 3000, windowsHide: true, maxBuffer: 256 * 1024 },
        (error, stdout) => {
          // A failed read means "unknown", not "unset": keep whatever
          // detection already has instead of clearing working keys.
          resolve(error ? null : parseRegistryEnvironment(stdout, names, env));
        },
      );
    } catch {
      resolve(null);
    }
  });
}

// Owns the provider-environment object the rest of the main process
// already holds by reference, and refreshes it in place.
//
// Precedence: a value the process was explicitly launched with wins
// over the registry, unless it is identical to the registry value —
// then it almost certainly came from there, so a later `setx` rotation
// is adopted. Values that only exist in the registry are adopted and
// then tracked: rotating or removing them with `setx` is reflected on
// the next refresh. A variable the process never had and the registry
// no longer has is removed.
function createProviderEnvironment(values, options = {}) {
  const names = options.names ?? providerEnvNames;
  const read =
    options.read ??
    (() =>
      readWindowsUserEnvironment({
        platform: options.platform,
        env: options.env,
        names,
        run: options.run,
      }));
  const ttlMs = options.ttlMs ?? 5000;
  const now = options.now ?? Date.now;
  const sources = new Map(
    names
      .filter((name) => cleanValue(values[name]))
      .map((name) => [name, "process"]),
  );
  let lastRefresh = 0;
  let inflight = null;

  async function refresh({ force = false } = {}) {
    if (inflight) return inflight;
    if (!force && now() - lastRefresh < ttlMs) return [];
    inflight = (async () => {
      lastRefresh = now();
      const registry = await read().catch(() => null);
      if (!registry) return [];
      const changed = [];
      for (const name of names) {
        const current = cleanValue(values[name]);
        const next = cleanValue(registry[name]);
        if (sources.get(name) === "process" && current) {
          if (next === current) sources.set(name, "registry");
          continue;
        }
        if (next === current) {
          if (next) sources.set(name, "registry");
          continue;
        }
        if (next) {
          values[name] = next;
          sources.set(name, "registry");
        } else {
          delete values[name];
          sources.delete(name);
        }
        changed.push(name);
      }
      return changed;
    })();
    try {
      return await inflight;
    } finally {
      inflight = null;
    }
  }
  return { values, refresh, source: (name) => sources.get(name) ?? null };
}

module.exports = {
  providerEnvNames,
  cleanValue,
  parseRegistryEnvironment,
  readWindowsUserEnvironment,
  createProviderEnvironment,
};
