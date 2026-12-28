// Client for the delegation API, for Jarvis/Muse or any local agent.
// The token is read from the environment (same variables as the server) and
// sent as a Bearer header to 127.0.0.1 only; it is never put in a URL.
const { readFileSync } = require("node:fs");

function tokenFromEnv(env, name) {
  if (env[name]?.trim()) return env[name].trim();
  const file = env[`${name}_FILE`]?.trim();
  return file ? readFileSync(file, "utf8").trim() : "";
}

function createClient({
  env = process.env,
  port = Number(env.PARAGLIDE_DELEGATE_PORT) || 47831,
  token = tokenFromEnv(env, "PARAGLIDE_DELEGATE_TOKEN"),
  fetchImpl = fetch,
} = {}) {
  if (!token)
    throw Error(
      "Set PARAGLIDE_DELEGATE_TOKEN (or PARAGLIDE_DELEGATE_TOKEN_FILE) " +
        "to talk to Paraglide delegation.",
    );
  const base = `http://127.0.0.1:${port}/v1`;
  async function call(method, path, body) {
    const response = await fetchImpl(base + path, {
      method,
      headers: {
        authorization: `Bearer ${token}`,
        ...(body ? { "content-type": "application/json" } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok)
      throw Object.assign(
        Error(data.error ?? `Delegation request failed (${response.status}).`),
        { status: response.status },
      );
    return data;
  }
  const client = {
    health: () => call("GET", "/health"),
    status: () => call("GET", "/status"),
    dispatch: (task) => call("POST", "/tasks", task).then((d) => d.task),
    task: (id) => call("GET", `/tasks/${id}`).then((d) => d.task),
    tasks: (status) =>
      call("GET", `/tasks${status ? `?status=${status}` : ""}`).then(
        (d) => d.tasks,
      ),
    cancel: (id) => call("POST", `/tasks/${id}/cancel`).then((d) => d.task),
    outbox: (status = "pending") =>
      call("GET", `/outbox?status=${status}`).then((d) => d.entries),
    answer: (id, answer) =>
      call("POST", `/outbox/${id}/answer`, { answer }).then((d) => d.entry),
    // Poll until the task settles or parks waiting for help. Returns the
    // final task; check task.status ("done" | "failed" | "waiting" | ...).
    async wait(id, { intervalMs = 1000, timeoutMs = 15 * 60 * 1000 } = {}) {
      const deadline = Date.now() + timeoutMs;
      for (;;) {
        const task = await client.task(id);
        if (!["queued", "running"].includes(task.status)) return task;
        if (Date.now() > deadline)
          throw Error(`Task ${id} still ${task.status} after ${timeoutMs}ms.`);
        await new Promise((resolve) => setTimeout(resolve, intervalMs));
      }
    },
    async dispatchAndWait(task, options) {
      const created = await client.dispatch(task);
      return client.wait(created.id, options);
    },
  };
  return client;
}

module.exports = { createClient };
