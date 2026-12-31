// Quiet homework commands: save a named browser routine, then run it by name.
// A pure parser with no UI and no store, so it can be tested on its own and
// reused by the bar. Everything here is a string match; nothing is thrown at
// the caller except from parseSteps, which reports a bad step to the person.
//
//   task homework: open https://school.example/hw | click "Calc 2" | type answer = 42
//   do homework            (also: run homework, do my homework, run task homework)
//   what tasks do you have (also: list tasks, show tasks)
//   forget task homework   (also: delete task, remove task)

// Same slug tasks.add uses, so "do X" finds the task saved as "task X:".
const slug = (name) =>
  String(name || "")
    .trim()
    .toLowerCase()
    .replace(/\s+/g, "-");
const namePattern = /^[a-z][a-z0-9-]{0,47}$/;

const savePattern = /^(?:save\s+)?task\s+(.+?)\s*:\s*(.+)$/i;
const runPattern = /^(?:do|run)\s+(?:my\s+|the\s+)?(?:task\s+)?(.+)$/i;
const removePattern =
  /^(?:forget|delete|remove)\s+(?:(?:my|the|saved)\s+)*task\s+(.+?)[.!]?$/i;
const listPattern =
  /^(?:(?:list|show)\s+(?:my\s+|the\s+)?(?:saved\s+)?tasks|what\s+(?:are\s+)?(?:my\s+|the\s+)?tasks(?:\s+do\s+(?:you|i)\s+have)?)\??$/i;

// One bar step becomes one plan step. Each carries a verify description so
// runPlan advances past it instead of stopping at "unverified" (planner.js).
function parseStep(chunk) {
  const match = /^(open|click|type|select)\b/i.exec(chunk);
  if (!match)
    throw Error(
      `Task step "${chunk}" must start with open, click, type or select.`,
    );
  const verb = match[1].toLowerCase();
  const rest = chunk.slice(verb.length).trim();
  if (!rest) throw Error(`Task step "${chunk}" is missing its target.`);
  if (verb === "open") {
    if (!/^https:\/\//i.test(rest))
      throw Error(`Open needs an https:// address: "${chunk}".`);
    return {
      tool: "browser.open",
      args: { url: rest },
      verify: "The page finished loading",
    };
  }
  if (verb === "click")
    return {
      tool: "browser.click",
      args: { name: rest },
      verify: `"${rest}" was clicked`,
    };
  const eq = rest.indexOf("=");
  if (eq < 0) throw Error(`Type and select need "name = text": "${chunk}".`);
  const name = rest.slice(0, eq).trim();
  const text = rest.slice(eq + 1).trim();
  if (!name || !text)
    throw Error(`Type and select need "name = text": "${chunk}".`);
  return {
    tool: verb === "type" ? "browser.type" : "browser.select",
    args: { name, text },
    verify:
      verb === "type"
        ? `"${name}" shows the text that was typed`
        : `"${name}" shows "${text}"`,
  };
}

function parseSteps(spec) {
  return String(spec)
    .split("|")
    .map((chunk) => chunk.trim())
    .filter(Boolean)
    .map(parseStep);
}

// Match a whole bar command to a task action, or null to let the model handle
// it. Never throws. A run name is slugified and validated here so "do X" only
// ever asks for a task that could exist.
function taskCommand(input) {
  const text = String(input || "").trim();
  if (!text) return null;
  if (listPattern.test(text)) return { action: "list" };
  const save = savePattern.exec(text);
  if (save) return { action: "save", name: save[1].trim(), spec: save[2] };
  const remove = removePattern.exec(text);
  if (remove) return { action: "remove", name: slug(remove[1]) };
  const run = runPattern.exec(text);
  if (run) {
    const name = slug(run[1].replace(/[.!?,;:]+$/, ""));
    return namePattern.test(name) ? { action: "run", name } : null;
  }
  return null;
}

module.exports = { taskCommand, parseSteps, parseStep, slug };
