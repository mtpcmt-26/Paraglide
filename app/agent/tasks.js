// Tasks: saved, named, multi-step jobs run on demand.
//
// A task records the steps of a job — “go to this site, open that
// assignment, fill this in, submit” — so the person can run it again with
// one command instead of retyping every step. Running a task is exactly
// running a plan (planner.js): each step is verified, retries are capped,
// and an uncertain outcome is never silently replayed. This is the
// on-demand sibling of routines.js, which fires saved requests on a timer.
//
// A task is data, not authority. The executor — the app’s browser guard, or
// a script’s own — decides what each step means; Tasks only stores,
// validates and replays the steps.
const fs = require("node:fs");
const path = require("node:path");
const { saveFile } = require("../save-file");
const { normalizePlan, runPlan } = require("./planner");

const namePattern = /^[a-z][a-z0-9-]{0,47}$/;

// The browser tools a homework-style task is built from, and the arguments
// each one needs. Saved data is a trust boundary, so a step with the wrong
// or missing arguments fails here with a clear message instead of deep
// inside the executor at run time. Tools outside this list are passed
// through for the executor to judge.
const browserArgs = {
  "browser.open": (args) =>
    typeof args?.url === "string" && /^https:\/\//i.test(args.url),
  "browser.click": (args) =>
    typeof args?.name === "string" && !!args.name.trim(),
  "browser.type": (args) =>
    typeof args?.name === "string" &&
    !!args.name.trim() &&
    typeof args.text === "string" &&
    !!args.text.trim(),
  "browser.select": (args) =>
    typeof args?.name === "string" &&
    !!args.name.trim() &&
    typeof args.text === "string" &&
    !!args.text.trim(),
};

// Validate saved steps into a runnable plan. normalizePlan enforces the
// 1-50 step limit, unique ids and a title-or-tool per step; the browser
// argument check above runs on top of that.
function validateSteps(steps) {
  const plan = normalizePlan(steps);
  return plan.map((step) => {
    const needs = browserArgs[step.tool];
    if (needs && !needs(step.args))
      throw Error(
        `Step "${step.id}" uses ${step.tool} with missing or invalid arguments.`,
      );
    return step;
  });
}

class Tasks {
  constructor(directory, { now = () => new Date() } = {}) {
    if (!directory) throw Error("Tasks need a directory.");
    this.file = path.join(directory, "tasks.json");
    this.now = now;
    this.data = { version: 1, tasks: {} };
    if (fs.existsSync(this.file)) {
      let parsed;
      try {
        parsed = JSON.parse(fs.readFileSync(this.file, "utf8"));
      } catch {
        throw Error(
          `Tasks file is unreadable and was left untouched: ${this.file}`,
        );
      }
      if (parsed?.version !== 1 || typeof parsed.tasks !== "object")
        throw Error(`Tasks file has an unknown format: ${this.file}`);
      this.data = parsed;
    }
  }
  save() {
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    saveFile(this.file, JSON.stringify(this.data, null, 2) + "\n");
  }
  add({ name, steps }) {
    const id = String(name || "")
      .trim()
      .toLowerCase()
      .replace(/\s+/g, "-");
    if (!namePattern.test(id))
      throw Error("Use a short task name with letters, numbers or hyphens.");
    if (Object.hasOwn(this.data.tasks, id))
      throw Error("This task already exists.");
    const plan = validateSteps(steps);
    this.data.tasks[id] = {
      steps: plan,
      createdAt: this.now().toISOString(),
      lastRunAt: null,
    };
    this.save();
    return this.get(id);
  }
  get(name) {
    const task = this.data.tasks[name];
    return task ? { name, ...task } : null;
  }
  list() {
    return Object.keys(this.data.tasks)
      .sort()
      .map((name) => this.get(name));
  }
  remove(name) {
    if (!Object.hasOwn(this.data.tasks, name)) return false;
    delete this.data.tasks[name];
    this.save();
    return true;
  }
  // The task’s steps as a normalized plan, ready to hand to runPlan.
  plan(name) {
    const task = this.get(name);
    if (!task) throw Error("Task not found.");
    return task.steps;
  }
  // Run a saved task through the plan engine. execute/verify come from the
  // caller (the app supplies browser-backed ones), exactly as runPlan does.
  async run(name, options = {}) {
    const task = this.get(name);
    if (!task) throw Error("Task not found.");
    const stored = this.data.tasks[name];
    stored.lastRunAt = this.now().toISOString();
    this.save();
    const result = await runPlan(task.steps, options);
    stored.lastResult = { status: result.status, at: stored.lastRunAt };
    this.save();
    return result;
  }
}

module.exports = { Tasks, validateSteps, browserArgs };
