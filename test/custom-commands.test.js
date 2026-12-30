const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { CustomCommands } = require("../app/custom-commands");
const { LocalCommands } = require("../app/commands");

function temp(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "paraglide-custom-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}
let stamp = 0;
const write = (dir, data) => {
  const file = path.join(dir, "custom-commands.json");
  fs.writeFileSync(
    file,
    typeof data === "string" ? data : JSON.stringify(data),
  );
  // Filesystems can round mtimes to the same instant; every write gets its own.
  const at = new Date(1e12 + ++stamp * 1000);
  fs.utimesSync(file, at, at);
};

test("a saved phrase runs like a built-in command", (t) => {
  const dir = temp(t);
  write(dir, {
    commands: [
      { say: "open my stuff", action: "open", target: dir },
      { say: "type my email", action: "type", text: "user@example.com" },
      { say: "press save", action: "press", keys: "primary+s" },
    ],
  });
  const custom = new CustomCommands(dir);
  assert.deepEqual(custom.match("open my stuff"), {
    action: "open",
    text: dir,
  });
  assert.deepEqual(custom.match("type my email"), {
    action: "type",
    text: "user@example.com",
  });
  assert.deepEqual(custom.match("press save"), {
    action: "press",
    text: "primary+s",
  });
  assert.equal(custom.match("open my stuf"), null);
  const state = custom.state();
  assert.equal(state.file, path.join(dir, "custom-commands.json"));
  assert.equal(state.problem, "");
  assert.deepEqual(state.commands, [
    { say: "open my stuff", action: "open" },
    { say: "type my email", action: "type" },
    { say: "press save", action: "press" },
  ]);
});

test("say matches the way speech is matched", (t) => {
  const dir = temp(t);
  write(dir, {
    commands: [{ say: "Open My Stuff", action: "type", text: "hi" }],
  });
  const custom = new CustomCommands(dir);
  for (const said of [
    "open my stuff",
    "OPEN MY STUFF.",
    "Hey Paraglide, open my stuff",
    "Please open my stuff",
    "Could you open my stuff",
    "  open   my  stuff  ",
  ])
    assert.deepEqual(custom.match(said), { action: "type", text: "hi" }, said);
});

test("a bare list also works", (t) => {
  const dir = temp(t);
  write(dir, [{ say: "go", action: "press", keys: "escape" }]);
  assert.deepEqual(new CustomCommands(dir).match("go"), {
    action: "press",
    text: "escape",
  });
});

test("a file that cannot be read turns custom commands off", (t) => {
  const dir = temp(t);
  write(dir, "{oops");
  const custom = new CustomCommands(dir);
  assert.equal(custom.match("open my stuff"), null);
  assert.ok(custom.problem);
  write(dir, {});
  assert.equal(custom.match("anything"), null);
  assert.equal(custom.problem, "Expected a list of commands.");
  fs.rmSync(path.join(dir, "custom-commands.json"));
  assert.equal(custom.match("anything"), null);
  assert.equal(custom.problem, "");
});

test("a UTF-8 BOM does not break the file", (t) => {
  const dir = temp(t);
  write(
    dir,
    "\ufeff" + JSON.stringify([{ say: "go", action: "type", text: "hi" }]),
  );
  assert.deepEqual(new CustomCommands(dir).match("go"), {
    action: "type",
    text: "hi",
  });
});

test("bad entries are skipped and the first duplicate wins", (t) => {
  const dir = temp(t);
  write(dir, {
    commands: [
      { action: "type", text: "no say" },
      { say: "go", action: "click", target: "x" },
      { say: "go", action: "type", text: "second" },
      { say: "five", action: "type", text: 5 },
      { say: "first", action: "type", text: "first one" },
      { say: "go", action: "type", text: "third" },
    ],
  });
  const custom = new CustomCommands(dir);
  assert.deepEqual(custom.match("go"), { action: "type", text: "second" });
  assert.equal(custom.match("five"), null);
  assert.deepEqual(custom.match("first"), {
    action: "type",
    text: "first one",
  });
  assert.equal(custom.state().commands.length, 2);
});

test("edits are picked up without a restart", (t) => {
  const dir = temp(t);
  const custom = new CustomCommands(dir);
  assert.equal(custom.match("go"), null);
  write(dir, [{ say: "go", action: "type", text: "one" }]);
  assert.deepEqual(custom.match("go"), {
    action: "type",
    text: "one",
  });
  write(dir, [{ say: "go", action: "type", text: "two" }]);
  assert.deepEqual(custom.match("go"), {
    action: "type",
    text: "two",
  });
  fs.rmSync(path.join(dir, "custom-commands.json"));
  assert.equal(custom.match("go"), null);
});

test("custom phrases outrank built-ins, and follow-ups outrank custom", (t) => {
  const dir = temp(t);
  write(dir, {
    commands: [
      { say: "scroll down", action: "type", text: "hi" },
      { say: "a little more", action: "type", text: "yo" },
    ],
  });
  const lc = new LocalCommands(() => 1000, new CustomCommands(dir));
  assert.deepEqual(lc.match("scroll down"), { action: "type", text: "hi" });
  lc.completed({ action: "scroll", dy: -200 });
  assert.deepEqual(lc.peek("a little more"), { action: "scroll", dy: -200 });
});

test("no file is normal", (t) => {
  const dir = temp(t);
  const custom = new CustomCommands(dir);
  assert.equal(custom.match("open my stuff"), null);
  const state = custom.state();
  assert.equal(state.problem, "");
  assert.deepEqual(state.commands, []);
});

test("custom commands need a directory", () => {
  assert.throws(() => new CustomCommands(""), /directory/);
});
