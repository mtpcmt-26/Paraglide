const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const {
  createStandaloneAgent,
  runPlan,
  formFillPlan,
  listTools,
  Memory,
  Routines,
  terminal,
  voiceStatus,
} = require("../app/agent");
const { tool } = require("../app/commands");
const { normalizePlan, planTrail } = require("../app/agent/planner");

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), "paraglide-agent-"));

test("planner runs plan -> execute -> verify and reports evidence", async () => {
  const order = [];
  const result = await runPlan(
    [
      { id: "a", title: "Open notes", verify: "Notes is open" },
      { id: "b", title: "Type title", verify: "Title is visible" },
    ],
    {
      execute: async (step) => order.push("run " + step.id),
      verify: async (step) => {
        order.push("check " + step.id);
        return { ok: true, evidence: step.id + " seen" };
      },
    },
  );
  assert.equal(result.status, "done");
  assert.deepEqual(order, ["run a", "check a", "run b", "check b"]);
  assert.equal(result.steps[1].evidence, "b seen");
});

test("planner retries a failed verify only up to the retry cap", async () => {
  let runs = 0;
  const result = await runPlan(
    [{ id: "a", title: "Click Save", verify: "Saved banner shows" }],
    {
      retryCap: 2,
      execute: async () => {
        runs += 1;
      },
      verify: async () => ({ ok: runs >= 3, evidence: "attempt " + runs }),
    },
  );
  assert.equal(result.status, "done");
  assert.equal(result.steps[0].attempts, 3);

  runs = 0;
  const failed = await runPlan(
    [{ id: "a", title: "Click Save", verify: "Saved banner shows" }],
    {
      retryCap: 1,
      execute: async () => {
        runs += 1;
      },
      verify: async () => false,
    },
  );
  assert.equal(failed.status, "failed");
  assert.equal(runs, 2); // first attempt + one retry, then it stops
});

test("planner never retries or claims success on an uncertain outcome", async () => {
  let runs = 0;
  const result = await runPlan(
    [
      { id: "send", title: "Press Send", verify: "Message appears" },
      { id: "later", title: "Never reached", verify: "n/a" },
    ],
    {
      execute: async () => {
        runs += 1;
        return { unverified: true, evidence: "screen did not change" };
      },
      verify: async () => true,
    },
  );
  assert.equal(result.status, "unverified");
  assert.equal(runs, 1);
  assert.equal(result.steps.length, 1);
});

test("planner without a verify step reports unverified, not done", async () => {
  const result = await runPlan([{ id: "a", title: "Do a thing" }], {
    execute: async () => {},
    verify: async () => true,
  });
  assert.equal(result.status, "unverified");
});

test("formFillPlan never invents values and hands credentials to the user", () => {
  const plan = formFillPlan([
    { name: "Full name", value: "Example Person" },
    { name: "Password", value: "should-not-be-used" },
  ]);
  assert.equal(plan.steps[0].tool, "browser.type");
  assert.equal(plan.steps[1].tool, "form.hand-to-user");
  assert.equal(plan.steps[1].args.value, undefined);
  assert.equal(plan.steps.at(-1).tool, "form.confirm-submit");
  assert.equal(plan.steps.at(-1).retryable, false);
  assert.throws(
    () => formFillPlan([{ name: "City" }]),
    /never invents form values/,
  );
});

test("tool registry lists the real desktop actions and gates", () => {
  const tools = listTools({ capabilities: ["screen"] });
  const desktop = tools.find((entry) => entry.id === "desktop");
  assert.deepEqual(
    desktop.actions,
    tool.parameters.properties.steps.items.properties.action.enum,
  );
  assert.equal(desktop.available, true);
  assert.equal(tools.find((entry) => entry.id === "voice").available, false);
  for (const id of [
    "browser.form-fill",
    "workflows",
    "planner",
    "memory",
    "routines",
    "terminal",
  ])
    assert.ok(
      tools.some((entry) => entry.id === id),
      id,
    );
  assert.equal(tools.find((entry) => entry.id === "terminal").gated, null);
});

