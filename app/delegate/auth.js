// Token auth for the delegation API. Tokens come only from the environment
// (or a token file named by the environment) and are never hardcoded,
// logged, accepted on a command line, or stored in the queue. Two roles:
//
//   dispatcher  PARAGLIDE_DELEGATE_TOKEN   the external agent (Jarvis):
//               dispatch/read/cancel tasks, read and answer the outbox.
//   agent       PARAGLIDE_AGENT_TOKEN      Paraglide itself: file a help
//               request and read its answer. It cannot dispatch work.
//
// No dispatcher token configured means the server refuses to start: the API
// fails closed rather than ever listening unauthenticated, even on loopback.
const fs = require("node:fs");
const { createHash, timingSafeEqual } = require("node:crypto");

const MIN_TOKEN = 24;

function readToken(env, name) {
  const direct = env[name]?.trim();
  if (direct) return direct;
  const file = env[`${name}_FILE`]?.trim();
  if (!file) return "";
  // A token file keeps the secret out of shell history and process listings.
  return fs.readFileSync(file, "utf8").trim();
}

function loadTokens(env = process.env) {
  const dispatcher = readToken(env, "PARAGLIDE_DELEGATE_TOKEN");
  const agent = readToken(env, "PARAGLIDE_AGENT_TOKEN");
  if (!dispatcher)
    throw Error(
      "Set PARAGLIDE_DELEGATE_TOKEN (or PARAGLIDE_DELEGATE_TOKEN_FILE) " +
        "before starting delegation. Generate one locally, e.g. " +
        "`openssl rand -hex 32`; never commit it.",
    );
  for (const [name, token] of [
    ["PARAGLIDE_DELEGATE_TOKEN", dispatcher],
    ["PARAGLIDE_AGENT_TOKEN", agent],
  ])
    if (token && token.length < MIN_TOKEN)
      throw Error(`${name} is too short (minimum ${MIN_TOKEN} characters).`);
  if (agent && agent === dispatcher)
    throw Error(
      "PARAGLIDE_AGENT_TOKEN must differ from PARAGLIDE_DELEGATE_TOKEN.",
    );
  return { dispatcher, agent };
}

const digest = (value) => createHash("sha256").update(value).digest();

// Constant-time compare on digests, so length and prefix leak nothing.
function matches(presented, expected) {
  if (!presented || !expected) return false;
  return timingSafeEqual(digest(presented), digest(expected));
}

function presentedToken(req) {
  const header = req.headers?.authorization ?? "";
  const bearer = /^Bearer\s+(.+)$/i.exec(header);
  if (bearer) return bearer[1].trim();
  const named = req.headers?.["x-paraglide-token"];
  return typeof named === "string" ? named.trim() : "";
}

// Returns "dispatcher", "agent" or null for this request.
function role(req, tokens) {
  const presented = presentedToken(req);
  if (matches(presented, tokens.dispatcher)) return "dispatcher";
  if (matches(presented, tokens.agent)) return "agent";
  return null;
}

module.exports = { loadTokens, role, matches, MIN_TOKEN };
