const test = require("node:test");
const assert = require("node:assert/strict");
const {
  taskCommand,
  parseSteps,
  parseStep,
  slug,
} = require("../app/task-commands");
const { Tasks } = require("../app/agent/tasks");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), "paraglide-taskcmd-"));

test("a typed task command saves a named routine", () => {
  const cmd = taskCommand(
    "task homework: open https://school.example/hw | click Assignment 3",
  );
  assert.deepEqual(cmd, {
    action: "save",
    name: "homework",
    spec: "open https://school.example/hw | click Assignment 3",
  });
  // The optional "save" prefix works too.
  assert.equal(taskCommand("save task chore: click Start").action, "save");
});

test("run, list and remove commands are recognized in their usual phrasings", () => {
  for (const text of [
    "do homework",
    "run homework",
    "do my homework",
    "run task homework",
    "do the homework.",
  ])
    assert.deepEqual(
      taskCommand(text),
      { action: "run", name: "homework" },
      text,
    );
  for (const text of [
    "list tasks",
    "show tasks",
    "show my tasks",
    "what tasks",
    "what are my tasks",
    "what tasks do you have",
  ])
    assert.deepEqual(taskCommand(text), { action: "list" }, text);
  for (const text of [
    "forget task homework",
    "delete task homework",
    "remove the saved task homework",
    "forget my task homework",
  ])
    assert.deepEqual(
      taskCommand(text),
      { action: "remove", name: "homework" },
      text,
    );
  // A leading "the" is dropped, so "do the dishes" still finds a task named dishes.
  assert.deepEqual(taskCommand("do the dishes"), {
    action: "run",
    name: "dishes",
  });
});

test("a run name is slugified and must be a plausible task name", () => {
  assert.deepEqual(taskCommand("do Math Homework"), {
    action: "run",
    name: "math-homework",
  });
  // A name that could never be saved is left to the model.
  assert.equal(taskCommand("do 123"), null);
  assert.equal(taskCommand("do"), null);
});

test("ordinary requests are not mistaken for task commands", () => {
  // "forget" without the word "task" belongs to memory, not to tasks.
  assert.equal(taskCommand("forget my locker combination"), null);
  assert.equal(taskCommand("open browser https://x.example"), null);
  // A colon is required to save, so a free request never trips the save path.
  assert.equal(taskCommand("task me with something"), null);
});

test("parseSteps turns a spec into verified browser steps", () => {
  const steps = parseSteps(
    "open https://school.example/hw | click Assignment 3 | type answer = 42 | select unit = 2",
  );
  assert.deepEqual(
    steps.map((s) => s.tool),
    ["browser.open", "browser.click", "browser.type", "browser.select"],
  );
  assert.deepEqual(steps[0].args, { url: "https://school.example/hw" });
  assert.deepEqual(steps[2].args, { name: "answer", text: "42" });
  assert.deepEqual(steps[3].args, { name: "unit", text: "2" });
  // Every step carries a verify description so runPlan advances past it.
  for (const step of steps) assert.ok(step.verify, "step needs a verify");
});

test("a bad step is reported, not swallowed", () => {
  assert.throws(() => parseStep("scroll down"), /open, click, type or select/);
  assert.throws(() => parseStep("open school.example"), /https:\/\/ address/);
  assert.throws(() => parseStep("type answer"), /name = text/);
  assert.throws(() => parseStep("type = 42"), /name = text/);
  assert.throws(() => parseSteps("click | type x = 1"), /missing its target/);
});

test("the run slug matches the name tasks.add stores", () => {
  const tasks = new Tasks(tmp());
  const saved = tasks.add({
    name: taskCommand("task Math Homework: click Start").name,
    steps: parseSteps("click Start"),
  });
  // "do Math Homework" must resolve to the same stored name.
  assert.equal(taskCommand("do Math Homework").name, saved.name);
  assert.ok(tasks.get(taskCommand("do Math Homework").name));
});

test("slug collapses whitespace the way tasks.add does", () => {
  assert.equal(slug("  Math   Homework "), "math-homework");
});
