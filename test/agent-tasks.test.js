const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { Tasks, validateSteps } = require("../app/agent/tasks");

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), "paraglide-tasks-"));

const homework = [
  {
    id: "go",
    title: "Open the assignment site",
    tool: "browser.open",
    args: { url: "https://school.example/hw" },
    verify: "The site loaded",
  },
  {
    id: "pick",
    title: "Pick assignment 3",
    tool: "browser.click",
    args: { name: "Assignment 3" },
    verify: "Assignment 3 is open",
  },
];

test("a task saves, lists, and reloads from disk", () => {
  const dir = tmp();
  const tasks = new Tasks(dir);
  const saved = tasks.add({ name: "Math Homework", steps: homework });
  assert.equal(saved.name, "math-homework"); // name is slugified
  assert.deepEqual(
    tasks.list().map((t) => t.name),
    ["math-homework"],
  );

  // A fresh instance reads the same file back.
  const reopened = new Tasks(dir);
  assert.equal(reopened.get("math-homework").steps.length, 2);
  assert.equal(reopened.plan("math-homework")[1].tool, "browser.click");

  assert.equal(reopened.remove("math-homework"), true);
  assert.equal(reopened.remove("math-homework"), false); // already gone
  assert.deepEqual(reopened.list(), []);
});

test("validateSteps rejects browser steps with missing arguments", () => {
  assert.throws(
    () => validateSteps([{ tool: "browser.open", args: { url: "http://x" } }]),
    /browser\.open/,
  ); // not https
  assert.throws(
    () => validateSteps([{ tool: "browser.click", args: {} }]),
    /browser\.click/,
  ); // no name
  assert.throws(
    () =>
      validateSteps([
        { tool: "browser.type", args: { name: "Answer", text: " " } },
      ]),
    /browser\.type/,
  ); // blank text
  // A well-formed step passes, and a non-browser tool is left to the executor.
  assert.doesNotThrow(() => validateSteps(homework));
  assert.doesNotThrow(() =>
    validateSteps([{ tool: "send.email", args: { to: "a@b.c" } }]),
  );
});

test("add rejects a duplicate name, a bad name, and empty steps", () => {
  const tasks = new Tasks(tmp());
  tasks.add({ name: "hw", steps: homework });
  assert.throws(
    () => tasks.add({ name: "HW", steps: homework }),
    /already exists/,
  );
  assert.throws(
    () => tasks.add({ name: "9bad", steps: homework }),
    /short task name/,
  );
  assert.throws(() => tasks.add({ name: "empty", steps: [] }), /1-50 steps/);
});

test("run executes every step through the plan engine and records the result", async () => {
  const dir = tmp();
  const tasks = new Tasks(dir);
  tasks.add({ name: "hw", steps: homework });

  const order = [];
  const result = await tasks.run("hw", {
    execute: async (step) => order.push("run " + step.id),
    verify: async (step) => {
      order.push("verify " + step.id);
      return { ok: true, evidence: step.id + " seen" };
    },
  });

  assert.equal(result.status, "done");
  assert.deepEqual(order, ["run go", "verify go", "run pick", "verify pick"]);
  const stored = tasks.get("hw");
  assert.ok(stored.lastRunAt); // running stamps the time
  assert.equal(stored.lastResult.status, "done");
});

test("run stops on an unverified step instead of claiming success", async () => {
  const tasks = new Tasks(tmp());
  tasks.add({ name: "hw", steps: homework });
  const result = await tasks.run("hw", {
    execute: async () => true,
    verify: async () => false, // the change was never confirmed
  });
  assert.equal(result.status, "failed");
});

test("an unreadable or unknown-format tasks file is left untouched", () => {
  const dir = tmp();
  const file = path.join(dir, "tasks.json");
  fs.writeFileSync(file, "{ not json");
  assert.throws(() => new Tasks(dir), /unreadable/);
  fs.writeFileSync(file, JSON.stringify({ version: 99, tasks: {} }));
  assert.throws(() => new Tasks(dir), /unknown format/);
});

test("running or planning an unknown task throws", async () => {
  const tasks = new Tasks(tmp());
  assert.throws(() => tasks.plan("nope"), /Task not found/);
  await assert.rejects(() => tasks.run("nope", {}), /Task not found/);
});
