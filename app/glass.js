// Translucent "frosted glass" windows, on by default.
//
// Every Paraglide surface is drawn in CSS inside a frameless, transparent
// window, so the rounded shape and the soft shadow keep working everywhere.
// The native Windows acrylic backdrop material is deliberately NOT used:
// it fills the whole rectangular window (with only the system's small
// ~8px corner preference, and no rounded mask Electron can apply on
// Windows), leaking sharp square corners and a rectangular slab outside
// Paraglide's 26px curved CSS pill/sheet shape and its shadow margin.
// True desktop blur and the rounded shape cannot both be had here, so
// rounded wins: "Acrylic" is a tinted frost — a near-opaque tint with a
// faint accent sheen (app/ui.css) that mutes the desktop to a soft wash.
// CSS backdrop-filter alone cannot blur the desktop behind a transparent
// window, so the tint does the work. Turning Translucent off swaps the
// CSS to a solid surface, live, in every open window.
//
// macOS vibrancy is deliberately not used: Electron masks a frameless
// vibrant window to a 5 px corner, which would leave frosted crescents
// outside Paraglide's much rounder corners.
const os = require("node:os");

let nativeTheme;
try {
  ({ nativeTheme } = require("electron"));
} catch {
  // Plain Node (tests). There is no theme to steer.
}

let translucent = true;
// "acrylic" is the strongest CSS frost; "frosted" a lighter tint and
// blur; "solid" is opaque. None uses a native rectangular material.
let materialChoice = "acrylic";
const windows = new Map();

// On unless the person turned it off. Old preferences have no value yet.
function translucentOn(config) {
  return !config || config.translucent !== false;
}

function isTranslucent() {
  return translucent;
}

function currentMaterial() {
  return materialChoice;
}

// The material a saved config asks for. Older preferences only have
// the Translucent switch.
function materialOn(config) {
  if (["acrylic", "frosted", "solid"].includes(config?.themeMaterial))
    return config.themeMaterial;
  return config?.translucent === false ? "solid" : "acrylic";
}

// "10.0.22621" is Windows 11 22H2, the first release whose system backdrop
// materials Electron can ask for.
function windowsBuild(release = os.release()) {
  return Number(String(release).split(".")[2]) || 0;
}

function materialFor(platform = process.platform, release) {
  return platform === "win32" && windowsBuild(release) >= 22621
    ? "acrylic"
    : null;
}

// Constructor options for a glass window. `transparent: true` stays with the
// caller: it is creation-time only, and keeping it is what lets the setting
// flip live and keeps the CSS corners shaping the window.
function glassOptions() {
  // No backgroundMaterial ever: see the header. roundedCorners stays so
  // the OS window itself is never square-cornered either.
  return { backgroundColor: "#00000000", roundedCorners: true };
}

function paint(win) {
  if (!win || win.isDestroyed?.()) return;
  const { material } = windows.get(win) || {};
  try {
    // Always clear any native material an older build may have set, so
    // no rectangular acrylic can leak sharp corners around the CSS shape.
    if (material && typeof win.setBackgroundMaterial === "function")
      win.setBackgroundMaterial("none");
  } catch {
    // No material on this system. The CSS tint still applies.
  }
  try {
    win.setBackgroundColor?.("#00000000");
  } catch {}
  // A fixed string with one boolean, never page or model text. If the page
  // is still loading this may run on the blank page or reject; the
  // did-finish-load paint below reads the then-current setting.
  win.webContents
    ?.executeJavaScript?.(
      `document.documentElement.classList.toggle("solid", ${!translucent});` +
        `document.documentElement.classList.toggle("frosted", ${translucent && materialChoice === "frosted"});` +
        `document.documentElement.classList.toggle("acrylic", ${translucent && materialChoice === "acrylic"})`,
      true,
    )
    ?.catch?.(() => {});
}

// Follow a window for the rest of its life: paint it now, again once its
// page has loaded, and whenever the setting flips. The full-screen overlay
// passes material: false — frosting it would frost the whole screen; it
// only needs the solid class for its labels.
function trackGlass(win, { material = true } = {}) {
  windows.set(win, { material });
  win.once?.("closed", () => windows.delete(win));
  win.webContents?.on?.("did-finish-load", () => paint(win));
  paint(win);
  return win;
}

function setMaterial(choice) {
  materialChoice = ["acrylic", "frosted", "solid"].includes(choice)
    ? choice
    : "acrylic";
  return setTranslucent(materialChoice !== "solid");
}

function setTranslucent(on) {
  translucent = on !== false;
  if (!translucent) materialChoice = "solid";
  else if (materialChoice === "solid") materialChoice = "acrylic";
  try {
    // Acrylic follows the system theme. Paraglide's surfaces are always
    // dark, so ask for the dark material while glass is on; hand the
    // choice back when it is off.
    if (nativeTheme) nativeTheme.themeSource = translucent ? "dark" : "system";
  } catch {}
  for (const win of windows.keys()) paint(win);
  return translucent;
}

module.exports = {
  currentMaterial,
  glassOptions,
  isTranslucent,
  materialFor,
  materialOn,
  setMaterial,
  setTranslucent,
  trackGlass,
  translucentOn,
  windowsBuild,
};
