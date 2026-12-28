const test = require("node:test");
const assert = require("node:assert/strict");
const {
  glassOptions,
  isTranslucent,
  materialFor,
  setTranslucent,
  trackGlass,
  translucentOn,
  windowsBuild,
} = require("../app/glass");
const { setOption } = require("../app/options");

// A stand-in BrowserWindow that remembers what glass asked of it.
function fakeWindow() {
  const listeners = {};
  return {
    materials: [],
    colors: [],
    scripts: [],
    destroyed: false,
    isDestroyed() {
      return this.destroyed;
    },
    setBackgroundMaterial(material) {
      this.materials.push(material);
    },
    setBackgroundColor(color) {
      this.colors.push(color);
    },
    once(name, fn) {
      listeners[name] = fn;
    },
    close() {
      this.destroyed = true;
      listeners.closed?.();
    },
    webContents: {
      on(name, fn) {
        listeners[name] = fn;
      },
      load() {
        listeners["did-finish-load"]?.();
      },
      executeJavaScript(script) {
        this.owner.scripts.push(script);
        return Promise.resolve();
      },
    },
  };
}
function tracked(options) {
  const win = fakeWindow();
  win.webContents.owner = win;
  trackGlass(win, options);
  return win;
}

test("translucent is on unless the person turned it off", () => {
  assert.equal(translucentOn(undefined), true);
  assert.equal(translucentOn({}), true);
  assert.equal(translucentOn({ translucent: true }), true);
  assert.equal(translucentOn({ translucent: false }), false);
  // The switch and the detailed material choice stay in step.
  assert.deepEqual(setOption({}, "translucent", false), {
    translucent: false,
    themeMaterial: "solid",
  });
  assert.deepEqual(setOption({}, "themeMaterial", "frosted"), {
    themeMaterial: "frosted",
    translucent: true,
  });
  assert.throws(() => setOption({}, "translucent", "yes"));
});

test("the acrylic material is Windows 11 22H2 and later only", () => {
  assert.equal(windowsBuild("10.0.22621"), 22621);
  assert.equal(windowsBuild("10.0.19045"), 19045);
  assert.equal(windowsBuild("nonsense"), 0);
  assert.equal(materialFor("win32", "10.0.22621"), "acrylic");
  assert.equal(materialFor("win32", "10.0.26100"), "acrylic");
  assert.equal(materialFor("win32", "10.0.22000"), null);
  assert.equal(materialFor("win32", "10.0.19045"), null);
  assert.equal(materialFor("darwin", "24.1.0"), null);
  assert.equal(materialFor("linux", "6.8.0"), null);
});

test("glass windows start clear so the material and tint can show", () => {
  setTranslucent(true);
  const options = glassOptions();
  assert.equal(options.backgroundColor, "#00000000");
  assert.equal(options.roundedCorners, true);
  // Never a native material: it fills the rectangular window and leaks
  // sharp corners outside the curved CSS shape, on every platform.
  assert.equal(options.backgroundMaterial, undefined);
  assert.equal(glassOptions({ material: false }).backgroundMaterial, undefined);
  setTranslucent(false);
  assert.equal(glassOptions().backgroundMaterial, undefined);
  setTranslucent(true);
});

test("flipping the setting repaints every open window at once", () => {
  setTranslucent(true);
  const bar = tracked();
  const overlay = tracked({ material: false });
  assert.match(bar.scripts.at(-1), /classList\.toggle\("solid", false\)/);

  setTranslucent(false);
  assert.equal(isTranslucent(), false);
  assert.equal(bar.materials.at(-1), "none");
  assert.match(bar.scripts.at(-1), /classList\.toggle\("solid", true\)/);
  assert.match(overlay.scripts.at(-1), /classList\.toggle\("solid", true\)/);
  // The overlay covers the screen, so it never gets a material.
  assert.deepEqual(overlay.materials, []);

  setTranslucent(true);
  assert.equal(bar.materials.at(-1), "none");
  assert.match(bar.scripts.at(-1), /classList\.toggle\("solid", false\)/);
  bar.close();
  overlay.close();
});

test("a window is painted again when its page finishes loading", () => {
  setTranslucent(false);
  const win = tracked();
  win.scripts.length = 0;
  win.webContents.load();
  assert.match(win.scripts.at(-1), /classList\.toggle\("solid", true\)/);
  win.close();
  setTranslucent(true);
});

test("a closed window is forgotten and a broken one cannot throw", () => {
  setTranslucent(true);
  const win = tracked();
  win.close();
  const before = win.scripts.length;
  setTranslucent(false);
  assert.equal(win.scripts.length, before);

  const broken = fakeWindow();
  broken.webContents.owner = broken;
  broken.setBackgroundMaterial = () => {
    throw Error("no material here");
  };
  broken.webContents.executeJavaScript = () => Promise.reject(Error("gone"));
  assert.doesNotThrow(() => trackGlass(broken));
  assert.doesNotThrow(() => setTranslucent(true));
  broken.close();
});
