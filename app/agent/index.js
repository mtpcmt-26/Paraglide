// Standalone agent layer: plan/execute/verify, tool registry, local
// memory, routines, gated terminal/Claude Code and voice status, wired
// together without the GUI. The Electron app supplies execute/verify
// backed by its desktop guard; scripts and tests can supply their own.
const { runPlan, formFillPlan } = require("./planner");
const { listTools, describeTools } = require("./tools");
const { Memory, looksLikeSecret } = require("./memory");
const { Routines } = require("./routines");
const { Tasks } = require("./tasks");
const terminal = require("./terminal");
const { voiceStatus } = require("./voice-status");

function createStandaloneAgent({ directory, execute, verify, retryCap } = {}) {
  if (!directory)
    throw Error(
      "createStandaloneAgent needs a directory for memory and routines " +
        "(the app passes its userData folder).",
    );
  const memory = new Memory(directory);
  const routines = new Routines(directory);
  const tasks = new Tasks(directory);
  return {
    memory,
    // Bounded, injection-safe recall for a system prompt; "" when empty.
    memoryPromptBlock: (query) => memory.promptBlock(query),
    routines,
    tasks,
    tools: (options) => listTools(options),
    describeTools,
    voiceStatus,
    terminal,
    formFillPlan,
    run: (plan, options = {}) =>
      runPlan(plan, { execute, verify, retryCap, ...options }),
    // A routine firing only starts the request; gated steps still ask.
    startRoutines: (runner) =>
      routines.start(
        runner ||
          ((routine) =>
            runPlan(
              [
                {
                  id: "routine",
                  title: routine.request,
                  tool: "request",
                  verify: "The request finished and its result was seen",
                  retryable: false,
                },
              ],
              { execute, verify, retryCap: 0 },
            )),
      ),
    stopRoutines: () => routines.stop(),
  };
}

module.exports = {
  createStandaloneAgent,
  runPlan,
  formFillPlan,
  listTools,
  describeTools,
  Memory,
  looksLikeSecret,
  Routines,
  Tasks,
  terminal,
  voiceStatus,
};
