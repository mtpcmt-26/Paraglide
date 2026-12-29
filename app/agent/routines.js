// Routines: scheduled saved workflows/requests.
//
// A routine is data, not authority: it can start a request on time, but
// gated steps inside still ask the person, exactly as if typed. Missed
// runs (computer asleep, app closed) are skipped rather than replayed in
// a burst, and a routine never overlaps itself.
//
// A routine may also carry a condition: a plain-language test the agent
// checks when the routine is due. Only when it holds does the request run,
// so “watch my screen, if X do this, if no X do nothing” leaves the desktop
// untouched on a “no”. The condition is data here; judging it is the app’s.
const fs = require("node:fs");
const path = require("node:path");
const { saveFile } = require("../save-file");

const namePattern = /^[a-z][a-z0-9-]{0,47}$/;

function validateSchedule(schedule) {
  if (!schedule || typeof schedule !== "object")
    throw Error("A routine needs a schedule.");
  if (schedule.everyMinutes != null) {
    const minutes = schedule.everyMinutes;
    if (!Number.isInteger(minutes) || minutes < 1 || minutes > 10080)
      throw Error("everyMinutes must be a whole number from 1 to 10080.");
    return { everyMinutes: minutes };
  }
  const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(schedule.dailyAt || "");
  if (!match) throw Error('Schedule needs everyMinutes or dailyAt "HH:MM".');
  const days = schedule.days ?? [0, 1, 2, 3, 4, 5, 6];
  if (
    !Array.isArray(days) ||
    !days.length ||
    days.some((day) => !Number.isInteger(day) || day < 0 || day > 6)
  )
    throw Error("days must be weekday numbers 0 (Sunday) to 6.");
  return { dailyAt: schedule.dailyAt, days: [...new Set(days)].sort() };
}

// Next run strictly after `from` (a Date). Local time, like a wall clock.
function nextRun(schedule, from = new Date()) {
  const clean = validateSchedule(schedule);
  if (clean.everyMinutes)
    return new Date(from.getTime() + clean.everyMinutes * 60000);
  const [hour, minute] = clean.dailyAt.split(":").map(Number);
  for (let add = 0; add < 8; add += 1) {
    const candidate = new Date(from);
    candidate.setDate(candidate.getDate() + add);
    candidate.setHours(hour, minute, 0, 0);
    if (candidate > from && clean.days.includes(candidate.getDay()))
      return candidate;
  }
  throw Error("No next run found for this schedule.");
}

class Routines {
  constructor(directory, { now = () => new Date() } = {}) {
    if (!directory) throw Error("Routines need a directory.");
    this.file = path.join(directory, "routines.json");
    this.now = now;
    this.running = new Set();
    this.timer = null;
    this.data = { version: 1, routines: {} };
    if (fs.existsSync(this.file)) {
      let parsed;
      try {
        parsed = JSON.parse(fs.readFileSync(this.file, "utf8"));
      } catch {
        throw Error(
          `Routines file is unreadable and was left untouched: ${this.file}`,
        );
      }
      if (parsed?.version !== 1 || typeof parsed.routines !== "object")
        throw Error(`Routines file has an unknown format: ${this.file}`);
      this.data = parsed;
    }
  }
  save() {
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    saveFile(this.file, JSON.stringify(this.data, null, 2) + "\n");
  }
  add({ name, request, schedule, condition, enabled = true }) {
    const id = String(name || "")
      .trim()
      .toLowerCase()
      .replace(/\s+/g, "-");
    if (!namePattern.test(id))
      throw Error("Use a short routine name with letters, numbers or hyphens.");
    if (Object.hasOwn(this.data.routines, id))
      throw Error("This routine already exists.");
    const text = String(request || "").trim();
    if (!text || text.length > 2000)
      throw Error("A routine needs a request of 1-2000 characters.");
    const gate = String(condition || "").trim();
    if (gate.length > 500)
      throw Error("A condition must be 500 characters or fewer.");
    const clean = validateSchedule(schedule);
    const at = this.now();
    this.data.routines[id] = {
      request: text,
      ...(gate ? { condition: gate } : {}),
      schedule: clean,
      enabled: enabled !== false,
      createdAt: at.toISOString(),
      lastRunAt: null,
      nextRunAt: nextRun(clean, at).toISOString(),
    };
    this.save();
    return this.get(id);
  }
  get(name) {
    const routine = this.data.routines[name];
    return routine ? { name, ...routine } : null;
  }
  list() {
    return Object.keys(this.data.routines)
      .sort()
      .map((name) => this.get(name));
  }
  remove(name) {
    if (!Object.hasOwn(this.data.routines, name)) return false;
    delete this.data.routines[name];
    this.save();
    return true;
  }
  setEnabled(name, enabled) {
    const routine = this.data.routines[name];
    if (!routine) throw Error("Routine not found.");
    routine.enabled = enabled === true;
    if (routine.enabled)
      routine.nextRunAt = nextRun(routine.schedule, this.now()).toISOString();
    this.save();
    return this.get(name);
  }
  due(at = this.now()) {
    return this.list().filter(
      (routine) =>
        routine.enabled &&
        !this.running.has(routine.name) &&
        new Date(routine.nextRunAt) <= at,
    );
  }
  // Run everything due once. nextRunAt advances from *now*, so a weekend
  // asleep produces one run, not a burst of missed ones.
  async runDue(runner, at = this.now()) {
    if (typeof runner !== "function")
      throw Error("runDue needs a runner(routine) function.");
    const results = [];
    for (const routine of this.due(at)) {
      this.running.add(routine.name);
      const stored = this.data.routines[routine.name];
      stored.lastRunAt = at.toISOString();
      stored.nextRunAt = nextRun(stored.schedule, at).toISOString();
      this.save();
      try {
        const result = await runner(routine);
        // Close the loop: the last real answer (or failure) is kept on
        // the routine itself so Settings can show what it did. A runner
        // that returns nothing (condition not met, app busy) leaves the
        // previous lastResult standing.
        const text =
          typeof result === "string" ? result.trim().slice(0, 500) : "";
        if (text) stored.lastResult = { ok: true, text, at: at.toISOString() };
        results.push({ name: routine.name, status: "done", result });
      } catch (error) {
        const text = String(error?.message || error).slice(0, 500);
        stored.lastResult = { ok: false, text, at: at.toISOString() };
        results.push({
          name: routine.name,
          status: "failed",
          error: String(error?.message || error),
        });
      } finally {
        this.save();
        this.running.delete(routine.name);
      }
    }
    return results;
  }
  start(runner, intervalMs = 30000) {
    this.stop();
    this.timer = setInterval(() => {
      this.runDue(runner).catch(() => {});
    }, intervalMs);
    this.timer.unref?.();
    return this;
  }
  stop() {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }
}

module.exports = { Routines, nextRun, validateSchedule };
