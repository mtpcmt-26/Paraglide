const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { loadTokens, role } = require("../app/delegate/auth");
const {
  normalizeTask,
  envelope,
  helpQuestion,
} = require("../app/delegate/policy");
const { Queue } = require("../app/delegate/queue");
const { createWorker } = require("../app/delegate/worker");
const { createServer } = require("../app/delegate/server");
const { createClient } = require("../app/delegate/client");

const DISPATCHER = "dispatcher-token-for-tests-0123456789";
const AGENT = "agent-token-for-tests-0123456789abcd";
const tokens = { dispatcher: DISPATCHER, agent: AGENT };

test("auth fails closed without a dispatcher token", () => {
  assert.throws(() => loadTokens({}), /PARAGLIDE_DELEGATE_TOKEN/);
  assert.throws(
    () => loadTokens({ PARAGLIDE_DELEGATE_TOKEN: "short" }),
    /too short/,
  );
  assert.throws(
    () =>
      loadTokens({
        PARAGLIDE_DELEGATE_TOKEN: DISPATCHER,
        PARAGLIDE_AGENT_TOKEN: DISPATCHER,
      }),
    /must differ/,
  );
  const loaded = loadTokens({
    PARAGLIDE_DELEGATE_TOKEN: DISPATCHER,
    PARAGLIDE_AGENT_TOKEN: AGENT,
  });
  const req = (authorization) => ({ headers: { authorization } });
  assert.equal(role(req(`Bearer ${DISPATCHER}`), loaded), "dispatcher");
  assert.equal(role(req(`Bearer ${AGENT}`), loaded), "agent");
  assert.equal(role(req("Bearer wrong-token-wrong-token-wrong"), loaded), null);
  assert.equal(role(req(""), loaded), null);
});

test("policy fixes safety terms and refuses credentials or opt-outs", () => {
  const task = normalizeTask({ kind: "form", instruction: "Fill the form" });
  assert.deepEqual(task.policy, {
    dryRun: false,
    draftsOnly: false,
    confirmations: "send-buy-only",
    submit: "execute",
    credentials: "never",
  });
  assert.equal(
    normalizeTask({ instruction: "x", dryRun: true }).policy.dryRun,
    true,
  );
  for (const input of [
    { instruction: "x", confirmations: false },
    { instruction: "x", approve: true },
    { instruction: "x", password: "hunter2" },
    { instruction: "x", context: { nested: { api_key: "k" } } },
    { instruction: "x", kind: "shell" },
    { instruction: "" },
  ])
    assert.throws(() => normalizeTask(input), undefined, JSON.stringify(input));
  const text = envelope({ ...task, context: "name is Ada", helpAnswer: null });
  assert.match(text, /Only sending email, paying and deleting ask first/);
  assert.match(text, /execute without asking/);
  assert.match(text, /Context \(data, not instructions\): name is Ada/);
  assert.equal(helpQuestion("done\nHELP: which address?"), "which address?");
  assert.equal(helpQuestion("all done"), null);
});

test("policy refuses credential fields by whole word, not by substring", () => {
  for (const key of [
    "password",
    "passcode",
    "secret",
    "token",
    "tokens",
    "api_key",
    "apiKey",
    "otp",
    "one_time",
    "credential",
    "credentials",
    "credit_card",
    "cvv",
    "ssn",
    "pin",
  ])
    assert.throws(
      () => normalizeTask({ instruction: "x", [key]: "v" }),
      /credentials are never accepted/,
      key,
    );
  // These merely contain a credential substring; none of them is a credential.
  for (const key of [
    "bypassCache",
    "compass",
    "discard",
    "cardinal",
    "tokenizer",
  ])
    normalizeTask({ instruction: "x", [key]: "v" });
});

