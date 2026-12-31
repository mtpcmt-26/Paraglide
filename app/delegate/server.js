// Loopback-only delegation API. The bind address is hardcoded to 127.0.0.1
// (there is no host option to get wrong), every request needs a role token,
// the Host header must be loopback (DNS-rebinding guard), bodies are capped,
// and no CORS headers are sent, so a web page cannot drive it. There is no
// approve endpoint by design: dispatching work and approving screen actions
// are separate powers, and only the human holds the second one.
const http = require("node:http");
const { loadTokens, role } = require("./auth");
const { normalizeTask, normalizeHelp } = require("./policy");
const { Queue } = require("./queue");
const { createWorker } = require("./worker");

const MAX_BODY = 64 * 1024;
const LOOPBACK = new Set(["127.0.0.1", "::1", "::ffff:127.0.0.1"]);

function send(res, status, body) {
  const text = JSON.stringify(body);
  res.writeHead(status, {
    "content-type": "application/json",
    "content-length": Buffer.byteLength(text),
    "cache-control": "no-store",
  });
  res.end(text);
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on("data", (chunk) => {
      size += chunk.length;
      if (size > MAX_BODY) {
        reject(Object.assign(Error("Body too large."), { status: 413 }));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => {
      const text = Buffer.concat(chunks).toString("utf8");
      if (!text) return resolve({});
      try {
        resolve(JSON.parse(text));
      } catch {
        reject(Object.assign(Error("Body must be JSON."), { status: 400 }));
      }
    });
    req.on("error", reject);
  });
}

function createServer({
  tokens,
  queue = new Queue(),
  worker,
  execute,
  version = "1",
} = {}) {
  if (!tokens?.dispatcher) throw Error("Delegation requires a token.");
  const run =
    worker ??
    createWorker({
      queue,
      execute: execute ?? require("./executor").createExecutor(),
    });

  async function handle(req, res) {
    if (!LOOPBACK.has(req.socket.remoteAddress ?? ""))
      return send(res, 403, { error: "Loopback only." });
    const host = String(req.headers.host ?? "").replace(/:\d+$/, "");
    if (!["127.0.0.1", "localhost", "[::1]"].includes(host))
      return send(res, 403, { error: "Loopback Host header required." });
    const who = role(req, tokens);
    if (!who) return send(res, 401, { error: "Valid token required." });

    const url = new URL(req.url, "http://127.0.0.1");
    const parts = url.pathname.split("/").filter(Boolean);
    const [v, resource, id, action] = parts;
    const dispatcherOnly = () => {
      if (who !== "dispatcher") {
        send(res, 403, { error: "Dispatcher token required." });
        return false;
      }
      return true;
    };
    try {
      if (v !== "v1") return send(res, 404, { error: "Not found." });
      if (req.method === "GET" && resource === "health" && !id)
        return send(res, 200, { ok: true, version, busy: run.busy });
      if (req.method === "GET" && resource === "status" && !id) {
        if (!dispatcherOnly()) return;
        return send(res, 200, { ...queue.counts(), busy: run.busy });
      }
      if (resource === "tasks") {
        if (!dispatcherOnly()) return;
        if (req.method === "POST" && !id) {
          const { task, created } = queue.addTask(
            normalizeTask(await readBody(req)),
          );
          run.kick();
          return send(res, created ? 202 : 200, { task });
        }
        if (req.method === "GET" && !id)
          return send(res, 200, {
            tasks: queue.listTasks({
              status: url.searchParams.get("status") ?? undefined,
              limit: Number(url.searchParams.get("limit")) || 50,
            }),
          });
        const task = id && queue.task(id);
        if (!task) return send(res, 404, { error: "No such task." });
        if (req.method === "GET" && !action) return send(res, 200, { task });
        if (req.method === "POST" && action === "cancel")
          return send(res, 200, { task: run.cancel(id) });
      }
      if (resource === "outbox") {
        if (req.method === "POST" && !id) {
          // Either role may file help; the agent role exists for this.
          const entry = queue.addHelp(normalizeHelp(await readBody(req)));
          return send(res, 202, { entry });
        }
        if (req.method === "GET" && !id) {
          if (!dispatcherOnly()) return;
          return send(res, 200, {
            entries: queue.listHelp({
              status: url.searchParams.get("status") ?? undefined,
              limit: Number(url.searchParams.get("limit")) || 50,
            }),
          });
        }
        const entry = id && queue.help(id);
        if (!entry) return send(res, 404, { error: "No such help request." });
        if (req.method === "GET" && !action) return send(res, 200, { entry });
        if (req.method === "POST" && action === "answer") {
          if (!dispatcherOnly()) return;
          const { answer } = await readBody(req);
          if (typeof answer !== "string" || !answer.trim())
            return send(res, 400, { error: "answer is required." });
          const answered = run.answerHelp(id, answer.trim().slice(0, 4000));
          return send(res, 200, { entry: answered });
        }
      }
      return send(res, 404, { error: "Not found." });
    } catch (error) {
      return send(res, error.status ?? 500, {
        error: String(error.message ?? error),
      });
    }
  }

  const server = http.createServer((req, res) => {
    handle(req, res).catch(() => {
      if (!res.headersSent) send(res, 500, { error: "Internal error." });
    });
  });
  return {
    queue,
    worker: run,
    server,
    listen(port = 0) {
      return new Promise((resolve, reject) => {
        server.once("error", reject);
        server.listen(port, "127.0.0.1", () => resolve(server.address().port));
      });
    },
    close() {
      return new Promise((resolve) => server.close(resolve));
    },
  };
}

// Production entry: tokens and queue path from the environment only.
function serveFromEnv(env = process.env) {
  const tokens = loadTokens(env);
  const port = Number(env.PARAGLIDE_DELEGATE_PORT) || 47831;
  if (!Number.isInteger(port) || port < 1 || port > 65535)
    throw Error("PARAGLIDE_DELEGATE_PORT must be a valid port.");
  const queue = new Queue(env.PARAGLIDE_DELEGATE_QUEUE || null);
  const app = createServer({ tokens, queue });
  return app.listen(port).then((bound) => ({ ...app, port: bound }));
}

module.exports = { createServer, serveFromEnv };
