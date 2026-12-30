// Custom commands: phrases a person writes in their own JSON file, run
// exactly like the built-in ones. The file is data, not authority: every
// entry becomes the step a model would return and passes the same validate().
// A file that cannot be read turns custom commands off and never stops the app.
const fs = require("node:fs");
const path = require("node:path");
const { spoken } = require("./commands");

// What each action takes from the file. Coordinates would tie a phrase to one
// screen layout, so they stay out.
const fields = { open: "target", type: "text", press: "keys" };

class CustomCommands {
  constructor(directory) {
    if (!directory) throw Error("Custom commands need a directory.");
    this.file = path.join(directory, "custom-commands.json");
    this.at = 0;
    this.entries = [];
    this.problem = "";
  }
  // Reload only when the file changed. The stat is the whole watcher: this
  // codebase has no fs.watch, and a command file changes a few times a year.
  refresh() {
    let at = 0;
    try {
      at = fs.statSync(this.file).mtimeMs;
    } catch {}
    if (at === this.at) return;
    this.at = at;
    this.entries = [];
    this.problem = "";
    if (!at) return;
    let parsed;
    try {
      // Strip a UTF-8 BOM: editors on Windows add one, and JSON.parse rejects it.
      parsed = JSON.parse(
        fs.readFileSync(this.file, "utf8").replace(/^\ufeff/, ""),
      );
    } catch (e) {
      this.problem = e.message;
      console.warn("Could not read custom commands:", e.message);
      return;
    }
    const list = Array.isArray(parsed) ? parsed : parsed?.commands;
    if (!Array.isArray(list)) {
      this.problem = "Expected a list of commands.";
      console.warn("Custom commands: " + this.problem);
      return;
    }
    const seen = new Set();
    for (const [i, entry] of list.entries()) {
      const say = spoken(typeof entry?.say === "string" ? entry.say : "");
      const field = fields[entry?.action];
      const text =
        field && typeof entry[field] === "string" ? entry[field].trim() : "";
      if (!say || !field || !text) {
        console.warn(
          `Custom commands: entry ${i + 1} needs a say, an action of open, type or press, and its text.`,
        );
        continue;
      }
      if (seen.has(say)) {
        console.warn(
          `Custom commands: entry ${i + 1} repeats “${say}”, and the first one wins.`,
        );
        continue;
      }
      seen.add(say);
      this.entries.push({ say, step: { action: entry.action, text } });
    }
  }
  // A typed or spoken phrase, normalized exactly the way commands are.
  match(said) {
    this.refresh();
    const phrase = spoken(said);
    return this.entries.find((e) => e.say === phrase)?.step ?? null;
  }
  // What Settings shows: where the file is, what loaded, and why not.
  state() {
    this.refresh();
    return {
      file: this.file,
      problem: this.problem,
      commands: this.entries.map((e) => ({
        say: e.say,
        action: e.step.action,
      })),
    };
  }
}
module.exports = { CustomCommands };
