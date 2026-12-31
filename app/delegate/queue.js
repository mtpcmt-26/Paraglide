// Shared task queue + help outbox for delegation. One JSON file, written
// atomically (temp file + rename, owner-only permissions) so the dispatcher,
// the worker and a restarted server all see the same state. The file holds
// task text and results, so treat it as sensitive: it lives wherever
// PARAGLIDE_DELEGATE_QUEUE points, defaulting to the OS temp-free per-user
// location chosen by the caller; it never holds tokens or credentials
// (policy.js refuses those fields before anything is stored).
const fs = require("node:fs");
const path = require("node:path");
const { randomUUID } = require("node:crypto");

const MAX_TASKS = 200;
const MAX_EVENTS = 100;
const ACTIVE = ["queued", "running", "waiting"];

class Queue {
  constructor(file = null, { now = () => new Date().toISOString() } = {}) {
    this.file = file;
    this.now = now;
    this.tasks = [];
    this.outbox = [];
    if (file && fs.existsSync(file)) {
      let saved = {};
      try {
        saved = JSON.parse(fs.readFileSync(file, "utf8"));
      } catch {
        // A corrupt or hand-edited file must not stop startup; begin fresh.
      }
      this.tasks = Array.isArray(saved.tasks) ? saved.tasks : [];
      this.outbox = Array.isArray(saved.outbox) ? saved.outbox : [];
      // A task left "running" by a crash/restart did not finish; requeue it
      // rather than reporting a result nobody saw. Its batches still need
      // fresh human approval when they run again.
      for (const task of this.tasks)
        if (task.status === "running") task.status = "queued";
    }
  }

  save() {
    if (!this.file) return;
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    const temp = `${this.file}.${process.pid}.tmp`;
    fs.writeFileSync(
      temp,
      JSON.stringify({ tasks: this.tasks, outbox: this.outbox }, null, 2),
      { mode: 0o600 },
    );
    fs.renameSync(temp, this.file);
  }

  addTask(fields) {
    if (fields.idempotencyKey) {
      const existing = this.tasks.find(
        (task) => task.idempotencyKey === fields.idempotencyKey,
      );
      if (existing) return { task: existing, created: false };
    }
    if (this.tasks.filter((t) => ACTIVE.includes(t.status)).length >= 50)
      throw Object.assign(Error("Delegation queue is full (50 active)."), {
        status: 429,
      });
    const task = {
      id: randomUUID(),
      status: "queued",
      createdAt: this.now(),
      updatedAt: this.now(),
      startedAt: null,
      finishedAt: null,
      result: null,
      error: null,
      helpAnswer: null,
      events: [],
      ...fields,
    };
    this.tasks.push(task);
    // Keep history bounded; active tasks are never pruned.
    while (this.tasks.length > MAX_TASKS) {
      const index = this.tasks.findIndex((t) => !ACTIVE.includes(t.status));
      if (index < 0) break;
      this.tasks.splice(index, 1);
    }
    this.save();
    return { task, created: true };
  }

  task(id) {
    return this.tasks.find((task) => task.id === id) ?? null;
  }

  listTasks({ status, limit = 50 } = {}) {
    return this.tasks
      .filter((task) => !status || task.status === status)
      .slice(-Math.min(Math.max(limit, 1), MAX_TASKS))
      .reverse();
  }

  nextQueued() {
    return this.tasks.find((task) => task.status === "queued") ?? null;
  }

  updateTask(id, patch) {
    const task = this.task(id);
    if (!task) return null;
    Object.assign(task, patch, { updatedAt: this.now() });
    this.save();
    return task;
  }

  // Events are summaries only: action batches record which actions ran,
  // never the text typed, so the queue file cannot become a keystroke log.
  addEvent(id, event) {
    const task = this.task(id);
    if (!task) return;
    const summary = { at: this.now(), type: event.type };
    if (event.type === "action")
      summary.actions = (event.steps ?? []).map((step) => step.action);
    else if (event.text) summary.text = String(event.text).slice(0, 500);
    else if (event.message) summary.text = String(event.message).slice(0, 500);
    task.events = [...task.events.slice(-(MAX_EVENTS - 1)), summary];
    task.updatedAt = this.now();
    this.save();
  }

  addHelp(fields) {
    const entry = {
      id: randomUUID(),
      status: "pending",
      createdAt: this.now(),
      answeredAt: null,
      answer: null,
      ...fields,
    };
    this.outbox.push(entry);
    this.save();
    return entry;
  }

  help(id) {
    return this.outbox.find((entry) => entry.id === id) ?? null;
  }

  listHelp({ status, limit = 50 } = {}) {
    return this.outbox
      .filter((entry) => !status || entry.status === status)
      .slice(-Math.min(Math.max(limit, 1), MAX_TASKS))
      .reverse();
  }

  answerHelp(id, answer) {
    const entry = this.help(id);
    if (!entry) return null;
    if (entry.status !== "pending")
      throw Object.assign(Error("Help request already answered."), {
        status: 409,
      });
    entry.status = "answered";
    entry.answer = answer;
    entry.answeredAt = this.now();
    this.save();
    return entry;
  }

  counts() {
    const count = (list, status) =>
      list.filter((entry) => entry.status === status).length;
    return {
      queued: count(this.tasks, "queued"),
      running: count(this.tasks, "running"),
      waiting: count(this.tasks, "waiting"),
      done: count(this.tasks, "done"),
      failed: count(this.tasks, "failed"),
      cancelled: count(this.tasks, "cancelled"),
      outboxPending: count(this.outbox, "pending"),
    };
  }
}

module.exports = { Queue, ACTIVE };
