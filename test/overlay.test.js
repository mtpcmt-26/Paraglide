// The full-screen overlay marks: pointer peak, tap, boxes, numbers, labels
// and clear. Loaded with just enough of a page around it, like bar-preview.
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const test = require("node:test");
const assert = require("node:assert/strict");

function loadOverlay() {
  const handlers = {};
  function element(tag) {
    const classes = new Set();
    return {
      tag,
      children: [],
      style: {},
      className: "",
      textContent: "",
      innerHTML: "",
      dir: "",
      offsetWidth: 60,
      offsetHeight: 20,
      offsetLeft: 0,
      offsetTop: 0,
      clientLeft: 0,
      clientTop: 0,
      isConnected: false,
      classList: {
        add: (name) => classes.add(name),
        remove: (name) => classes.delete(name),
        toggle: (name, on) => classes[on ? "add" : "delete"](name),
        contains: (name) => classes.has(name),
      },
      append(...nodes) {
        for (const node of nodes) {
          node.isConnected = true;
          this.children.push(node);
        }
      },
      replaceChildren(...nodes) {
        for (const node of this.children) node.isConnected = false;
        this.children = [];
        this.append(...nodes);
      },
      setAttribute() {},
    };
  }
  const body = element("body");
  const sandbox = {
    navigator: { platform: "Win32" },
    innerWidth: 1000,
    innerHeight: 800,
    devicePixelRatio: 2,
    document: {
      body,
      documentElement: element("html"),
      createElement: element,
      createElementNS: (_ns, tag) => element(tag),
    },
    sky: { on: (name, fn) => (handlers[name] = fn) },
  };
  for (const file of ["label.js", "overlay.js"])
    vm.runInNewContext(
      fs.readFileSync(path.join(__dirname, "../app", file), "utf8"),
      sandbox,
      { filename: file },
    );
  return { body, mark: handlers.mark, clear: handlers.clear };
}

test("overlay pointer glides to the exact point and dips on tap", () => {
  const { body, mark } = loadOverlay();
  mark({ action: "pointer", x: 500, y: 250 });
  const peak = body.children.at(-1);
  assert.equal(peak.className, "pointer");
  assert.equal(peak.style.transform, "translate(500px, 200px)");
  // Native pixel offset wins over the 0-1000 grid when supplied.
  mark({ action: "pointer", x: 0, y: 0 }, { x: 300, y: 160 });
  assert.equal(peak.style.transform, "translate(150px, 80px)");
  assert.equal(body.children.length, 1, "same peak is reused");
  mark({ action: "tap" });
  assert.equal(peak.classList.contains("tap"), true);
});

test("overlay box is clamped inside the screen and captioned", () => {
  const { body, mark } = loadOverlay();
  mark({ action: "box", x: 990, y: 10, w: 100, h: 100, text: "Here" });
  const box = body.children.at(-1);
  assert.equal(box.className, "mark box");
  assert.equal(box.style.left, "980px");
  assert.equal(box.style.top, "4px");
  assert.ok(parseFloat(box.style.width) <= 16);
  assert.equal(box.children.at(-1).textContent, "Here");
});

test("overlay numbers replace marks and clear empties the screen", () => {
  const { body, mark, clear } = loadOverlay();
  mark({ action: "box", x: 100, y: 100, w: 50, h: 50 });
  mark({
    action: "numbers",
    points: [
      { x: 10, y: 20 },
      { x: 30, y: 40 },
    ],
  });
  assert.deepEqual(
    body.children.map((c) => c.textContent),
    ["1", "2"],
  );
  assert.equal(body.children[1].style.left, "30px");
  clear();
  assert.equal(body.children.length, 0);
});

test("overlay label points at its coordinate with text kept as text", () => {
  const { body, mark } = loadOverlay();
  mark({ action: "label", x: 500, y: 500, text: "<b>Save</b>" });
  const label = body.children.at(-1);
  assert.equal(label.className, "mark label");
  assert.equal(label.children[0].textContent, "<b>Save</b>");
});