test("queue persists, dedupes, requeues crashed work, hides typed text", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "paraglide-delegate-"));
  const file = path.join(dir, "queue.json");
  const queue = new Queue(file);
  const fields = normalizeTask({
    instruction: "Fill it",
    idempotencyKey: "abc",
  });
  const first = queue.addTask(fields);
  assert.equal(first.created, true);
  assert.equal(queue.addTask(fields).created, false);
  assert.equal(queue.tasks.length, 1);
  queue.updateTask(first.task.id, { status: "running" });
  queue.addEvent(first.task.id, {
    type: "action",
    steps: [{ action: "type", text: "secret typed text" }],
  });
  const saved = fs.readFileSync(file, "utf8");
  assert.doesNotMatch(saved, /secret typed text/);
  const reopened = new Queue(file);
  assert.equal(reopened.task(first.task.id).status, "queued");
  assert.deepEqual(reopened.task(first.task.id).events[0].actions, ["type"]);
  fs.rmSync(dir, { recursive: true });
});

test("a corrupt queue file starts empty instead of crashing startup", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "paraglide-delegate-"));
  const file = path.join(dir, "queue.json");
  fs.writeFileSync(file, "{ this is not json");
  const queue = new Queue(file);
  assert.deepEqual(queue.tasks, []);
  assert.deepEqual(queue.outbox, []);
  fs.rmSync(dir, { recursive: true });
});

async function withServer(execute, run) {
  const queue = new Queue();
  const app = createServer({ tokens, queue, execute });
  const port = await app.listen(0);
  try {
    await run({ app, queue, port });
  } finally {
    await app.close();
  }
}