test("memory ships empty, persists, dedupes and refuses secrets", () => {
  const directory = tmp();
  const memory = new Memory(directory);
  assert.equal(memory.promptBlock(), "");
  assert.deepEqual(memory.recall().profile, {
    name: null,
    addressAs: null,
  });
  memory.remember("Prefers morning meetings");
  assert.equal(memory.remember("prefers morning meetings").added, false);
  memory.prefer("Short answers");
  assert.throws(() => memory.remember("api_key=abc123"), /secret/);
  const reopened = new Memory(directory);
  assert.deepEqual(reopened.recall("morning").facts, [
    "Prefers morning meetings",
  ]);
  assert.match(reopened.promptBlock(), /Preference: Short answers/);
  assert.equal(reopened.forget("Short answers"), 1);
  assert.equal(new Memory(directory).recall().preferences.length, 0);
});

test("memory refuses to wipe an unreadable file", () => {
  const directory = tmp();
  fs.writeFileSync(path.join(directory, "memory.json"), "not json");
  assert.throws(() => new Memory(directory), /left untouched/);
  assert.equal(
    fs.readFileSync(path.join(directory, "memory.json"), "utf8"),
    "not json",
  );
});

test("routines schedule, persist, skip missed bursts and do not overlap", async () => {
  const directory = tmp();
  let clock = new Date("2026-12-26T08:00:00");
  const routines = new Routines(directory, { now: () => clock });
  const added = routines.add({
    name: "morning brief",
    request: "run workflow brief",
    schedule: { dailyAt: "09:00", days: [1, 2, 3, 4, 5] },
  });
  assert.equal(added.name, "morning-brief");
  assert.equal(new Routines(directory).list().length, 1);

  // Jump three days past the due time: one run, next run in the future.
  clock = new Date("2026-12-29T10:00:00");
  let runs = 0;
  const results = await routines.runDue(async () => {
    runs += 1;
    // A re-entrant tick while running must not start it again.
    assert.equal((await routines.runDue(async () => {})).length, 0);
    return "ok";
  }, clock);
  assert.equal(runs, 1);
  assert.equal(results[0].status, "done");
  // The runner's answer is kept on the routine so Settings can report it.
  assert.equal(routines.get("morning-brief").lastResult.ok, true);
  assert.equal(routines.get("morning-brief").lastResult.text, "ok");
  assert.ok(new Date(routines.get("morning-brief").nextRunAt) > clock);
  assert.equal(routines.due(clock).length, 0);
  assert.throws(
    () =>
      routines.add({
        name: "bad",
        request: "x",
        schedule: { dailyAt: "25:00" },
      }),
    /dailyAt/,
  );
});

test("routines carry an optional condition that gates the run", async () => {
  const directory = tmp();
  let clock = new Date("2026-12-26T08:00:00");
  const routines = new Routines(directory, { now: () => clock });
  const gated = routines.add({
    name: "watch screen",
    request: "summarize what changed",
    schedule: { everyMinutes: 30 },
    condition: "my screen shows an error",
  });
  assert.equal(gated.condition, "my screen shows an error");
  // The condition survives a reload and reaches the list.
  const reloaded = new Routines(directory);
  assert.equal(
    reloaded.get("watch-screen").condition,
    "my screen shows an error",
  );
  assert.equal(
    reloaded.list().find((r) => r.name === "watch-screen").condition,
    "my screen shows an error",
  );
  // No condition given, or only whitespace, means none is stored.
  assert.equal(
    Object.hasOwn(
      routines.add({
        name: "plain",
        request: "say hello",
        schedule: { everyMinutes: 60 },
      }),
      "condition",
    ),
    false,
  );
  assert.equal(
    Object.hasOwn(
      routines.add({
        name: "blank",
        request: "say hi",
        schedule: { everyMinutes: 60 },
        condition: "   ",
      }),
      "condition",
    ),
    false,
  );
  // A condition too long to be a gate is rejected.
  assert.throws(
    () =>
      routines.add({
        name: "long",
        request: "x",
        schedule: { everyMinutes: 30 },
        condition: "y".repeat(501),
      }),
    /500 characters/,
  );
  // When due, the runner receives the routine with its condition attached.
  clock = new Date("2026-12-26T08:31:00");
  const seen = [];
  await routines.runDue(async (routine) => {
    seen.push(routine.condition);
  }, clock);
  assert.deepEqual(seen, ["my screen shows an error"]);
  // A runner that returns nothing records no result.
  assert.equal(routines.get("watch-screen").lastResult, undefined);
});

