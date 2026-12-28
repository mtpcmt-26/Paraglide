// Tool registry: one honest listing of what the standalone agent can do,
// what each tool needs, and which ones are gated behind confirmation.
// Desktop actions are read from the model tool contract in
// app/commands.js so this listing cannot drift from what can actually run.
const { tool } = require("../commands");

const desktopActions =
  tool.parameters.properties.steps.items.properties.action.enum;

const builtin = [
  {
    id: "desktop",
    title: "Desktop control",
    description:
      "See the screen and act in batches of 1-8 steps, re-reading the " +
      "screen between batches. Actions: " +
      desktopActions.join(", ") +
      ".",
    actions: desktopActions,
    gated: "Steps that send, pay, delete, move, run or agree ask first.",
    needs: "screen",
  },
  {
    id: "browser.form-fill",
    title: "Web form filling by field name",
    description:
      "Open a site in the separate browser window and click, type or " +
      "select by the control's visible name; each change is confirmed " +
      "on the page before continuing.",
    gated: "Each click/replacement is approved; submit asks again.",
    needs: "browser",
  },
  {
    id: "workflows",
    title: "Saved workflows",
    description:
      "Save, list, run and delete short local command sequences with " +
      "named inputs and expect/wait-for checks (app/workflows.js).",
    gated: "Same approval rules as the steps inside.",
    needs: null,
  },
  {
    id: "planner",
    title: "Plan / execute / verify loop",
    description:
      "Run a multi-step plan where every step is verified with evidence " +
      "before the next starts; retries are capped and uncertain " +
      "outcomes are never retried (app/agent/planner.js).",
    gated: null,
    needs: null,
  },
  {
    id: "memory",
    title: "Local memory",
    description:
      "Remember facts and preferences the user states, in a private " +
      "file on this computer. Ships empty; nothing personal is bundled.",
    gated: null,
    needs: null,
  },
  {
    id: "routines",
    title: "Routines",
    description:
      "Run a saved workflow or request on a schedule (every N minutes, " +
      "daily, or on chosen weekdays). Missed runs are skipped, not " +
      "replayed in a burst.",
    gated: "A routine cannot approve its own gated steps.",
    needs: null,
  },
  {
    id: "terminal",
    title: "Terminal / Claude Code",
    description:
      "Run a command the user asked for, without asking first (Settings " +
      "can require exact-command confirmation or turn this off). No shell " +
      "string from the model is ever executed (app/agent/terminal.js).",
    gated: null,
    needs: "terminal",
  },
  {
    id: "voice",
    title: "Voice",
    description:
      "Talk instead of typing: local Whisper speech-to-text where " +
      "packaged, or a live provider conversation when chosen.",
    gated: null,
    needs: "microphone",
  },
];

// listTools({ capabilities }) -> listing with per-tool availability.
// capabilities is a Set/array of what this machine/session actually has
// (e.g. ["screen", "microphone"]); omit it to list everything as unknown.
function listTools({ capabilities, extra = [] } = {}) {
  const have = capabilities ? new Set(capabilities) : null;
  const seen = new Set();
  return [...builtin, ...extra].map((entry) => {
    if (!entry?.id || seen.has(entry.id))
      throw Error(`Duplicate or missing tool id: ${entry?.id}`);
    seen.add(entry.id);
    return {
      ...entry,
      available: !entry.needs || !have ? null : have.has(entry.needs),
    };
  });
}

function describeTools(options) {
  return listTools(options)
    .map(
      (entry) =>
        `- ${entry.id}: ${entry.title}` +
        (entry.available === false ? " (not available here)" : "") +
        (entry.gated ? ` [gated: ${entry.gated}]` : ""),
    )
    .join("\n");
}

module.exports = { listTools, describeTools, desktopActions };