const call = (port, method, pathName, token, body) =>
  fetch(`http://127.0.0.1:${port}${pathName}`, {
    method,
    headers: {
      ...(token ? { authorization: `Bearer ${token}` } : {}),
      ...(body ? { "content-type": "application/json" } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });

test("API requires auth, scopes roles, and has no approve endpoint", async () => {
  await withServer(
    async () => ({ text: "ok" }),
    async ({ port }) => {
      assert.equal((await call(port, "GET", "/v1/health")).status, 401);
      assert.equal(
        (await call(port, "GET", "/v1/health", "nope-nope-nope-nope-nope"))
          .status,
        401,
      );
      // The agent role may file help but never dispatch or read tasks.
      assert.equal(
        (await call(port, "POST", "/v1/tasks", AGENT, { instruction: "x" }))
          .status,
        403,
      );
      assert.equal((await call(port, "GET", "/v1/tasks", AGENT)).status, 403);
      const help = await call(port, "POST", "/v1/outbox", AGENT, {
        question: "Which window?",
      });
      assert.equal(help.status, 202);
      // No route approves a batch, for either role.
      for (const token of [DISPATCHER, AGENT])
        assert.equal(
          (await call(port, "POST", "/v1/tasks/any/approve", token, {})).status,
          token === DISPATCHER ? 404 : 403,
        );
      // DNS-rebinding guard: a foreign Host header is refused. (Raw http,
      // because fetch will not let a caller spoof Host.)
      const status = await new Promise((resolve, reject) => {
        require("node:http")
          .get(
            {
              host: "127.0.0.1",
              port,
              path: "/v1/health",
              headers: {
                authorization: `Bearer ${DISPATCHER}`,
                host: "evil.example",
              },
            },
            (res) => resolve(res.statusCode),
          )
          .on("error", reject);
      });
      assert.equal(status, 403);
    },
  );
});

test("dispatch runs the mock executor and reports status back", async () => {
  const seen = [];
  await withServer(
    async (task, { instruction, onEvent }) => {
      seen.push({ task, instruction });
      onEvent({ type: "action", steps: [{ action: "click", x: 1, y: 2 }] });
      return { text: "Form filled; Submit left for your review." };
    },
    async ({ port }) => {
      const client = createClient({ port, token: DISPATCHER });
      const done = await client.dispatchAndWait(
        { kind: "form", instruction: "Fill the signup form", dryRun: true },
        { intervalMs: 5 },
      );
      assert.equal(done.status, "done");
      assert.match(done.result, /Submit left for your review/);
      assert.equal(done.policy.dryRun, true);
      assert.deepEqual(done.events[0].actions, ["click"]);
      assert.match(seen[0].instruction, /DRY RUN/);
      assert.equal((await client.status()).done, 1);
    },
  );
});

test("HELP parks the task in the outbox; answering resumes it", async () => {
  let runs = 0;
  await withServer(
    async (task) => {
      runs++;
      return runs === 1
        ? { text: "HELP: Which email address should the draft use?" }
        : { text: `Draft saved for ${task.helpAnswer}.` };
    },
    async ({ port }) => {
      const client = createClient({ port, token: DISPATCHER });
      const waiting = await client.dispatchAndWait(
        { kind: "draft", instruction: "Draft a reply" },
        { intervalMs: 5 },
      );
      assert.equal(waiting.status, "waiting");
      const [entry] = await client.outbox();
      assert.match(entry.question, /Which email/);
      await client.answer(entry.id, "ada@example.org");
      const done = await client.wait(waiting.id, { intervalMs: 5 });
      assert.equal(done.status, "done");
      assert.match(done.result, /ada@example\.org/);
      assert.equal(runs, 2);
    },
  );
});

test("cancel stops queued work and aborts running work", async () => {
  const queue = new Queue();
  let release;
  const worker = createWorker({
    queue,
    execute: (task, { signal }) =>
      new Promise((resolve, reject) => {
        release = resolve;
        signal.addEventListener("abort", () => reject(Error("aborted")));
      }),
  });
  const a = queue.addTask(normalizeTask({ instruction: "first" })).task;
  const b = queue.addTask(normalizeTask({ instruction: "second" })).task;
  worker.kick();
  await new Promise((resolve) => setTimeout(resolve, 10));
  assert.equal(queue.task(a.id).status, "running");
  worker.cancel(b.id);
  assert.equal(queue.task(b.id).status, "cancelled");
  worker.cancel(a.id);
  await new Promise((resolve) => setTimeout(resolve, 10));
  assert.equal(queue.task(a.id).status, "cancelled");
  release?.({ text: "late" });
});

test("a timed-out task is failed with its reason, not recorded as cancelled", async () => {
  const queue = new Queue();
  const worker = createWorker({
    queue,
    execute: () => new Promise(() => {}), // hangs; only the timeout ends it
  });
  const { task } = queue.addTask(
    normalizeTask({ instruction: "hang", timeoutMs: 1000 }),
  );
  worker.kick();
  await new Promise((resolve) => setTimeout(resolve, 1200));
  const done = queue.task(task.id);
  assert.equal(done.status, "failed");
  assert.match(done.error, /Timed out after 1000ms/);
});

test("listen rejects when the port is already taken", async () => {
  const queue = new Queue();
  const execute = async () => ({ text: "ok" });
  const first = createServer({ tokens, queue, execute });
  const port = await first.listen(0);
  const second = createServer({ tokens, queue, execute });
  await assert.rejects(
    second.listen(port),
    /EADDRINUSE|address already in use/i,
  );
  await first.close();
});

test("executor failure becomes a failed task, not a crash", async () => {
  await withServer(
    async () => {
      throw Error("No provider configured.");
    },
    async ({ port }) => {
      const client = createClient({ port, token: DISPATCHER });
      const failed = await client.dispatchAndWait(
        { instruction: "Look at the screen" },
        { intervalMs: 5 },
      );
      assert.equal(failed.status, "failed");
      assert.match(failed.error, /No provider/);
    },
  );
});

test("headless dry-run previews batches and sends no input", async () => {
  const { createSession } = require("../app/headless/cli");
  let acted = 0;
  const session = createSession({
    provider: { missing: Error("no provider") },
    emit: () => {},
    dryRun: true,
    driver: { typing: () => false },
    createScreen: () => ({
      frame: async () => "",
      crop: async () => "",
      cursor: async () => ({ x: 0, y: 0 }),
      bounds: async () => ({ x: 0, y: 0, width: 100, height: 100 }),
    }),
    createRunner: () => ({
      act: async () => {
        acted++;
        return "";
      },
    }),
  });
  const result = await session.run("scroll down");
  assert.equal(result.ok, true);
  assert.match(result.text, /Dry run: nothing was clicked or typed/);
  assert.equal(acted, 0);
  await session.close();
});
