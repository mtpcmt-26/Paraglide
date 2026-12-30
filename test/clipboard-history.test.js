const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const {
  ClipboardHistory,
  clipboardCommand,
} = require("../app/clipboard-history");

function temp(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "paraglide-clip-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}
const never = async () => null;

test("an added entry persists and reloads", (t) => {
  const dir = temp(t);
  const history = new ClipboardHistory(dir, never);
  history.add("hello");
  const again = new ClipboardHistory(dir, never);
  assert.equal(again.latest(), "hello");
});

test("the newest entry alone is not added twice", (t) => {
  const dir = temp(t);
  const history = new ClipboardHistory(dir, never);
  history.add("x");
  history.add("x");
  history.add("y");
  history.add("x");
  assert.deepEqual(history.list(), ["x", "y", "x"]);
});

test("empty and whitespace-only copies are skipped", (t) => {
  const dir = temp(t);
  const history = new ClipboardHistory(dir, never);
  history.add("");
  history.add("   ");
  assert.deepEqual(history.list(), []);
  assert.equal(history.latest(), null);
});

test("windows line endings are normalized", (t) => {
  const dir = temp(t);
  const history = new ClipboardHistory(dir, never);
  history.add("a\r\nb");
  assert.equal(history.latest(), "a\nb");
});

test("the history keeps the 50 newest entries", (t) => {
  const dir = temp(t);
  const history = new ClipboardHistory(dir, never);
  for (let i = 1; i <= 60; i++) history.add("entry " + i);
  const list = history.list();
  assert.equal(list.length, 50);
  assert.equal(list[0], "entry 60");
  assert.equal(list[49], "entry 11");
});

test("poll records what the reader returns", async (t) => {
  const dir = temp(t);
  const history = new ClipboardHistory(dir, async () => "copied text");
  await history.poll();
  assert.equal(history.latest(), "copied text");
});

test("poll skips a null clipboard and a failing read", async (t) => {
  const dir = temp(t);
  const quiet = new ClipboardHistory(dir, async () => null);
  await quiet.poll();
  assert.deepEqual(quiet.list(), []);
  let broken = true;
  const history = new ClipboardHistory(dir, async () => {
    if (broken) throw Error("Clipboard timed out");
    return "after";
  });
  await history.poll();
  assert.deepEqual(history.list(), []);
  broken = false;
  await history.poll();
  assert.equal(history.latest(), "after");
});

test("one stalled poll blocks the next", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "paraglide-clip-"));
  let calls = 0;
  const read = () => {
    calls += 1;
    return new Promise((resolve) => setTimeout(() => resolve("x"), 10));
  };
  const history = new ClipboardHistory(dir, read);
  await Promise.all([history.poll(), history.poll()]);
  assert.equal(calls, 1);
  fs.rmSync(dir, { recursive: true, force: true });
});

test("search is case-insensitive and bounded", (t) => {
  const dir = temp(t);
  const history = new ClipboardHistory(dir, never);
  history.add("banana");
  history.add("Apple pie");
  history.add("apricot");
  assert.deepEqual(history.search("apple"), ["Apple pie"]);
  assert.deepEqual(history.search("ap", 2), ["apricot", "Apple pie"]);
  assert.deepEqual(history.search(""), ["apricot", "Apple pie", "banana"]);
  assert.deepEqual(history.search("zebra"), []);
});

test("a corrupt file starts fresh instead of refusing to load", (t) => {
  const dir = temp(t);
  fs.writeFileSync(path.join(dir, "clipboard-history.json"), "{ not json");
  const history = new ClipboardHistory(dir, never);
  assert.equal(history.latest(), null);
  history.add("new start");
  assert.equal(new ClipboardHistory(dir, never).latest(), "new start");
});

test("the command matcher reads the phrases people say", () => {
  assert.deepEqual(clipboardCommand("paste what I copied"), {
    kind: "paste",
    query: null,
  });
  assert.deepEqual(clipboardCommand("Paste what I copied earlier."), {
    kind: "paste",
    query: null,
  });
  assert.deepEqual(clipboardCommand("paste the last thing I copied"), {
    kind: "paste",
    query: null,
  });
  assert.deepEqual(clipboardCommand("paste my clipboard"), {
    kind: "paste",
    query: null,
  });
  assert.deepEqual(clipboardCommand("paste what I copied about invoices"), {
    kind: "paste",
    query: "invoices",
  });
  assert.deepEqual(
    clipboardCommand("paste what I copied with the word urgent"),
    {
      kind: "paste",
      query: "urgent",
    },
  );
  assert.deepEqual(clipboardCommand("clipboard history"), {
    kind: "list",
    query: null,
  });
  assert.deepEqual(clipboardCommand("show my clipboard history"), {
    kind: "list",
    query: null,
  });
  assert.deepEqual(clipboardCommand("what did I copy"), {
    kind: "list",
    query: null,
  });
  assert.deepEqual(clipboardCommand("what have I copied recently"), {
    kind: "list",
    query: null,
  });
  assert.deepEqual(clipboardCommand("clipboard"), {
    kind: "list",
    query: null,
  });
  assert.deepEqual(clipboardCommand("what did I copy about invoices"), {
    kind: "list",
    query: "invoices",
  });
  assert.deepEqual(clipboardCommand("clipboard history with invoices"), {
    kind: "list",
    query: "invoices",
  });
});

test("the command matcher leaves other requests alone", () => {
  assert.equal(clipboardCommand("paste this text"), null);
  assert.equal(clipboardCommand("copy that"), null);
  assert.equal(clipboardCommand("paste hello world"), null);
  assert.equal(clipboardCommand("open clipboard manager"), null);
  assert.equal(
    clipboardCommand("paste what I copied and then type more"),
    null,
  );
  assert.equal(clipboardCommand("remember to buy milk"), null);
  assert.equal(clipboardCommand(""), null);
});
