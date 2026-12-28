// Curved-only UI: no sharp edges anywhere. Locks the CSS audit so a
// square corner, square scrollbar or native rectangular material
// cannot creep back in.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { glassOptions } = require("../app/glass");

const root = path.join(__dirname, "..");
const cssFiles = fs
  .readdirSync(path.join(root, "app"), { recursive: true })
  .filter((name) => name.endsWith(".css"))
  .map((name) => path.join(root, "app", name));

test("no app stylesheet declares a square corner", () => {
  for (const file of cssFiles) {
    const css = fs.readFileSync(file, "utf8");
    assert.doesNotMatch(
      css,
      /border-radius:\s*0(\s|;|\/)/,
      `${path.basename(file)} has a square corner`,
    );
    assert.doesNotMatch(css, /border-radius:\s*0\s+var\(/);
  }
});

test("every surface, control and scrollbar is rounded", () => {
  const ui = fs.readFileSync(path.join(root, "app/ui.css"), "utf8");
  assert.match(ui, /\.surface \{\s*border-radius: var\(--radius-sheet\)/);
  assert.match(ui, /::-webkit-scrollbar-thumb \{[^}]*--radius-pill/);
  assert.match(ui, /::-webkit-scrollbar-track \{[^}]*--radius-pill/);
  assert.match(ui, /\.btn \{\s*border-radius: var\(--radius-pill\)/);
  assert.match(ui, /\.field \{\s*border-radius: var\(--radius-pill\)/);
  const tokens = JSON.parse(
    fs.readFileSync(path.join(root, "design/tokens.json"), "utf8"),
  );
  for (const [name, token] of Object.entries(tokens.radius)) {
    if (name === "pill" || name.startsWith("$")) continue;
    assert.ok(parseFloat(token.$value) >= 10, `${name} radius too sharp`);
    assert.ok(parseFloat(token.windows) >= 10, `${name} windows too sharp`);
  }
});

test("glass never asks for a native rectangular material", () => {
  assert.equal(glassOptions().backgroundMaterial, undefined);
  assert.equal(glassOptions().roundedCorners, true);
  const glass = fs.readFileSync(path.join(root, "app/glass.js"), "utf8");
  assert.doesNotMatch(glass, /backgroundMaterial\s*=\s*"acrylic"/);
  assert.doesNotMatch(glass, /setBackgroundMaterial\(\s*translucent/);
});

test("acrylic is a tinted frost inside the rounded shape", () => {
  const ui = fs.readFileSync(path.join(root, "app/ui.css"), "utf8");
  // Near-opaque tint does the muting; no native rectangular material.
  assert.match(ui, /html\.acrylic \{[^}]*--color-surface-solid\) 9[0-9]%/);
  assert.match(ui, /html\.light\.acrylic \{/);
  // Reduced transparency still wins over acrylic.
  assert.match(
    ui,
    /prefers-reduced-transparency: reduce\)[^{]*\{\s*html\.acrylic,/,
  );
  // Speaking-speed segments share the full width under their label.
  assert.match(ui, /\.seg button \{[^}]*flex: 1;/);
  const settings = fs.readFileSync(path.join(root, "app/settings.js"), "utf8");
  assert.doesNotMatch(settings, /row\(\s*tr\("Speaking speed"\)/);
  // Accent swatches go through choose() so the ring moves at once.
  assert.match(settings, /choose\(\s*h\("\.swatches"/);
});