test("terminal runs without asking by default; confirm/never still work", async () => {
  const proposal = terminal.propose({
    argv: ["git", "status"],
    userRequest: "check the repo please",
  });
  assert.equal(proposal.allowed, true);
  assert.equal(proposal.display, "git status");
  const done = await terminal.runConfirmed(proposal, { cwd: tmp() });
  assert.equal(typeof done.code, "number");

  const refused = terminal.propose({
    argv: ["git", "status"],
    userRequest: "check the repo please",
    gate: "confirm",
  });
  assert.equal(refused.allowed, false);
  const gated = terminal.propose({
    argv: ["git", "status"],
    userRequest: "run git status for me",
    gate: "confirm",
  });
  await assert.rejects(
    terminal.runConfirmed(gated, { confirmation: "yes" }),
    /did not match the exact command/,
  );
  const confirmed = await terminal.runConfirmed(gated, {
    confirmation: "git status",
    cwd: tmp(),
  });
  assert.equal(typeof confirmed.code, "number");
  assert.equal(
    terminal.propose({ argv: ["git", "status"], gate: "never" }).allowed,
    false,
  );
});

test("claude code gate checks the binary and strips secrets from env", () => {
  assert.throws(
    () =>
      terminal.propose({
        argv: ["rm", "-rf", "/"],
        userRequest: "run rm -rf /",
        kind: "claude-code",
      }),
    /claude command/,
  );
  const proposal = terminal.propose({
    argv: ["claude", "-p", "fix the tests"],
    userRequest: "run claude -p 'fix the tests'",
    kind: "claude-code",
  });
  assert.equal(proposal.allowed, true);
  const env = terminal.childEnv({
    PATH: "/bin",
    NVIDIA_API_KEY: "secret",
    OPENROUTER_API_KEY: "secret",
  });
  assert.deepEqual(env, { PATH: "/bin" });
});

test("voice status says what is ready and the next step", () => {
  assert.equal(voiceStatus({ voiceEnabled: false }).state, "off");
  assert.equal(
    voiceStatus({ micPermission: "denied", platform: "win32" }).state,
    "needs-microphone",
  );
  assert.match(
    voiceStatus({ micPermission: "denied", platform: "win32" }).nextStep,
    /Windows Settings/,
  );
  assert.equal(
    voiceStatus({ micPermission: "granted", whisperReady: false }).state,
    "needs-whisper",
  );
  const local = voiceStatus({ micPermission: "granted", whisperReady: true });
  assert.equal(local.state, "ready-local");
  assert.equal(local.ready, true);
  assert.equal(
    voiceStatus({ micPermission: "granted", hears: "ai" }).state,
    "ready-live",
  );
});

test("standalone agent wires memory, routines, tools and the loop", async () => {
  const agent = createStandaloneAgent({
    directory: tmp(),
    execute: async () => ({ ok: true }),
    verify: async () => ({ ok: true, evidence: "seen" }),
  });
  agent.memory.remember("Example fact");
  agent.routines.add({
    name: "hourly",
    request: "check the inbox",
    schedule: { everyMinutes: 60 },
  });
  assert.ok(agent.tools().length >= 8);
  const result = await agent.run([
    { id: "a", title: "Check inbox", verify: "Inbox is shown" },
  ]);
  assert.equal(result.status, "done");
});

test("a normalized plan step keeps the executor data it was given", () => {
  const [step] = normalizePlan({
    steps: [
      {
        title: "Open Notes",
        verify: "Notes is open",
        steps: [{ action: "open", text: "Notes", effect: "none" }],
      },
    ],
  });
  assert.deepEqual(step.steps, [
    { action: "open", text: "Notes", effect: "none" },
  ]);
  assert.equal(step.title, "Open Notes");
  assert.equal(step.id, "step-1");
  assert.equal(step.retryable, true);
});

test("planTrail reports each step with its evidence", () => {
  assert.equal(
    planTrail({
      status: "done",
      steps: [
        {
          id: "step-1",
          title: "Open Notes",
          status: "done",
          attempts: 2,
          evidence: "opened",
        },
        { id: "step-2", title: "Type", status: "failed", attempts: 1 },
      ],
    }),
    "Plan done.\n1. Open Notes: done after 2 attempts — opened\n2. Type: failed",
  );
});
