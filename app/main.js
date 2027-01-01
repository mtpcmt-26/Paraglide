const {
  app,
  BrowserWindow,
  globalShortcut,
  ipcMain,
  screen,
  desktopCapturer,
  session,
  systemPreferences,
  safeStorage,
  clipboard,
  ClipboardItem,
  nativeImage,
  Notification,
  powerMonitor,
  shell,
} = require("electron");
// The request must survive failed session detection. Exit before registering
// provider handlers or loading saved auto-listen preferences on any fallback.
const waylandOnly = process.env.OPENSKY_WAYLAND_LOCAL === "1";
const linux = process.platform === "linux";
const driver = linux ? require("./linux").linux() : require("./native");
const { wayland } = driver;
if (waylandOnly && !wayland) {
  console.error(
    "OPENSKY_WAYLAND_LOCAL requires a niri or Sway Wayland session.",
  );
  return app.exit(1);
}
const {
  portalDisplay,
  portalPoint,
  portalSource,
  needsX11Relaunch,
  relaunchX11,
} = require("./gnome");
// Electron selects its display platform before running this file. Relaunch
// before loading providers or taking the single-instance lock so both the
// browser and GPU process start on X11, with the original environment intact.
if (needsX11Relaunch(process.env, process.argv, process.platform))
  return relaunchX11(app);

const fs = require("node:fs");
const path = require("node:path");
const { execFile } = require("node:child_process");
const { promisify } = require("node:util");
const { setTimeout: delay } = require("node:timers/promises");
const { setDefaultAutoSelectFamilyAttemptTimeout } = require("node:net");
const {
  languageCatalog,
  languageCode,
  languageInstructions,
  spokenStop,
  whisperLanguage,
} = require("./languages");
const { LocalCommands, folders, programs, validate } = require("./commands");
const { saveFile } = require("./save-file");
const { windowsApps, openWindowsApp } = require("./windows-apps");
const Live = require("./realtime");
const { Gemini } = require("./gemini");
const LocalVision = require("./local-vision");
const MiniCPM = require("./minicpm");
const { offlineNetwork, ownsArm } = require("./offline-retry");
const { Vercel, CustomGateway, gatewayModels } = require("./vercel");
const { DeepSeek, deepseekModels } = require("./deepseek");
const {
  ready,
  whisperReady,
  discover,
  verifyOllama,
  studioModel,
  transcribe,
  endpoint,
  usePackagedWhisper,
  expectLanguages,
  WhisperUnavailable,
} = require("./local-services");
const { WhisperServer } = require("./whisper");
const { Subscription, Server } = require("./codex");
const { OpenRouter, OpenRouterText, catalog } = require("./openrouter");
const { Nvidia } = require("./nvidia");
const {
  abliterateOn,
  abliterateBlock,
  dryRunOn,
  confirmSendBuyOn,
  offlineFallbackOn,
  normalUse,
  dryRunPreview,
  personaFor,
  setAssistantName,
} = require("./paraglide");
const { OpenAI, Google } = require("./openai");
const { TrustedRouter, trustedRouterModels } = require("./trustedrouter");
const {
  takeProviderEnvironment,
  availableKey,
  modelSettings,
  credentials,
  readKey,
  saveConfig,
  forgetKey,
  codexModels,
  liveModels,
  sharesNames,
  slots,
  variables,
  envOnly,
  reviewLevel,
  askLess,
  listensOnOpen,
} = require("./providers");
const { createProviderEnvironment } = require("./provider-env");
const { scrollCheck } = require("./controls/outcome");
const {
  WindowOnly,
  scopedBatch,
  scopedText,
  lostWindow,
  unsupported,
} = require("./window-only");
const { computerCheck, desktopCommand } = require("./diagnostics");
const { setOption } = require("./options");
const {
  glassOptions,
  materialOn,
  setMaterial,
  setTranslucent,
  trackGlass,
  translucentOn,
} = require("./glass");
const { detailPrefs } = require("./settings-detail");
const { Memory } = require("./agent/memory");
const {
  parseDayToday,
  runDayToday,
  describe,
  routineName,
} = require("./daytoday");
const { Routines } = require("./agent/routines");
const { Tasks } = require("./agent/tasks");
const { CustomCommands } = require("./custom-commands");
const hermes = require("./agent/hermes");
const openclaw = require("./agent/openclaw");
const { checkKey, inspectServer, localServer } = require("./connections");
const { trouble, unanswered, unsure } = require("./trouble");
const { serviceName, isLive } = require("./ai");
const { Hotkey, labels } = require("./hotkey");
const { useConnectorFolder, installConnector } = require("./connector");
const codex = require("./codex");
const { OnDevice } = require("./on-device");
const { Setup } = require("./setup-window");
const { Presence } = require("./presence");
const { normalizeBaseUrl } = require("./gateway-url");
const { Updates } = require("./updates");
const { permissions, requestMicrophone, OldAccess } = require("./permissions");
const { compact, BarBounds, trim, watchDisplays } = require("./bar-bounds");
const {
  Visibility,
  coverage,
  everywhere,
  letGo,
  mail,
  onTop,
  trueFocus,
  watchActiveWindow,
} = require("./visibility");
const {
  Pointer,
  Unseen,
  gridPoint,
  pictureLag,
  wheelRest,
} = require("./pointer");
const { createBrowser } = require("./browser");
const {
  browserCommand,
  browserProposal,
  browserMessage,
} = require("./browser-commands");
const { taskCommand, parseSteps } = require("./task-commands");
const browser = createBrowser();
const { Guard, needsReview, needsFocus } = require("./controls/guard");
const { bindScreen, jpeg, compositorDetail } = require("./controls/detail");
const { Answer } = require("./controls/answer");
const {
  frontApp,
  frontWindow,
  keepFront,
  LastApp,
  settledWindow,
} = require("./controls/front");
const { bringForward } = require("./controls/forward-mac");
const { Numbers, numberCommand } = require("./controls/numbers");
const { platformAccess } = require("./controls/platform");
const { clickPatch, pointTarget } = require("./controls/map");
const { closeLabelWorker } = require("./pointing");
const { isWorkflow, managesWorkflows, workflow } = require("./workflows");
const { learningCommand, WorkflowLesson } = require("./workflow-learning");
const {
  approve,
  patchMatches,
  leftText,
  smallChange,
  movement,
  reviewing,
  reviewCount,
} = require("./controls/review");
const { paste, MARK, prompt } = require("./paste");
const { ClipboardHistory, clipboardCommand } = require("./clipboard-history");
const { createShare, WorkScreen } = require("./share");
const { capturesOff } = require("./windows-capture");
const { Login, LOGIN_FLAG } = require("./login");
const { trustSystem } = require("./certificates");
const { followSystemProxy, followProxy } = require("./proxy");
const {
  pointerMode,
  movedDuringAction,
  watchMovement,
  foreground,
  typeWindowsText,
  macText,
} = require("./input-guard");
const { idleSince } = require("./idle");
const { x11Idle } = require("./x11-idle");
const { language, translate } = require("./i18n");
// By default, each address of a server gets a quarter of a second to answer. On
// a slow or busy line none of them makes it, and every download and request
// fails, however often someone tries.
setDefaultAutoSelectFamilyAttemptTimeout(1000);
let locale = "en";
const tr = (text, values) => translate(locale, text, values);
let visibility;
const provider = () =>
  config.provider || availableKey(config, providerEnv) || "ollama";
// The choice may have been saved before this AI stopped getting names.
const namesShared = () =>
  config.shareControls === true && sharesNames(provider());
let auth;
async function account(login) {
  auth?.close("Sign-in cancelled.");
  const client = (auth = new Server());
  try {
    const list = async () =>
      codexModels((await client.request("model/list")).data);
    if (await client.account()) return await list();
    if (!login) return [];
    const { authUrl, loginId } = await client.request("account/login/start", {
      type: "chatgpt",
    });
    const url = new URL(authUrl);
    if (url.origin !== "https://auth.openai.com")
      throw Error("Unexpected sign-in location.");
    await new Promise((resolve, reject) => {
      const timer = setTimeout(
        () => reject(Error("Sign-in timed out. Try again.")),
        180000,
      );
      client.onError = (message) => {
        clearTimeout(timer);
        reject(Error(message));
      };
      client.onEvent = ({ method, params }) => {
        if (method !== "account/login/completed" || params.loginId !== loginId)
          return;
        clearTimeout(timer);
        if (params.success) resolve(true);
        else reject(Error("Sign-in was cancelled."));
      };
      shell.openExternal(authUrl).catch((e) => {
        clearTimeout(timer);
        reject(e);
      });
    });
    return await list();
  } finally {
    client.close();
    if (auth === client) auth = null;
  }
}
const localOnlyMessage = "Try scroll, screenshot, open or label.";
function setupHandler(name, fn) {
  if (!waylandOnly) ipcMain.handle(name, fn);
}
const shortcuts = new LocalCommands();
// Keep overlay bounds and input transparency under XWayland. Hyprland handles
// actual input and capture, including native Wayland clients.
// GNOME does the same through its desktop portal.
const compositor = Boolean(driver.hypr || driver.gnome);
const providerEnv = takeProviderEnvironment(process.env);
// A key set with `setx` after Paraglide (or its parent shell) started
// is not in this process's environment. Re-read the allowlisted
// variables from the Windows user registry key on refresh points
// below, so detection and Test work without a restart. Values stay in
// providerEnv only: never logged, never back into process.env.
const providerEnvironment = createProviderEnvironment(providerEnv);
async function refreshProviderEnv(force = false) {
  const changed = await providerEnvironment.refresh({ force }).catch(() => []);
  if (changed.length && (bar || setup)) refreshSettings();
  return changed;
}
refreshProviderEnv(true).catch(() => {});
const mac = process.platform === "darwin";
const windows = process.platform === "win32";
let bar,
  chat,
  overlay,
  presence,
  setup,
  hotkey,
  onDevice,
  live,
  voice = false,
  busy = false,
  epoch = 0,
  previous,
  escapeTime = 0,
  escapeTimer,
  idleTimer,
  clearMarks,
  stopActiveWatch;
// A custom port means someone runs their own speech server.
let whisper = null;
const packagedPrograms = (name) =>
  app.isPackaged
    ? path.join(process.resourcesPath, name)
    : path.join(
        __dirname,
        "../vendor",
        name,
        (mac ? "mac" : "win") + "-" + process.arch,
      );
function packagedWhisper() {
  if (linux || process.env.OPENSKY_WHISPER_PORT) return;
  const server = new WhisperServer(packagedPrograms("whisper"), {
    translated: windows && app.runningUnderARM64Translation,
  });
  server.incomplete = !server.available();
  // From source, people may not have built it. An installed app always has it.
  if (server.incomplete && !app.isPackaged) return;
  whisper = server;
  usePackagedWhisper(server);
}
let config = {},
  configPath,
  shortcut,
  barReady = false,
  startedAtLogin = false;
let toBar = (...message) => bar.webContents.send(...message);
const ui = (name, data) => {
  if (bar && !bar.isDestroyed()) toBar("ui", name, data);
  // The chat window mirrors everything the bar is told.
  if (chat && !chat.isDestroyed()) chat.webContents.send("ui", name, data);
};
// What the menu says while something happens.
let doingNow = "";
const status = (text) => {
  doingNow = text;
  ui("status", text);
};
// Show how a request ended: “done”, “reply”, “paused”, “missed” or “notice”.
function end(kind, data) {
  // On a desktop that Paraglide doesn't support, its own dialogs look like the
  // person taking over. Carrying on would only bring back the same dialog.
  if (
    driver.unsupported &&
    !waylandOnly &&
    (kind === "paused" || (kind === "notice" && data.right?.act === "carry"))
  ) {
    kind = "notice";
    data = {
      title: tr("That didn’t work"),
      text: tr("Use GNOME, Hyprland or an X11 session."),
      right: { label: tr("OK"), act: "dismiss" },
    };
  }
  ui("end", {
    kind,
    ...(kind === "notice" ? { notice: data } : { text: data }),
  });
  // The practice in setup moves on when a request has worked.
  setup?.ended(kind);
}
// Messages reach us translated. Keep the original to tell what went wrong.
const originals = new Map();
const trace = (text, values) => {
  const out = tr(text, values);
  if (originals.size > 200) originals.clear();
  originals.set(out, text);
  return out;
};
// Remember what the words meant when submitted. With numbers on screen,
// even a bare "click" is a numbered selection. Once the badges disappear
// a retry must never turn it into a plain click or a request to the AI.
let request,
  acted = false;
function rememberRequest(text) {
  request = {
    text,
    number: numberCommand(text, numbers.active, config.language),
  };
}
const paused = (message) => ({
  title: tr("Paused"),
  text: message.replace(/^[^·]+· /, ""),
  left: { label: tr("Stop"), act: "dismiss" },
  right: { label: tr("Carry on"), act: "carry" },
});
function problem(message) {
  const original = originals.get(message) || message;
  if (original === lostWindow || original === unsupported) {
    request = undefined;
    return end("note", tr(original));
  }
  if (original === "Action cancelled") {
    if (!answered || answered.why === "stop") return;
    return end("notice", unanswered(answered.why, answered.effect, tr));
  }
  if (original === "Paused · You took control")
    return end("paused", tr("Paused. You took over."));
  if (original === needsFocus && multiple())
    return end(
      "notice",
      paused(
        workScreen.automatic
          ? // It follows the person to that window, on any screen.
            tr("Click the window you want to use, then choose Carry on.")
          : tr(
              "Click the window you want to use on {screen}, then choose Carry on.",
              { screen: screenName() },
            ),
      ),
    );
  // There is nothing to carry on, set up or switch to in local-only mode.
  if (waylandOnly)
    return end("notice", {
      title: tr(
        original.startsWith("Paused · ") ? "Paused" : "That didn’t work",
      ),
      text: original.startsWith("Paused · ")
        ? tr(message).replace(/^[^·]+· /, "")
        : tr(message),
      right: { label: tr("OK"), act: "dismiss" },
    });
  if (original.startsWith("Paused · ") || original === "Cancelled")
    return end("notice", paused(tr(message)));
  end(
    "notice",
    trouble(message, {
      original,
      connection: provider(),
      platform: process.platform,
      tr,
    }),
  );
}
const primary = () => screen.getPrimaryDisplay();
const workScreen = new WorkScreen(screen, { x11: driver.x11 });
// The chosen screen by the number and size it has in Settings. The window that
// has focus may be the wrong one, so never name that as a target.
function screenName() {
  const screens = workScreen.options().filter((s) => s.id !== "auto");
  const index = screens.findIndex((s) => s.selected);
  if (index < 0) return tr("Main screen");
  const { main, width, height } = screens[index];
  const name = main
    ? tr("Main screen")
    : tr("Screen {number}", { number: index + 1 });
  return `${name} (${width} × ${height})`;
}
const windowSupported =
  !waylandOnly && !compositor && !(linux && process.env.WAYLAND_DISPLAY);
let candidate;
// The Windows helper leaves on Stop and after ten quiet minutes, and knows no
// window until it has started again. An unknown window can't be chosen, so wait.
async function focusedWindow() {
  const { signal } = guard;
  await guard.access.warm?.(signal);
  return signal.aborted ? null : guard.access.focus();
}
// A shortcut remembers the target before the bar takes focus. Releasing
// the bar to an unexpected window must never grant access to that window.
async function identifyWindow() {
  if (!windowSupported || bar?.isFocused()) return null;
  if (mac) {
    const identity = frontWindow();
    return identity && !identity.endsWith(":0") ? identity : null;
  }
  if (!linux) return frontNow()?.toString();
  return (await focusedWindow())?.window;
}
async function foregroundWindow() {
  try {
    if (!windowSupported || bar?.isFocused()) return null;
    const before = linux ? null : await identifyWindow();
    const focused = await focusedWindow();
    if (!focused?.window || !focused.frame || bar?.isFocused()) return null;
    // A sheet isn't the window they chose, and closes at any moment.
    if (focused.sheet) return null;
    const { frame } = focused;
    if (!linux && (!before || before !== (await identifyWindow()))) return null;
    const pid = mac ? Number(before.split(":")[0]) : undefined;
    if (mac && (!pid || pid === process.pid)) return null;
    const id = mac
      ? require("./controls/window-mac")(pid, frame)
      : linux
        ? focused.source
        : before;
    if (!id) return null;
    const bounds = mac || linux ? frame : screen.screenToDipRect(null, frame);
    const display = screen.getDisplayMatching(bounds);
    if (linux && display.scaleFactor !== 1) return null;
    return {
      id,
      pid,
      frame,
      token: mac ? before : focused.window,
      display: {
        id: "window:" + id + "/" + display.id,
        bounds,
        workArea: display.workArea,
        scaleFactor: display.scaleFactor,
        rotation: display.rotation,
      },
    };
  } catch {
    return null;
  }
}
const windowOnly = new WindowOnly(
  () => config.oneWindow === true,
  foregroundWindow,
  () =>
    desktopCapturer.getSources({
      types: ["window"],
      thumbnailSize: { width: 0, height: 0 },
      fetchWindowIcons: false,
    }),
);
// GNOME uses the portal's screen picker. Hyprland supports one output.
const manyScreens = !linux || driver.x11;
const multiple = () =>
  !windowOnly.active && manyScreens && workScreen.all().length > 1;
// On GNOME the person picks which display to share.
const shared = () => {
  if (windowOnly.active) return windowOnly.display();
  if (!driver.gnome) return workScreen.display();
  const display = portalDisplay(screen.getAllDisplays(), driver.portal.bounds);
  if (!display) throw Error("Can't verify the display selected in GNOME.");
  return display;
};
const apiKey = () => readKey(provider(), config, safeStorage, providerEnv);
const monitorPixels = (display) => {
  // A selected window already has a native frame. It needn't fill a monitor.
  if (windowOnly.active) {
    if (display !== windowOnly.display()) throw Error(lostWindow);
    return windowOnly.pin.frame;
  }
  return driver.monitorPixels(
    screen.dipToScreenRect(null, display.bounds),
    display.scaleFactor,
  );
};
// The shared screen in the units that windows and controls are measured in.
const sharedArea = () => areaOf(shared());
const areaOf = (display) => {
  if (windows) return monitorPixels(display);
  const scale = linux ? display.scaleFactor : 1;
  const { x, y, width, height } = display.bounds;
  return {
    x: x * scale,
    y: y * scale,
    width: width * scale,
    height: height * scale,
  };
};
// On X11, a file manager can draw the empty desktop as one window over every
// display. It says nothing about the one somebody is using.
const coversAll = (frame) =>
  workScreen.all().every((display) => {
    const { x, y, width, height } = areaOf(display);
    return (
      frame.x <= x &&
      frame.y <= y &&
      frame.x + frame.width >= x + width &&
      frame.y + frame.height >= y + height
    );
  });
// Undefined if no window in view has the keyboard. Some window managers park it
// on a dot outside every display when the last window closes.
async function x11Frame() {
  if (!driver.frame) return null;
  const frame = await driver.frame(guard.signal).catch(() => null);
  const inView = ({ x, y, width, height }) =>
    frame.x < x + width &&
    frame.y < y + height &&
    frame.x + frame.width > x &&
    frame.y + frame.height > y;
  if (frame && !workScreen.all().some((display) => inView(areaOf(display))))
    return;
  return frame;
}
// Where the window with the keyboard is. Windows and X11 can say it at once.
// Null on a Mac, where another way of asking also names the box with the keys.
// The desktop itself is on every screen, so it's on the shared one too.
async function windowFrame() {
  if (linux) {
    const frame = await x11Frame();
    // Without a window in view, keys can't reach one on another screen.
    const none = frame === undefined || (frame && coversAll(frame));
    return none ? sharedArea() : frame;
  }
  if (!windows) return null;
  const window = driver.active();
  if (driver.desktop?.(window)) return sharedArea();
  return driver.frameOf?.(window) ?? null;
}
// The window of the app in front that is on top, for a Mac app that doesn't say
// which one has the keyboard. Undefined if the app shows no window at all.
function topFrame() {
  if (!mac) return null;
  const pid = frontApp()?.pid;
  if (!pid || pid === process.pid) return null;
  try {
    const list = require("./controls/window-mac").windows(pid);
    return list && list[0]?.frame;
  } catch {
    return null;
  }
}
const guard = new Guard({
  access: platformAccess(),
  scope: windowOnly,
  scrollChanged: scrollCheck(nativeImage),
  lag: windows ? pictureLag : 0,
  multiple,
  oneStep: () => provider() === "here",
  area: sharedArea,
  windowFrame,
  windowAt: () => driver.windowAt?.(guard.signal).catch(() => null),
  // Without any window in view, keys can't reach one on another screen.
  anyFrame: () => {
    const frame = topFrame();
    return frame === undefined ? sharedArea() : frame;
  },
  // GNOME can't count clicks, but it tells when somebody else presses a key or
  // a button, and that ends the request. A click elsewhere moves the mouse too.
  // X11 tells how long ago anyone used either of them. Hyprland doesn't.
  untouched: async (since) => {
    if (driver.x11) return unusedSince(since, guard.signal);
    if (!driver.gnome) return false;
    sawPointer(await cursor());
    return !driver.typing() && mouseMoved < since;
  },
  // Whether they surely pressed something since, and didn't just move the mouse.
  pressed: async (since) => {
    if (!driver.x11 || !parked) return false;
    const quiet = await unusedSince(since, guard.signal, { patient: false });
    return quiet === false && samePlace(await cursor(), parked);
  },
  bounds: () => {
    if (
      compositor ||
      (mac && !systemPreferences.isTrustedAccessibilityClient(false))
    )
      return null;
    if (windowOnly.active) return windowOnly.pin?.frame ?? null;
    const display = shared();
    if (mac) return display.bounds;
    if (linux && display.scaleFactor !== 1) return null;
    return linux ? display.bounds : monitorPixels(display);
  },
  showLabel: mark,
  read: () => media("frame"),
  front: frontApp,
  approve: async (proposal) => {
    let pressed = 0,
      clicked = false,
      touched = false;
    const spoken = await canHearAnswer(proposal.signal);
    const globalKeys = driver.approvalKeys
      ? await driver.approvalKeys(proposal.signal).catch(() => false)
      : !driver.gnome;
    if (proposal.signal.aborted) return false;
    const front = mac ? keepFront({ read: frontApp, delay }) : null;
    let allowed;
    try {
      allowed = await approve(proposal, tr, {
        locale,
        display: shared(),
        anchor:
          driver.gnome ||
          !workScreen.automatic ||
          (multiple() && barDisplay().id !== shared().id)
            ? undefined
            : layout.anchor(),
        globalKeys,
        listen: spoken ? listenForAnswer : undefined,
        onEnd: (why, question) => {
          answered = { why, question, effect: proposal.kind };
        },
        onStop: () => stop(),
        onVisible: (visible) => {
          ui("review", visible);
          visibility.review(visible);
        },
        onClick: (allow) => {
          touched = true;
          clicked = allow;
        },
        onShortcut: () => {
          pressed++;
        },
      });
      // Only a click in the question moves the keyboard. After a timeout the
      // person may be typing in the bar.
      // Clicking its text brings Paraglide forward too, whatever answers it.
      const forward = () => !bar.isFocused() && frontApp()?.pid === process.pid;
      if (front && (touched || forward())) {
        await front.restore(proposal.signal);
        // The bar couldn't hide again while it had the keyboard.
        visibility.review(false);
      }
    } finally {
      // Also when the question couldn't be shown.
      front?.stop();
    }
    if (allowed && pressed && driver.waitForApprovalRelease)
      await waitKeys(driver.waitForApprovalRelease, {
        signal: proposal.signal,
      });
    // The click on Allow belongs to the review. Subsequent input still pauses.
    if (allowed && driver.gnome && !proposal.signal.aborted)
      await driver.reviewed();
    return allowed && { clicks: +clicked, strokes: pressed };
  },
  clicks: () => driver.clicks?.(),
  strokes: () => driver.strokes?.(),
  inFront: frontNow,
  reviewMode,
  confirmSendBuy: () => confirmSendBuyOn(config),
  patchMatches,
  leftText,
  smallChange,
  movement,
});
function reviewMode() {
  return reviewLevel(config);
}
// The answer to a question is always recognized on this computer. Without a
// speech server here, people click or use the keys. It never goes to an AI.
let answer, answered;
async function canHearAnswer(signal) {
  if (!voice || !whisperLanguage(config.language)) return false;
  return Promise.race([
    ready("whisper", fetch, signal).then(
      () => true,
      () => false,
    ),
    delay(600).then(() => false),
  ]);
}
function listenForAnswer({ words, answer: reply, level }) {
  const language = languageCode(config.language);
  const heard = new Answer({
    rate: live?.rate || 24000,
    words,
    level,
    answer: reply,
    transcribe: (audio, signal) =>
      transcribe(audio, fetch, signal, language, tr),
  });
  answer = heard;
  return {
    close() {
      heard.close();
      if (answer === heard) answer = null;
    },
  };
}
const numbers = new Numbers({
  guard,
  size: () => shared().bounds,
  show: (points) => mark({ action: "numbers", points }),
  hide: clearOverlay,
  click: (step) => act([step]),
  expire: () => {
    if (!busy && !voice) globalShortcut.unregister("Escape");
    if (!busy) end("note", tr("Numbers hidden."));
  },
});
let numberedEpoch;
async function navigate(command) {
  shortcuts.reset();
  if (command === "show" && voice && !live?.speech?.recognize)
    return tr("Stop live sharing before showing numbers.");
  const token = (numberedEpoch = epoch);
  try {
    await followScreen();
    if (token !== epoch) throw Error("Cancelled");
    if (command === "show" || Number.isInteger(command)) visibility.park();
    return tr(await numbers.run(command));
  } finally {
    if (numberedEpoch === token) numberedEpoch = undefined;
  }
}
const permissionState = () =>
  permissions(
    process.platform,
    systemPreferences,
    driver.hypr,
    undefined,
    undefined,
    driver.gnome,
  );
const login = new Login({ app });
const updates = new Updates({
  tr,
  app,
  // Check this repo's GitHub releases. The daily timer still waits
  // for the saved setting and a packaged build.
  updaterEnabled: true,
  shell,
  busy: () => busy || voice,
  beforeRestart: () => stop(),
  // The bar asks, so the answer is one of its two buttons.
  ask: async ({ title, text, action }) => {
    await show();
    confirmUpdate?.(false);
    return new Promise((resolve) => {
      confirmUpdate = resolve;
      end("notice", {
        updateRequest: ++updateSequence,
        title,
        text,
        ...(action && { left: { label: tr("Later"), act: "dismiss" } }),
        right: action
          ? { label: action, act: "update" }
          : { label: tr("OK"), act: "dismiss" },
      });
    });
  },
  renamed: (file) => login.repair(file),
  // An update is waiting, or was taken back.
  offered: () => {
    presence?.refresh();
    if (bar?.isVisible()) updates.offer ? tellNews() : ui("offer");
  },
  progress: (text, percent) => {
    updateProgress = text;
    if (percent !== undefined)
      ui("update", { title: text, text: tr("You can keep working."), percent });
    refreshSettings();
  },
});
let updateProgress = "";
// What the bar mentions when it has nothing else to say, one at a time. That it
// asks less since the update, that it keeps itself up to date, and then each
// update that’s waiting.
let quietOpen = false;
function tellNews() {
  if (waylandOnly || !config.onboarded || setup?.active) return;
  // They’ve read enough when setup closes. It waits for the next time.
  if (quietOpen) return void (quietOpen = false);
  if (config.asksLess === false)
    return ui("offer", {
      title: tr("Paraglide asks less now"),
      text: tr(
        "It checks with you only when it matters, like before paying or deleting. You can go back to approving every step.",
      ),
      seen: "asks:seen",
      left: { label: tr("Change"), act: "settings", page: "ask" },
      right: { label: tr("OK"), act: "dismiss" },
    });
  if (updates.shouldTell(config.automaticUpdates))
    return ui("offer", {
      ...(updates.installs()
        ? {
            title: tr("Paraglide keeps itself up to date"),
            text: tr(
              "Once a day, it gets new versions from GitHub and installs them when you quit. GitHub sees your internet address, but nothing you say or do.",
            ),
          }
        : {
            title: tr("Paraglide checks for updates"),
            text: tr(
              "Once a day, it asks GitHub if there’s a new version. GitHub sees your internet address, but nothing you say or do.",
            ),
          }),
      seen: "daily:on",
      left: { label: tr("Turn off"), act: "daily:off" },
      right: { label: tr("Keep on"), act: "dismiss" },
    });
  const update = updates.offer;
  if (!update) return;
  const { version } = update;
  ui("offer", {
    ...(updates.ready
      ? {
          title: tr("Paraglide {version} is ready", { version }),
          text: tr("It restarts in a few seconds and keeps your settings."),
          right: { label: tr("Restart"), act: "update:restart" },
        }
      : {
          title: tr("Paraglide {version} is available", { version }),
          text: tr("This copy can’t update itself. Download the new one."),
          right: { label: tr("View release"), act: "update:page" },
        }),
    close: "update:later",
    left: { label: tr("Later"), act: "update:later" },
  });
}
async function checkForUpdates() {
  await updates.check();
}
function write(next) {
  // A full disk or a power cut must not cost anyone their keys or approvals.
  saveFile(configPath, JSON.stringify(next));
  config = next;
}
// The text of a setting's window never decides more than that setting.
function change(name, value) {
  if (manyScreens && !windowOnly.active && name === "workScreen") {
    workScreen.choose(value);
    // Discard the old stream, pending shares, context and any Carry on.
    stop();
    request = undefined;
    refreshSettings();
    return settings();
  }
  const next = setOption(config, name, value);
  if (name === "autoListen" && value && config.voice === false)
    throw Error("Turn on Voice first.");
  write(next);
  if (name === "translucent") setTranslucent(value);
  if (name === "themeMaterial") setMaterial(value);
  if (name === "oneWindow" || name === "shareControls") request = undefined;
  if (name === "automaticUpdates") updates.schedule(value);
  if (name === "show") applyPresence();
  if (name === "assistantName") setAssistantName(value);
  // These shape a session, so the next request starts a new one.
  if (
    [
      "language",
      "preferences",
      "assistantName",
      "speed",
      "localVoice",
      "voice",
      "shareControls",
      "oneWindow",
      "abliterate",
      "modelTimeoutSec",
      "visionFallback",
      "visionFallbackModel",
      "terminalGate",
    ].includes(name)
  )
    stop();
  refreshSettings();
  return settings();
}
function settings() {
  // Opening Settings is when someone checks whether a key they just
  // set was detected; refresh in the background (throttled) and
  // re-send prefs if anything changed.
  refreshProviderEnv().catch(() => {});
  if (waylandOnly)
    return {
      wayland: true,
      locale,
      platform: process.platform,
      language: languageCode(config.language),
      languages: languageCatalog(),
    };
  // A broken autostart path must not stop the rest of Settings from loading.
  const loginStatus = login.status();
  const connection = provider();
  return {
    version: app.getVersion(),
    packaged: app.isPackaged,
    automaticUpdates: config.automaticUpdates === true,
    abliterate: abliterateOn(config),
    offlineFallback: offlineFallbackOn(config),
    dryRun: dryRunOn(config),
    confirmSendBuy: confirmSendBuyOn(config),
    updatesItself: updates.installs(),
    updateProgress,
    provider: connection,
    configured: configured(),
    model: modelSettings(config, providerEnv)[connection] || chosen,
    models: modelSettings(config, providerEnv),
    locale,
    credentials: credentials(config, providerEnv),
    customBaseUrl: config.customBaseUrl || "",
    // Who turns speech into text: this computer or the AI itself.
    hears: hearsDirectly() ? "ai" : "here",
    language: languageCode(config.language),
    languages: languageCatalog(),
    customCommands: shortcuts.custom?.state() ?? null,
    preferences: config.preferences || "",
    slow: !!config.slow,
    translucent: translucentOn(config),
    // Detailed Settings. Only masked/boolean secret state crosses
    // into a window; keys and tokens stay in the main process.
    detail: detailPrefs(config, {
      delegateToken: !!(
        process.env.PARAGLIDE_DELEGATE_TOKEN ||
        process.env.PARAGLIDE_DELEGATE_TOKEN_FILE
      ),
      agentToken: !!(
        process.env.PARAGLIDE_AGENT_TOKEN ||
        process.env.PARAGLIDE_AGENT_TOKEN_FILE
      ),
    }),
    reviewMode: reviewMode(),
    shareControls: namesShared(),
    // Only these desktops can name their buttons, and not every AI gets them.
    controlNames: !driver.hypr && !driver.gnome && sharesNames(connection),
    pointerMode: pointerMode(config.pointerMode),
    speed: config.speed || "",
    shortcut,
    shortcutKeys: labels(shortcut),
    shortcutFixed: !!driver.gnome,
    show: config.show || "both",
    screens: manyScreens && !windowOnly.active ? workScreen.options() : [],
    oneWindow: windowOnly.active,
    windowSupported,
    startAtLogin: loginStatus.enabled,
    startAtLoginAvailable: loginStatus.available,
    startAtLoginError: loginStatus.error,
    startedAtLogin,
    voice: config.voice !== false,
    autoListen: listensOnOpen(config, {
      voiceHere: !!whisper,
      direct: hearsDirectly(),
    }),
    packagedVoice: !!whisper,
    onboarded: !!config.onboarded,
    setupStep: config.setupStep || "",
    platform: process.platform,
    hypr: !!driver.hypr,
    gnome: !!driver.gnome,
    permissions: permissionState(),
  };
}
function hearsDirectly() {
  const id = provider();
  return (
    isLive(id) ||
    (id === "openrouter" && !!config.routerAudio) ||
    (id === "chatgpt" && !config.localVoice)
  );
}
function refreshSettings() {
  if (waylandOnly) return;
  const data = settings();
  ui("prefs", data);
  setup?.send("prefs", data);
}
// Handlers answer only Paraglide's own bar, chat and setup windows, never a
// frame inside them.
const fromBar = (event) =>
  bar &&
  !bar.isDestroyed() &&
  event.sender === bar.webContents &&
  event.senderFrame === bar.webContents.mainFrame;
const fromChat = (event) =>
  chat &&
  !chat.isDestroyed() &&
  event.sender === chat.webContents &&
  event.senderFrame === chat.webContents.mainFrame;
const ours = (event) => setup?.owns(event) || fromBar(event) || fromChat(event);
function handle(name, fn) {
  setupHandler(name, (event, ...args) => {
    if (!ours(event)) throw Error("Unknown window.");
    return fn(...args);
  });
}
setupHandler("set", (event, name, value) => {
  if (
    !ours(event) ||
    (name === "oneWindow" && (!fromBar(event) || (value && !windowSupported)))
  )
    throw Error("That setting couldn’t be changed.");
  return change(name, value);
});
handle("account", (login) => account(login === true));
handle("checkUpdates", checkForUpdates);
handle("startAtLogin", (enabled) => {
  if (typeof enabled !== "boolean") throw Error("Choose on or off.");
  login.set(enabled);
  refreshSettings();
  return settings();
});
handle("openLink", (address) => {
  const url = URL.parse(address);
  if (url?.protocol !== "https:" || url.username || url.password)
    throw Error("Paraglide only opens secure web addresses.");
  return shell.openExternal(url.href);
});
handle("openSetup", (step) => setup.open(step));
// Setup reports where it is. Once somebody reaches the practice, Paraglide is
// ready to use, so closing the window there doesn't start it over next time.
const onboard = (next) => ({
  ...next,
  onboarded: true,
  reviewMode: next.reviewMode || reviewMode(),
});
function remember(step) {
  const next = setOption(config, "setupStep", step);
  write(["practice", "ready"].includes(step) ? onboard(next) : next);
  presence?.refresh();
}
handle("setup", async (action, value) => {
  if (action === "begin") return setup.begin();
  if (action === "checkWhisper" && linux && !waylandOnly) return whisperReady();
  if (action === "card") return setup.card;
  if (action === "helperKind") return setup.kind;
  if (action === "helper" && ["ctl", "scr"].includes(value))
    return setup.showHelper(value);
  if (action === "listen") {
    if (!whisperLanguage(config.language)) throw Error("Typing only.");
    return setup.startTrial(
      (signal) => ready("whisper", fetch, signal),
      (trialId) => {
        bar.showInactive();
        ui("listen", trialId);
      },
    );
  }
  if (action === "hermes") return { installed: await hermes.detect() };
  if (action === "hermesInstall") {
    const result = await hermes.install({
      dir: path.join(app.getPath("userData"), "hermes-agent"),
      onStage: (stage) => setup.send("hermes", { stage }),
    });
    // A fresh uv only puts its tool bin dir on new shells' PATH. Add it
    // to this process so the probe and the per-turn subprocess find
    // hermes without a restart.
    const bins = process.env.PATH.split(path.delimiter);
    if (result.bin && !bins.includes(result.bin))
      process.env.PATH = result.bin + path.delimiter + process.env.PATH;
    // Drop the cached "not installed" answer so the probe and the run
    // gate see this install without an app restart.
    hermes.reset();
    return result;
  }
  if (action === "openclaw") return { installed: await openclaw.detect() };
  if (action === "openclawInstall") {
    const result = await openclaw.install({
      dir: path.join(app.getPath("userData"), "openclaw-agent"),
      onStage: (stage) => setup.send("openclaw", { stage }),
    });
    const bins = process.env.PATH.split(path.delimiter);
    if (result.bin && !bins.includes(result.bin))
      process.env.PATH = result.bin + path.delimiter + process.env.PATH;
    openclaw.reset();
    return result;
  }
  if (action === "quiet") return setup.stopTrial();
  if (action === "showBar") return show();
  if (action === "finish") {
    const next = onboard(config);
    delete next.setupStep;
    write(next);
    setup.close();
    refreshSettings();
    quietOpen = true;
    return show();
  }
});
// ChatGPT's own sign-in program. People who already have one keep it, and
// Paraglide uses its own copy instead if theirs doesn't start or is too old.
handle("connector", async () => {
  const { works, outdated } = await codex.inspect();
  if (works && !outdated) return;
  let last = 0;
  await installConnector({
    progress: (done, total) => {
      if (done < total && Date.now() - last < 150) return;
      last = Date.now();
      setup.send("connector", { done, total });
    },
  }).catch((error) => {
    // An older Codex can still have a model that works.
    if (works) return;
    throw Error(
      {
        space: "There isn’t enough free space for the ChatGPT connector.",
        changed:
          "The ChatGPT connector didn’t arrive intact, so Paraglide threw it away. Try again.",
      }[error.kind] ||
        "The ChatGPT connector couldn’t be downloaded. Check your internet connection.",
    );
  });
});
handle("onDevice", async (action) => {
  if (action === "download") onDevice.download();
  else if (action === "cancel") await onDevice.cancel();
  return onDevice.state();
});
handle("shortcut", async (action, value) => {
  if (action === "record") return hotkey.pause();
  let result;
  if (action === "cancel") hotkey.resume();
  else if (action === "change") {
    result = await hotkey.change(value, (next) => {
      if (next !== config.shortcut) write({ ...config, shortcut: next });
    });
  } else return;
  // A failed change or cancellation may also lose the original registration.
  if (shortcut !== hotkey.current) {
    shortcut = hotkey.current;
    refreshSettings();
  }
  return result?.error ? { ...result, keys: labels(value) } : result;
});
// Connect only after the service accepted the key. Until then, the AI that
// worked before stays in place. Only the latest choice can replace it.
let connectionRequest = 0;
handle("connect", async (choice) => {
  const request = ++connectionRequest;
  const { connection, model, key = "", address } = choice || {};
  // Pick up a key set since launch before deciding none is set. Only
  // wait for the registry when it could change the outcome: an
  // env-only connection with no key detected yet. Otherwise the
  // refresh runs alongside and a failed prepare retries after it.
  const refreshing = refreshProviderEnv(true);
  if (envOnly.has(connection) && !providerEnv[variables[connection]])
    await refreshing;
  if (typeof key !== "string" || typeof model !== "string")
    throw Error("Choose a model first.");
  const same = connection === provider() && config.provider;
  const prepare = () =>
    saveConfig(
      config,
      {
        ...config,
        provider: connection,
        model,
        key: key.trim(),
        baseUrl: address ?? config.customBaseUrl,
        preferences: config.preferences || "",
        reviewMode: reviewMode(),
        shareControls: same ? config.shareControls : false,
      },
      safeStorage,
      providerEnv,
    );
  // Check the form first, so a key is only ever sent to its own service.
  const original = config;
  let next;
  try {
    next = prepare();
  } catch {
    // The missing piece may be a key set since launch; once the
    // registry refresh lands, prepare again before giving up.
    await refreshing;
    if (request !== connectionRequest) return null;
    next = prepare();
  }
  const secret = readKey(connection, next, safeStorage, providerEnv);
  // Setup chooses from the signed-in catalog. A ChatGPT shortcut in
  // Settings can name a model this account doesn't offer.
  const checkModel = same && connection === "chatgpt";
  // Setup tests the selection before sending the address. More models in
  // Settings reuses the saved address and has only fetched the catalogue.
  const checkLocal =
    connection === "custom" &&
    address === undefined &&
    localServer(next.customBaseUrl) &&
    model !== config.models?.custom;
  // Ollama has no key slot, so without this a model that was never
  // installed would save cleanly and only fail on the first screenshot.
  const checkOllama =
    connection === "ollama" && model !== config.models?.ollama;
  if (
    checkModel ||
    checkLocal ||
    checkOllama ||
    (slots[connection] && connection !== "custom" && (key || !same))
  ) {
    try {
      if (checkModel) {
        const available = await account(false);
        if (!available.some((m) => m.id === model))
          throw Error(
            (await codex.inspect()).outdated
              ? "This model needs a newer ChatGPT connector. Press Switch, then ChatGPT, and Paraglide adds it."
              : "Select an available ChatGPT vision model in Settings.",
          );
      } else if (checkLocal) {
        const { models } = await inspectServer(
          next.customBaseUrl,
          secret,
          fetch,
          model,
        );
        if (models[0]?.id !== model || !models[0].sees)
          throw Error(tr("Can’t see pictures, so it can’t help on screen."));
      } else if (checkOllama) {
        // Throws if Ollama is off, the model is missing, or it can’t see.
        await verifyOllama(model, fetch);
      } else await checkKey(connection, model, secret);
    } catch (error) {
      if (request !== connectionRequest) return null;
      throw error.text ? Error(tr(error.text, error.values)) : error;
    }
    if (request !== connectionRequest) return null;
    // Keep settings and setup progress saved during the check.
    if (config !== original) next = prepare();
  }
  // A new AI never inherits permission to be sent sound as soon as the
  // bar opens. A “no” to listening stays a no.
  if (!same && next.autoListen) delete next.autoListen;
  // Speech stays here whenever Paraglide brings its own speech server.
  next.routerAudio =
    connection === "openrouter" &&
    !whisper &&
    !!routerList?.find((m) => m.id === model)?.audio;
  next.onboarded = !!config.onboarded;
  const before = reviewMode();
  write(next);
  chosen = "";
  stop();
  refreshSettings();
  // “Never ask” was a choice for the AI they had. Say that it ended.
  if (next.reviewMode !== before)
    end("notice", {
      title: tr("Paraglide asks again"),
      text: tr(
        "You switched AI, so it checks with you before anything that matters.",
      ),
      left: { label: tr("Change"), act: "settings", page: "ask" },
      right: { label: tr("OK"), act: "dismiss" },
    });
  return settings();
});
handle("forgetKey", () => {
  const slot = slots[provider()];
  if (!slot) return settings();
  connectionRequest++;
  const next = forgetKey(config, slot);
  if (next.autoListen) delete next.autoListen;
  write(next);
  stop();
  refreshSettings();
  return settings();
});
// Detailed Settings actions that are not a single preference: test a
// connection without switching to it, and the local routines/memory
// stores. One narrow channel, allowlisted actions, validated inputs;
// secrets are read here and never returned.
let detailStores;
function stores() {
  detailStores ??= {
    memory: new Memory(app.getPath("userData")),
    routines: new Routines(app.getPath("userData")),
    tasks: new Tasks(app.getPath("userData")),
  };
  return detailStores;
}
// Recalled facts/preferences for the system prompt (app/agent/memory.js):
// bounded, framed as data not instructions, "" when nothing is stored.
// An unreadable memory file must never block a session from starting.
function memoryPromptBlock() {
  try {
    return stores().memory.promptBlock();
  } catch {
    return "";
  }
}
// The conversation the bar and the chat window share, kept on disk so it
// survives idle closes and restarts. An unreadable file just starts fresh,
// like the memory file. Eight turns is all a prompt needs; the clients
// slice to the same number.
const conversationPath = () =>
  path.join(app.getPath("userData"), "conversation.json");
function loadConversation() {
  try {
    const saved = JSON.parse(fs.readFileSync(conversationPath()));
    return Array.isArray(saved) ? saved.slice(-8) : [];
  } catch {
    return [];
  }
}
function saveConversation(history) {
  try {
    saveFile(conversationPath(), JSON.stringify(history.slice(-8)));
  } catch {}
}
// The Hermes session id, so consecutive turns keep one agent memory.
// Like the conversation file, an unreadable one just starts fresh,
// and a cleared chat removes it so the next turn begins a new session.
const hermesSessionPath = () =>
  path.join(app.getPath("userData"), "hermes-session.json");
function loadHermesSession() {
  try {
    const saved = JSON.parse(fs.readFileSync(hermesSessionPath()));
    return typeof saved?.sessionId === "string" ? saved.sessionId : "";
  } catch {
    return "";
  }
}
function saveHermesSession(sessionId) {
  try {
    saveFile(hermesSessionPath(), JSON.stringify({ sessionId }));
  } catch {}
}
// The OpenClaw session id, so consecutive turns keep one agent memory.
const openclawSessionPath = () =>
  path.join(app.getPath("userData"), "openclaw-session.json");
function loadOpenClawSession() {
  try {
    const saved = JSON.parse(fs.readFileSync(openclawSessionPath()));
    return typeof saved?.sessionId === "string" ? saved.sessionId : "";
  } catch {
    return "";
  }
}
function saveOpenClawSession(sessionId) {
  try {
    saveFile(openclawSessionPath(), JSON.stringify({ sessionId }));
  } catch {}
}
// The Hermes turn in flight, so Stop, Escape and a new command kill it.
let hermesRun;
// The OpenClaw turn in flight, so Stop, Escape and a new command kill it.
let openclawRun;
// Memory is baked into a live client's system prompt at connect(), so a
// change in Settings (or a remembered fact) only reaches the model when
// the session restarts. Close an idle live client so the next request
// reconnects with fresh recall; never interrupt work in flight -- defer
// to finish() instead. The bar and the person's place stay untouched.
let memorySessionStale = false;
function restartSessionForMemory() {
  if (!live) return;
  if (busy || voice) {
    memorySessionStale = true;
    return;
  }
  try {
    live.close();
  } catch {}
  live = null;
}
async function testConnection(id) {
  // Test must judge the environment as it is now, not as it was when
  // Paraglide launched: re-read the user registry key first.
  await refreshProviderEnv(true);
  const model = modelSettings(config, providerEnv)[id];
  if (!model && id !== "chatgpt") throw Error(tr("Choose a model first."));
  if (id === "chatgpt") {
    const available = await account(false);
    if (!available.length)
      throw Error(tr("Select an available ChatGPT vision model in Settings."));
    return { ok: true, tested: true };
  }
  if (id === "ollama") {
    // "Some model is installed" is not a pass: the configured model
    // itself must be installed, local and vision-capable, which is
    // exactly what a real request checks before sending a screenshot.
    await verifyOllama(model, fetch);
    return { ok: true, tested: true, model };
  }
  if (id === "studio") {
    const loaded = await studioModel(fetch);
    if (loaded !== model)
      throw Error(
        tr("The Studio model changed. Refresh your connection in Settings."),
      );
    return { ok: true, tested: true, model };
  }
  if (id === "custom") {
    await inspectServer(
      config.customBaseUrl,
      readSavedServerKey(config.customBaseUrl),
    );
    return { ok: true, tested: true };
  }
  // Nothing was probed for the on-device models; say so instead of
  // reporting a test that never ran.
  if (id === "here" || id === "minicpm")
    return { ok: true, local: true, tested: false };
  const secret = readKey(id, config, safeStorage, providerEnv);
  if (!secret)
    throw Error(
      envOnly.has(id)
        ? "No " +
            variables[id] +
            " is set yet. Set it in the environment (Windows: setx " +
            variables[id] +
            ' "your-key"), then test again — no restart needed. ' +
            "Paraglide never saves this key."
        : tr("No key is set for {service} yet.", {
            service: tr(serviceName(id)),
          }),
    );
  try {
    await checkKey(id, model, secret);
  } catch (error) {
    throw error.text ? Error(tr(error.text, error.values)) : error;
  }
  return { ok: true, tested: true };
}
handle("detail", async (action, payload = {}) => {
  // Only the routines/memory actions touch the local stores; a
  // connection test must work even if a store file is unreadable.
  const { memory, routines } =
    String(action).startsWith("routine") || String(action).startsWith("memory")
      ? (() => {
          try {
            return stores();
          } catch {
            return {};
          }
        })()
      : {};
  switch (action) {
    case "testConnection": {
      const id = payload?.provider;
      if (
        typeof id !== "string" ||
        (!Object.hasOwn(slots, id) &&
          ![
            "chatgpt",
            "ollama",
            "studio",
            "custom",
            "here",
            "minicpm",
          ].includes(id))
      )
        throw Error(tr("Choose a model first."));
      return testConnection(id);
    }
    case "routines":
      if (!routines) throw Error(tr("That didn’t work"));
      return { routines: routines.list() };
    case "routineAdd":
      if (!routines) throw Error(tr("That didn’t work"));
      routines.add({
        name: payload?.name,
        request: payload?.request,
        schedule: payload?.schedule,
        condition: payload?.condition,
        enabled: payload?.enabled !== false,
      });
      return { routines: routines.list() };
    case "routineEnabled":
      if (!routines) throw Error(tr("That didn’t work"));
      routines.setEnabled(
        String(payload?.name || ""),
        payload?.enabled === true,
      );
      return { routines: routines.list() };
    case "routineRemove":
      if (!routines) throw Error(tr("That didn’t work"));
      routines.remove(String(payload?.name || ""));
      return { routines: routines.list() };
    case "memory":
      if (!memory) throw Error(tr("That didn’t work"));
      return { memory: memory.recall() };
    case "memoryAdd":
      if (!memory) throw Error(tr("That didn’t work"));
      memory.add(payload?.kind, payload?.text);
      restartSessionForMemory();
      return { memory: memory.recall() };
    case "memoryRemove":
      if (!memory) throw Error(tr("That didn’t work"));
      memory.forget(payload?.text);
      restartSessionForMemory();
      return { memory: memory.recall() };
    case "memorySearch":
      if (!memory) throw Error(tr("That didn’t work"));
      return {
        results: memory.search(String(payload?.query || ""), {
          limit: payload?.limit,
        }),
      };
    case "memoryClear":
      if (!memory) throw Error(tr("That didn’t work"));
      memory.clear(
        ["facts", "preferences", "lessons"].includes(payload?.kind)
          ? payload.kind
          : undefined,
      );
      restartSessionForMemory();
      return { memory: memory.recall() };
    case "resetBarPosition": {
      layout.reset();
      const next = { ...config };
      delete next.barPosition;
      write(next);
      if (bar && !bar.isDestroyed())
        bar.setBounds(layout.place(primary().workArea, null));
      return { ok: true };
    }
    default:
      throw Error(tr("That didn’t work"));
  }
});
handle("inspectServer", (address, key, name) =>
  inspectServer(
    address,
    typeof key === "string" && key ? key.trim() : readSavedServerKey(address),
    fetch,
    name,
  ).catch((error) => {
    throw error.text ? Error(tr(error.text, error.values)) : error;
  }),
);
// A saved key belongs to one address and is never sent to another.
function readSavedServerKey(address) {
  const next = { ...config, customBaseUrl: normalizeBaseUrl(address) };
  return readKey("custom", next, safeStorage, providerEnv) || "";
}
let routerList;
// Everything the current service offers, for people who want another model.
handle("models", async () => {
  const id = provider();
  const list = {
    openrouter: async () => (routerList = await catalog()),
    trustedrouter: trustedRouterModels,
    vercel: gatewayModels,
    deepseek: async () =>
      deepseekModels(readKey("deepseek", config, safeStorage, providerEnv)),
    chatgpt: () => account(false),
    ollama: async () => {
      const { models, error } = await discover("ollama", fetch, false);
      if (!models.length && error) throw Error(tr(error));
      // The list promises only models that can see, so probe each one.
      // Ollama caches the answers, so reopening this stays cheap.
      const checked = await Promise.allSettled(
        models.map((id) => verifyOllama(id, fetch)),
      );
      return models
        .filter((_, i) => checked[i].status === "fulfilled")
        .map((id) => ({ id }));
    },
    custom: async () =>
      (
        await inspectServer(
          config.customBaseUrl,
          readSavedServerKey(config.customBaseUrl),
        )
      ).models.filter((m) => m.sees !== false && !m.busy),
  }[id];
  return list ? (await list()).map((m) => ({ id: m.id })) : [];
});
const openMicrophone = () =>
  shell.openExternal(
    "x-apple.systempreferences:com.apple.preference.security?Privacy_Microphone",
  );
const oldAccess =
  mac && app.isPackaged
    ? new OldAccess(path.join(process.resourcesPath, "../Info.plist"))
    : null;
handle("permissions", async (action) => {
  // Only for something that's off, and only after a press on its button.
  const off = { input: "allow", screen: "allow", mic: "settings" }[action];
  const cleared =
    off && oldAccess && permissionState()[action] === off
      ? await oldAccess.clear(action)
      : false;
  if (action === "input" && mac) {
    systemPreferences.isTrustedAccessibilityClient(true);
    if (!systemPreferences.isTrustedAccessibilityClient(false))
      shell.openExternal(
        "x-apple.systempreferences:com.apple.preference.security?Privacy_Accessibility",
      );
  }
  // GNOME grants input and screen access through the same portal.
  if (driver.gnome && (action === "input" || action === "screen"))
    await testSharing();
  if (action === "screen" && linux && !driver.gnome) {
    if ((!driver.hypr && !driver.x11) || windowOnly.active || !canCheck())
      throw Error("Stop the current task and check again.");
    checkingComputer = true;
    const { signal } = guard;
    try {
      if (!(await testFrame(signal)))
        throw Error("Paraglide couldn’t see the screen.");
      signal.throwIfAborted();
    } finally {
      checkingComputer = false;
    }
  }
  if (action === "screen" && mac)
    shell.openExternal(
      "x-apple.systempreferences:com.apple.preference.security?Privacy_ScreenCapture",
    );
  // Ask with the system's own prompt. A “no” comes back as the new state.
  if (action === "askMic" && mac)
    await requestMicrophone(systemPreferences, null).catch(() => {});
  if (action === "mic" && mac)
    // With the old entry gone, macOS can ask again in its own window.
    await requestMicrophone(
      systemPreferences,
      cleared && permissionState().mic === "allow" ? null : openMicrophone,
    ).catch(() => {});
  if (action === "mic" && process.platform === "win32")
    shell.openExternal("ms-settings:privacy-microphone");
  if (action === "help" && linux)
    shell.openExternal(
      "https://github.com/mtpcmt-26/Paraglide/blob/main/docs/linux.md",
    );
  return permissionState();
});
// Both setup and Computer check discard the picture locally. Hyprland
// needs no stream. Release Electron's stream even if decoding fails.
let checkingComputer = false;
function canCheck() {
  return (
    !busy &&
    !voice &&
    !reviewing() &&
    !checkingComputer &&
    !numbers.active &&
    !setup?.trial
  );
}
async function testFrame(signal) {
  if (driver.hypr) {
    await capture(signal);
    return true;
  }
  const token = epoch;
  try {
    const frame = await media("frame");
    signal.throwIfAborted();
    return !nativeImage.createFromDataURL(frame).isEmpty();
  } finally {
    if (token === epoch && !busy && !voice) releaseScreen();
  }
}
// Only the bar can request the full report.
setupHandler("testAccess", async (event) => {
  if (!fromBar(event) || !canCheck())
    throw Error("Stop the current task and check again.");
  const { signal } = guard;
  checkingComputer = true;
  let portalMonitor, portalPointer;
  try {
    const report = await computerCheck({
      signal,
      permissions: permissionState(),
      restricted: windowOnly.active,
      capture: async () => {
        if (driver.gnome) {
          await testSharing(async () => {
            // These facts disappear when we release the portal. Either
            // check can fail without discarding a successful test image.
            const { bounds } = driver.portal;
            portalMonitor = portalDisplay(screen.getAllDisplays(), bounds);
            portalPointer = portalPoint(
              await driver.cursor().catch(() => null),
              bounds,
              portalMonitor,
            );
          });
          return true;
        }
        return testFrame(signal);
      },
      display: () =>
        windowOnly.active || driver.hypr
          ? primary()
          : driver.gnome
            ? portalMonitor
            : shared(),
      focus: compositor
        ? undefined
        : () =>
            mac
              ? frontWindow()?.match(/:[1-9]\d*$/)
              : linux
                ? driver.keyboardTarget?.(signal)
                : driver.active?.(),
      pointer: driver.gnome ? () => portalPointer : cursor,
      voice:
        config.voice === false ? "off" : hearsDirectly() ? "remote" : "local",
      speech: async () => {
        await ready("whisper", fetch, signal);
        return true;
      },
    });
    signal.throwIfAborted();
    refreshSettings();
    return report;
  } finally {
    checkingComputer = false;
  }
});
const layout = new BarBounds();
const trimBar = () => {
  if (!windows || !layout.last) return;
  const { scaleFactor } = screen.getDisplayMatching(bar.getBounds());
  trim(bar, layout.last, scaleFactor, driver.resize);
};
function position(size) {
  const bounds = bar.getBounds();
  const next = layout.fit(screen, bounds, size);
  if (Object.keys(next).some((key) => next[key] !== bounds[key])) {
    bar.setBounds(next);
    trimBar();
  }
  // macOS draws the shadow from the shape of the window's contents.
  if (mac) bar.invalidateShadow();
}
// The icon, the shortcut and a second launch all lead here.
function open() {
  if (waylandOnly || config.onboarded) return show();
  if (setup.active) return setup.returnToWindow();
  return setup.open(config.setupStep || "welcome");
}
// What the menu says. Trouble comes first, with the way to fix it.
function presenceState() {
  const state = {
    tr,
    keys: labels(shortcut),
    busy: busy || reviewing(),
    listening: waylandOnly || config.voice === false ? undefined : voice,
    updates: !waylandOnly,
    updateReady: !!updates.ready,
    settings: !waylandOnly,
    text: tr("Ready"),
  };
  if (waylandOnly) return state;
  const off = (text, label, id) =>
    Object.assign(state, { kind: "warn", text: tr(text), fix: { id, label } });
  const { mic, input, screen } = permissionState();
  if (reviewing())
    Object.assign(state, { kind: "warn", text: tr("Waiting for you") });
  else if (busy)
    Object.assign(state, { kind: "busy", text: doingNow || tr("Working") });
  else if (voice) Object.assign(state, { kind: "busy", text: tr("Listening") });
  else if (!config.onboarded)
    off("Setup isn’t finished", tr("Finish setup"), "setup");
  else if (config.voice !== false && ["settings", "restricted"].includes(mic)) {
    off("Microphone is off", tr("Turn on microphone"), "mic");
    state.listening = undefined;
  } else if (mac && (input !== "ready" || screen !== "ready"))
    off("Some access is off", tr("Turn on access"), "access");
  return state;
}
function applyPresence() {
  presence.apply(config.show || "both");
}
function choose(id) {
  if (id === "stop") return stop();
  if (id === "quit") return app.quit();
  if (id === "updates") return checkForUpdates();
  if (id === "setup") return open();
  if (id === "access") return setup.open("access");
  if (id === "mic") return openMicrophone();
  if (id === "show") return open();
  if (id === "chat") return toggleChat();
  // Settings has boxes to type in, such as for a key. While Paraglide listens,
  // the bar would give the keyboard back to another app at the first sound.
  if (id === "settings" && voice) stop();
  show({ listen: false });
  if (id === "listen") ui("listen");
  if (id === "settings") ui("open", "main");
}
// Opening the bar starts listening. Coming back to one that was only out of
// the way, or opening it for something else, doesn't.
async function show({ listen = true } = {}) {
  if (!bar || bar.isDestroyed()) return;
  const opened =
    listen && !bar.isVisible() && !visibility?.parked && !setup?.active;
  const away = !bar.isVisible() && !visibility?.parked;
  visibility?.cancelFocus?.();
  if (visibility) visibility.parked = false;
  if (!bar.isFocused()) {
    candidate = undefined;
    if (windowOnly.active && windowSupported && !busy) {
      const token = epoch;
      // On Windows the UI Automation token includes process start time.
      // A recycled handle alone cannot authorize a new selection, and neither
      // can a window that came to the front in the meantime.
      const intended = await (
        windows
          ? foregroundWindow().then((window) => window?.token)
          : identifyWindow()
      ).catch(() => null);
      // They may have pressed the shortcut again, and the bar is already open.
      if (bar.isDestroyed() || token !== epoch || bar.isFocused()) return;
      candidate = intended;
    }
    if (waylandOnly) {
      if (busy) stop();
      const { signal } = guard;
      const target = await wayland.target(signal).catch((error) => ({ error }));
      if (signal.aborted || bar.isDestroyed()) return;
      previous = target;
    } else noteWindow();
  }
  // With one display there's nothing to find out, so it shows at once.
  if (away && manyScreens && workScreen.all().length > 1) await bringBar();
  if (bar.isDestroyed()) return;
  // Hyprland gives the keyboard to a window that appears, not to one that asks.
  if (driver.hypr && bar.isVisible() && !bar.isFocused()) bar.hide();
  bar.show();
  bar.focus();
  guard.access.warm?.();
  ui("focus");
  if (waylandOnly && previous?.error) problem(previous.error.message);
  tellNews();
  if (opened && !busy && !voice && !windowOnly.active) ui("opened");
}
// The app that gets the keyboard back on a Mac.
const lastApp =
  mac &&
  new LastApp({
    read: frontApp,
    top: () => require("./controls/window-mac").topApp(process.pid),
    delay,
  });
// Without this, the keyboard stays with Paraglide after somebody clicked the bar.
function hideBar() {
  bar.hide();
  if (mac) lastApp.restore(guard.signal, 1).catch(() => {});
}
// The window that gets the keyboard back. A click on Paraglide's icon puts the
// taskbar in front, and text typed there would go to Windows Search. People mean
// the window from before, unless that's gone.
function noteWindow() {
  const window = driver.active?.();
  if (!driver.passing?.(window)) previous = window;
  else if (!driver.standing(previous)) previous = undefined;
}
// Start and Windows Search close when the bar opens. If they got the keyboard,
// they'd open again and take the text. Left to choose, Windows takes the taskbar.
function origin() {
  if (!previous || driver.cloaked?.(previous))
    previous = driver.latest?.() ?? undefined;
  return previous;
}
// It opens on the screen in use, unless the person dragged it somewhere.
async function bringBar() {
  try {
    // show() has just noted the window. A click on the icon in the taskbar
    // makes the taskbar the one in front.
    const display =
      (await windowDisplay(guard.signal, true)) ?? pointerDisplay();
    const place = layout.open(display.workArea, bar.getBounds());
    if (!place) return;
    bar.setBounds(place);
    // Between displays with another scale, Windows sizes it for the old one.
    if (windows) bar.setBounds(place);
    trimBar();
  } catch {
    // It opens where it was.
  }
}
// The bar stays above other windows, so it would cover GNOME's dialog.
async function share() {
  if (!driver.gnome) return;
  const token = epoch;
  if (!driver.ready() && bar.isVisible()) {
    visibility.parked = true;
    bar.hide();
  }
  try {
    await driver.open();
  } finally {
    // After Stop, the bar may be hidden for the next request instead.
    if (token === epoch) visibility.restore();
  }
}
// Checking the permission isn't a reason to keep sharing.
async function testSharing(inspect) {
  const token = epoch;
  try {
    await share();
    if (token !== epoch) throw Error("Cancelled");
    await capture();
    if (token !== epoch) throw Error("Cancelled");
    if (inspect) await inspect();
  } finally {
    if (token === epoch) {
      if (!busy && !voice) driver.close();
      show({ listen: false });
    }
  }
}
// While Paraglide waits for the first words, the bar keeps the keyboard, so
// people can type instead. It hands it back as soon as they speak.
let holding = false;
// They're still speaking, so there's no work to pause yet.
let hearing = false;
// When a window gets the keyboard back, the ring around its text box fades in
// again. The first picture waits for that, or the next one looks different.
let handedBack = -Infinity;
const rested = () => delay(Math.max(0, handedBack + 250 - performance.now()));
let barFocusVersion = 0;
let voiceHandoff;
// Windows can report the destination before Electron reports the blur. Wait
// within the usual foreground deadline and only for this handoff.
async function voiceReleased(target, version, token) {
  const current = () =>
    token === epoch && version === barFocusVersion && !bar.isDestroyed();
  const active = () => {
    const window = driver.active();
    // Opened from an empty desktop, the bar has no window to go back to. Then
    // it only has to let go.
    const waits = !target || window === target;
    return waits && bar.isFocused() ? null : window;
  };
  try {
    const window = await foreground(
      active,
      () => {
        if (!current()) throw Error("Cancelled");
      },
      delay,
      { expected: target, passing: driver.passing },
    );
    return (
      current() &&
      !bar.isFocused() &&
      (!target || (window === target && driver.active() === target))
    );
  } catch {
    return false;
  }
}
function handBack() {
  if (!holding || holding === "interrupted") return;
  holding = false;
  if (!bar || bar.isDestroyed()) return;
  // macOS doesn't always tell Paraglide that a click brought it forward.
  if (!bar.isFocused() && !(mac && lastApp.forward)) return;
  handedBack = performance.now();
  const version = barFocusVersion;
  if (driver.hypr) voiceHandoff = hyprlandReleased(version, guard.signal);
  else if (linux || mac) voiceHandoff = barReleased(version, epoch);
  else if (letGo(bar, origin(), driver.focus) && bar.isFocused())
    voiceHandoff = voiceReleased(previous, version, epoch);
}
// A Mac, X11 and GNOME give it back the way they do for a typed request.
async function barReleased(version, token) {
  const current = () =>
    token === epoch && version === barFocusVersion && !bar.isDestroyed();
  try {
    await release();
    for (let i = 0; i < 10 && current() && bar.isFocused(); i++)
      await delay(40);
    return current() && !bar.isFocused();
  } catch {
    return false;
  }
}
// Hyprland can report success before XWayland delivers the blur. Never
// release focus for a stale turn or dispatch a key on a successful exit
// code alone. The batch still checks its own target before each key.
async function hyprlandReleased(version, signal) {
  const current = () =>
    !signal.aborted && version === barFocusVersion && !bar.isDestroyed();
  try {
    const active = await driver.activeWindow(signal);
    if (!current() || !bar.isFocused() || active?.pid !== process.pid)
      return false;
    await driver.release(signal);
    for (let i = 0; i < 10 && current() && bar.isFocused(); i++)
      await delay(40);
    if (!current() || bar.isFocused()) return false;
    const target = await driver.activeWindow(signal);
    return (
      current() && !bar.isFocused() && !!target && target.pid !== process.pid
    );
  } catch {
    return false;
  }
}
// People can click the bar between two spoken requests, or while they speak.
// Nothing is running then, so it isn't a takeover. The bar keeps the keyboard
// until they speak again, or until the request they're saying starts. If
// they typed in it, such as in Settings, it stays there. Their next letters must
// not end up in another app, so the request pauses instead.
function barFocused() {
  // Hyprland did this while the bar came back, and it's being undone.
  if (visibility?.handoff?.expected) return;
  barFocusVersion++;
  // Refocusing during work must pause it. Remember the click for the
  // *next* spoken request only, if the person hasn't started typing.
  if (voice) holding = busy && !hearing ? "interrupted" : "clicked";
}
function barTyped({ type }) {
  if (driver.hypr && voiceHandoff && type === "keyDown") barFocusVersion++;
  if (
    type === "keyDown" &&
    (holding === "clicked" || holding === "interrupted")
  )
    holding = false;
}
async function release() {
  await share();
  if (!bar || bar.isDestroyed()) return;
  const focused = bar.isFocused();
  if (mac && (focused || lastApp.forward)) {
    handedBack = performance.now();
    if (focused) bar.blur();
    await lastApp.restore(guard.signal, 3);
    // macOS can take a while, and the ring only starts to fade in after that.
    handedBack = performance.now();
    return;
  }
  if (!focused) {
    if (driver.gnome) await driver.release();
    return;
  }
  handedBack = performance.now();
  if (driver.hypr) {
    await driver.release();
    // The bar hears about it a little later. Until then, it wouldn't hide, and
    // it would be in the picture.
    for (let i = 0; i < 25 && !bar.isDestroyed() && bar.isFocused(); i++)
      await delay(10);
    return;
  }
  if (linux) {
    bar.hide();
    bar.showInactive();
    if (driver.gnome) await driver.release();
    return;
  }
  // Remember the window only if Windows agreed to give it the keyboard.
  let window;
  const forced = letGo(bar, origin(), (target) => {
    window = driver.focus?.(target) ? target : undefined;
  });
  return { forced, window };
}
function watchEscape() {
  if (!globalShortcut.isRegistered("Escape"))
    globalShortcut.register("Escape", () => {
      const now = Date.now();
      if (now - escapeTime < 1000) {
        stop();
        hideBar();
      } else {
        stop();
        watchEscape();
        clearTimeout(escapeTimer);
        escapeTimer = setTimeout(() => {
          if (!busy && !voice && !numbers.active)
            globalShortcut.unregister("Escape");
        }, 1050);
        end("note", tr("Stopped. Press Esc again to hide."));
      }
      escapeTime = now;
    });
}
function clearOverlay() {
  clearTimeout(clearMarks);
  clearTimeout(pointerTimer);
  if (overlay && !overlay.isDestroyed()) {
    overlay.hide();
    if (pointing) overlay.setContentProtection(false);
    pointing = false;
    overlay.webContents.send("clear");
  }
}
const screenSource = (sources) =>
  workScreen.source(
    sources,
    windows
      ? (display) =>
          display.id === screen.getPrimaryDisplay().id
            ? driver.primaryScreen()
            : driver.screenNumber(monitorPixels(display))
      : undefined,
  );
const sharing = createShare(async () => {
  if (windowOnly.active) return windowOnly.source();
  const selected = driver.gnome && driver.portal.bounds;
  if (driver.gnome && !selected) return null;
  const sources = await desktopCapturer.getSources({
    types: ["screen"],
    thumbnailSize: { width: 0, height: 0 },
  });
  if (!driver.gnome) return screenSource(sources);
  return selected === driver.portal.bounds
    ? portalSource(sources, screen.getAllDisplays(), selected)
    : null;
});
// Without a chosen screen, a request works on the one with the window the person
// is in, or with their pointer if there is none. It stays there until it ends,
// so the picture, the checks and the input are always about the same screen.
// Between requests, live video follows the window, and never the pointer alone.
let placed,
  displayVersion = 0;
const pointerDisplay = () =>
  screen.getDisplayNearestPoint(screen.getCursorScreenPoint());
const barDisplay = () => screen.getDisplayMatching(bar.getBounds());
// Undefined without a window, and null if it's unclear which screen it's on.
async function windowDisplay(signal = guard.signal, noted = false) {
  let frame;
  if (windows) {
    const window =
      noted || bar.isFocused()
        ? previous
        : await inFront(() => signal.throwIfAborted());
    frame = window && driver.frameOf?.(window);
    // Only the desktop and the taskbar say nothing about a display.
    if (
      window &&
      !frame &&
      !driver.desktop?.(window) &&
      !driver.passing?.(window)
    )
      return null;
  } else if (mac) {
    frame = topFrame();
    if (frame === null) return null;
  } else {
    frame = await x11Frame();
    if (frame === null) return null;
    if (frame && coversAll(frame)) return;
  }
  if (!frame) return;
  // Compare in the window's own units, also when two screens have different
  // scales. More than half of it must be on one screen.
  const [found] = workScreen.all().filter((display) => {
    const rect = areaOf(display);
    const overlap = (start, size) =>
      Math.max(
        0,
        Math.min(frame[start] + frame[size], rect[start] + rect[size]) -
          Math.max(frame[start], rect[start]),
      );
    return (
      2 * overlap("x", "width") * overlap("y", "height") >
      frame.width * frame.height
    );
  });
  return found ?? null;
}
// A command at the pointer is about what's under it, whatever has the keyboard.
const atPointer = (steps) =>
  steps.length === 1 &&
  steps[0].x == null &&
  (steps[0].action === "scroll" || steps[0].action.includes("click"));
const idleDisplay = () => !busy && executing === undefined && !reviewing();
// Run this on the right screen, unless the request ends first.
async function inPlace(run) {
  const token = epoch;
  await followScreen();
  if (token !== epoch) throw Error("Cancelled");
  return run();
}
async function followScreen({ pointer = false, idle = false } = {}) {
  if (!multiple() || !workScreen.automatic || numbers.active) return;
  const token = epoch;
  if (!idle && placed === token) return;
  const { signal } = guard;
  if (voiceHandoff && !(await voiceHandoff)) return;
  // When it's unclear, stay where it was. The checks before each input still
  // decide.
  let display = pointer
    ? undefined
    : await windowDisplay(signal).catch(() => null);
  if (display === undefined && !idle) display = pointerDisplay();
  if (
    signal.aborted ||
    token !== epoch ||
    numbers.active ||
    reviewing() ||
    (idle && !idleDisplay())
  )
    return;
  if (display) workOn(display);
  if (!idle) placed = token;
}
// The last two pictures for an AI, and the last two of the display before. A
// live conversation can still answer one of those.
let pictures = [];
let left = { pictures };
function workOn(display) {
  const from = shared();
  if (!workScreen.follow(display.id)) return false;
  displayVersion++;
  left = { pictures, display: from };
  pictures = [];
  // An open picture, and anything read from it, is about the other screen.
  guard.moved();
  sharing.end();
  releaseScreen();
  clearOverlay();
  return true;
}
// An app can open on another screen, or a link can bring a window forward there.
// Paraglide did that itself, so it goes on there, unless the person did something.
// It never opens or clicks anything again.
async function followedStep(action, { hand, atApp }) {
  const from = shared().id;
  const touched = () => {
    const now = guard.hands();
    return ["clicks", "strokes"].some(
      (k) => hand[k] != null && now[k] - hand[k] > (hand.own[k] ?? 0),
    );
  };
  // Linux doesn't say what the person clicked. Only an app that Paraglide just
  // opened is surely its own doing.
  if (hand.clicks == null && action !== "open") return false;
  const { signal } = guard;
  // An app can take a moment to come forward.
  for (let i = 0; i < (action === "open" ? 12 : 1); i++) {
    if (i) await delay(100);
    signal.throwIfAborted();
    if (touched()) return false;
    if (atApp && !atApp()) continue;
    const display = await windowDisplay(signal);
    signal.throwIfAborted();
    if (display && display.id !== from)
      return !touched() && !bar.isFocused() && workOn(display);
    if (atApp) return false;
  }
  return false;
}
function cancel({ keepWarm = true } = {}) {
  clearThinkingBar();
  browser.cancel();
  hermesRun?.kill();
  hermesRun = undefined;
  openclawRun?.kill();
  openclawRun = undefined;
  // Words can interrupt before we know the whole command.
  guard.reset(numbers.active, { keepWarm });
  disarm();
  voiceHandoff = undefined;
  epoch++;
  placed = undefined;
  ui("cancel");
  if (!numbers.active) clearOverlay();
}
function stop(message = "") {
  const blocked = message && guard.blocked && guard.reason;
  // A routine run that fails here records the failure for lastResult.
  if (routineCapture && message) {
    routineCapture.error = message;
    routineCapture.settled = true;
  }
  windowOnly.clear();
  candidate = undefined;
  forgetLesson();
  setup?.stopTrial();
  numbers.clear();
  shortcuts.reset();
  clearTimeout(idleTimer);
  clearTimeout(escapeTimer);
  cancel({ keepWarm: false });
  sharing.end();
  pictures = [];
  left = { pictures };
  live?.close();
  live = null;
  // Ends GNOME's screen sharing. Only a new command or voice session opens it.
  driver.close?.();
  // Release the OCR pool with the session; a new one is built on demand.
  closeLabelWorker();
  voice = busy = holding = false;
  visibility?.cancelFocus?.();
  visibility?.restore(false);
  presence?.setToolTip("Paraglide");
  globalShortcut.unregister("Escape");
  ui("reset");
  if (blocked) {
    request = null;
    end("notice", unsure(tr, blocked, false));
  } else if (message) problem(message);
}
function listeningTip() {
  return liveModels[provider()] || provider() === "minicpm"
    ? tr("Paraglide · Sharing screen and microphone")
    : tr("Paraglide · Listening");
}
// Ran without the AI.
const ranHere = (request) =>
  !!request && (request.number !== undefined || isWorkflow(request.text));
function finish(message, kind = "done") {
  clearThinkingBar();
  if (memorySessionStale && !voice) {
    memorySessionStale = false;
    try {
      live?.close();
    } catch {}
    live = null;
  }
  const here =
    lesson || request === null || (!request && voice) || ranHere(request);
  if (guard.doubtful || (here && guard.unverified)) {
    kind = "notice";
    // It held the rest back, because the keys would have gone somewhere else.
    if (here) request = null;
    else if (request) request.inspect = true;
    message =
      guard.lost && !here
        ? paused(tr("Paused · The target changed. Ask again."))
        : unsure(tr, guard.reason, !here);
  } else if (guard.unverifiedLaunch) {
    kind = "note";
    message = tr("Did that work?");
  }
  if (lesson && !lesson.editor) {
    request = null;
    if (
      guard.unverifiedLaunch ||
      kind === "notice" ||
      kind === "paused" ||
      (kind === "missed" && message)
    )
      forgetLesson();
    else if (lesson.failed) {
      forgetLesson();
      kind = "reply";
      message += "\n" + tr("Draft discarded. Use up to eight supported steps.");
    } else showProgress();
  }
  guard.reset(numbers.active, { keepWarm: true });
  restPointer();
  visibility?.restore();
  presence?.setToolTip(voice ? listeningTip() : "Paraglide");
  disarm();
  voiceHandoff = undefined;
  placed = undefined;
  busy = false;
  if (holding === "interrupted") holding = "clicked";
  if (routineCapture) {
    routineCapture.text = typeof message === "string" ? message : "";
    // A paused run is the person taking over, not a result to report.
    routineCapture.settled = kind !== "paused";
  }
  if (pendingSuggestion) {
    if (typeof message === "string") {
      message += "\n\n" + pendingSuggestion;
      // The suggestion must be read and answered, not flashed past.
      if (kind === "done") kind = "reply";
    }
    pendingSuggestion = undefined;
  }
  end(kind, message);
  ui("busy", false);
  if (!voice) {
    if (!numbers.active) globalShortcut.unregister("Escape");
    releaseScreen();
    clearTimeout(idleTimer);
    idleTimer = setTimeout(() => {
      live?.close();
      live = null;
    }, 90000);
  }
}
// Only monitor physical input while a model is deciding what to do.
const cursor = () =>
  compositor ? driver.cursor() : screen.getCursorScreenPoint();
// On a Mac and on Windows, Paraglide has its own pointer, so people can keep
// using their mouse. On Linux it still drives the only one there is. It waits
// until that rests, and a hand on the mouse during a click takes over.
const ownPointer = !linux;
const pointer = new Pointer({
  driver,
  cursor: () =>
    windows ? driver.cursorPixels() : screen.getCursorScreenPoint(),
});
const tookMouse = (from, to) =>
  !ownPointer && movedDuringAction(config.pointerMode, from, to);
// When the person last moved the shared pointer, as far as we saw.
let mouseMoved = -Infinity;
let strayed;
// Where the shared pointer was right after Paraglide's last click.
let parked = null;
const samePlace = (a, b) => a.x === b.x && a.y === b.y;
// On X11, whether nobody used the mouse or keyboard since then.
const unusedSince = idleSince({
  exact: x11Idle(),
  seconds: () => powerMonitor.getSystemIdleTime(),
  delay,
});
// Its next move counts from here. Paraglide's own moves aren't the person's.
function watchPointer(place) {
  strayed = watchMovement(config.pointerMode);
  strayed(place);
}
function sawPointer(place) {
  // A first look can't tell a resting pointer from a moving one.
  if (strayed && !strayed(place)) return;
  mouseMoved = performance.now();
  watchPointer(place);
}
// Somebody can be dragging a file, and Linux doesn't say if a button is down.
// Paraglide takes the pointer only once it rests, and gives up after 5 seconds.
async function pointerRests(check) {
  const deadline = performance.now() + 5000;
  for (;;) {
    const place = await check();
    const now = performance.now();
    if (now - mouseMoved >= 250) return place;
    if (now >= deadline) throw Error("Paused · You took control");
    await delay(40);
  }
}
let monitor, voiceStrokes;
// A whole keystroke can fit between two timer ticks. Only compare counts
// while the model is working, never across our own keys or an approval.
const typedDuringVoice = () =>
  voiceStrokes != null && driver.strokes() !== voiceStrokes;
function disarm() {
  clearInterval(monitor);
  monitor = null;
  voiceStrokes = null;
  hearing = false;
}
function arm() {
  handBack();
  disarm();
  if (voice && ownPointer) {
    countInput();
    voiceStrokes = driver.strokes?.();
  }
  let reading = false;
  const id = (monitor = setInterval(
    async () => {
      if (reading) return;
      reading = true;
      let typing, failed;
      try {
        if (voiceHandoff) failed = !(await voiceHandoff);
        if (id !== monitor) return;
        const place = !ownPointer && (await cursor());
        if (id !== monitor) return;
        if (place) sawPointer(place);
        if (visibility?.handoff) {
          const attempt = visibility.handoff;
          failed ||= !(await attempt.promise);
          if (id !== monitor) return;
          if (attempt !== visibility.handoff) return;
          if (failed) visibility.cancelFocus();
        }
        if (bar.isDestroyed()) return disarm();
        typing = driver.typing() || typedDuringVoice();
        if (typing && ownPointer && !bar.isFocused()) {
          // Keep following the request, but reserve the keyboard for the
          // person until the turn ends, including gaps between keystrokes.
          const separate =
            guard.concurrent ||
            (voice
              ? (await guard.focused())?.frame
              : multiple() && (await guard.otherScreen()) === true);
          if (separate) {
            if (id !== monitor) return;
            guard.concurrent = true;
            typing = false;
          }
        }
      } catch (e) {
        if (id === monitor) stop(e.message);
        return;
      } finally {
        reading = false;
      }
      if (id !== monitor) return;
      if (bar.isDestroyed()) return disarm();
      if (failed || typing || bar.isFocused()) {
        // A local lookup can still be waiting before a client exists.
        if (live) live.interrupt();
        else cancel();
        if (typing && !bar.isFocused() && driver.keyStuck?.())
          finish(
            paused(
              tr(
                "A key is still held down. Press Ctrl, Shift and Alt once, then choose Carry on.",
              ),
            ),
            "notice",
          );
        else finish(tr("Paused. You took over."), "paused");
      }
    },
    driver.hypr ? 140 : 45,
  ));
}
// GNOME's latest picture can still show the bar after it's gone.
function barLeaves(seen) {
  let area = null;
  try {
    area = coverage(bar.getBounds(), shared());
    if (!area) return; // It's on another display.
  } catch {
    // Without its place, the next picture only waits for a moment.
  }
  driver.leaving(seen ? area : null);
}
let requestId = 0;
const requests = new Map();
ipcMain.on("result", (event, id, value, error) => {
  if (fromBar(event)) requests.get(id)?.(value, error);
});
async function capture(signal) {
  const output = await driver.monitor(signal);
  signal?.throwIfAborted();
  const shot = await driver.screenshot(output.name, signal);
  signal?.throwIfAborted();
  const img = driver.gnome
    ? nativeImage.createFromBitmap(shot.image, {
        width: shot.width,
        height: shot.height,
      })
    : nativeImage.createFromBuffer(shot);
  if (img.isEmpty()) throw Error("No screen image from the desktop.");
  return img;
}
// Every picture of the screen, without Paraglide's own pointer in it.
const media = (kind, arg) =>
  unseen && kind !== "record"
    ? unseen.read(() => takeMedia(kind, arg))
    : takeMedia(kind, arg);
async function takeMedia(kind, arg) {
  if (!windowOnly.active) return captureMedia(kind, arg);
  if (kind !== "frame" && kind !== "zoom") throw Error(unsupported);
  return windowOnly.read(() => captureMedia(kind, arg));
}
// Windows 11 26H2 can refuse live video of the screen to an app like this one,
// even if its settings allow it. Until the screen is released, take a new
// picture each time instead. Never go around somebody's own choice there.
const refused =
  "Paraglide couldn’t see the screen. Check screen capture in Windows Settings.";
let stills = false;
function releaseScreen() {
  stills = false;
  ui("release");
}
async function still() {
  const display = shared();
  const { width, height } = monitorPixels(display);
  const sources = await desktopCapturer.getSources({
    types: ["screen"],
    thumbnailSize: { width, height },
  });
  if (shared().id !== display.id) throw Error("Display changed. Ask again.");
  const img = screenSource(sources)?.thumbnail;
  if (!img || img.isEmpty()) throw Error(refused);
  return img;
}
async function captureMedia(kind, arg) {
  if (driver.gnome && kind === "record") shared();
  if (kind === "record") return fromStream(kind, arg);
  if (compositor) return part(await capture(), kind, arg);
  if (stills) return part(await still(), kind, arg);
  try {
    return await fromStream(kind, arg);
  } catch (error) {
    if (error.message !== refused || windowOnly.active || capturesOff())
      throw error;
    const token = epoch;
    const img = await still();
    if (token === epoch) stills = true;
    return part(img, kind, arg);
  }
}
function part(img, kind, arg) {
  if (kind === "zoom") return compositorDetail(img, arg);
  if (kind !== "crop") return jpeg(img);
  const { width, height } = img.getSize();
  return img
    .crop({
      x: Math.floor((width * arg.x) / 1000),
      y: Math.floor((height * arg.y) / 1000),
      width: Math.max(1, Math.floor((width * arg.w) / 1000)),
      height: Math.max(1, Math.floor((height * arg.h) / 1000)),
    })
    .toDataURL();
}
function fromStream(kind, arg) {
  return new Promise((resolve, reject) => {
    const id = ++requestId;
    // Don't say that it timed out. That would read like a lost connection.
    const timer = setTimeout(
      () => requests.get(id)?.(null, "Paraglide couldn’t see the screen."),
      25000,
    );
    requests.set(id, (value, error) => {
      clearTimeout(timer);
      requests.delete(id);
      if (error) reject(Error(error));
      else resolve(value);
    });
    ui("media", {
      id,
      kind,
      arg,
      windowOnly: windowOnly.active,
      fresh: driver.gnome && kind === "record",
    });
  });
}
// The overlay needs only the offset on its own screen. Keep the native
// desktop origin and any accessibility data in the main process.
function sendMark(step, point, bounds) {
  if (!point) return overlay.webContents.send("mark", step);
  const x = point.x - bounds.x,
    y = point.y - bounds.y;
  if (!(x >= 0 && y >= 0 && x < bounds.width && y < bounds.height))
    throw Error("Display changed. Ask again.");
  overlay.webContents.send("mark", step, { x, y });
}
// Marks from an earlier request can still be up on another screen.
function coverScreen() {
  const { bounds } = shared();
  const now = overlay.isVisible() && overlay.getBounds?.();
  if (now && ["x", "y"].every((k) => now[k] === bounds[k])) return;
  overlay.setBounds(bounds);
  // Between displays with another scale, Windows sizes a window for the old one.
  if (windows && multiple()) overlay.setBounds(bounds);
}
function mark(s, center) {
  if (!overlay || overlay.isDestroyed()) return;
  coverScreen();
  overlay.showInactive();
  if (windows && s.action === "label") {
    const bounds = monitorPixels(shared());
    sendMark(s, center ?? gridPoint(bounds, s), bounds);
  } else sendMark(s);
  clearTimeout(clearMarks);
  clearTimeout(pointerTimer);
  if (s.action !== "numbers") clearMarks = setTimeout(clearOverlay, 7000);
}
// Paraglide's own pointer glides to where it's about to act. It's kept out of
// screenshots, or the check that nothing changed there would see it.
let pointing = false,
  pointerTimer,
  unseen;
async function showPointer({ x, y }, point, bounds) {
  if (!overlay || overlay.isDestroyed()) return;
  clearTimeout(pointerTimer);
  clearTimeout(clearMarks);
  coverScreen();
  if (!pointing && overlay.isVisible()) unseen?.leave();
  pointing = true;
  overlay.setContentProtection(true);
  unseen?.show();
  overlay.showInactive();
  const slow = !!config.slow;
  sendMark({ action: "pointer", x, y, slow }, windows && point, bounds);
  await delay(slow ? 720 : 220);
}
function tapPointer() {
  if (!pointing) return;
  unseen?.show();
  overlay.webContents.send("mark", { action: "tap" });
}
// It stays between steps and leaves soon after the work ends.
function restPointer() {
  if (!pointing) return;
  clearTimeout(pointerTimer);
  pointerTimer = setTimeout(clearOverlay, 900);
}
async function openProgram(name) {
  if (folders.includes(name)) {
    const error = await shell.openPath(app.getPath(name));
    if (error) throw Error("Could not open the " + name + " folder.");
    return;
  }
  // A custom command can name any link, file or folder.
  if (/^(?:https?|file):\/\//i.test(name)) {
    await shell.openExternal(name);
    return;
  }
  if (/[/\\]/.test(name)) {
    const error = await shell.openPath(name);
    if (error) throw Error("Could not open " + name + ".");
    return;
  }
  if (linux) {
    await driver.launch(name);
    return;
  }
  if (process.platform === "win32" && windowsApps.includes(name))
    return openWindowsApp(name);
  const target = programs[name][mac ? 0 : 1];
  if (mac) {
    await promisify(execFile)("/usr/bin/open", ["-a", target]);
    return target + ".app";
  }
  if (target.endsWith(".exe")) {
    await new Promise((resolve, reject) => {
      const child = require("node:child_process").spawn(target, [], {
        detached: true,
        stdio: "ignore",
      });
      child.once("error", reject);
      child.once("spawn", () => {
        child.unref();
        resolve();
      });
    });
    // calc.exe hands off to a packaged app with a different executable.
    if (target !== "calc.exe") return target;
  } else await shell.openExternal(target);
}
function programInFront(expected) {
  const app = frontApp();
  return mac
    ? app?.file === expected
    : app?.id.toLowerCase() === expected.toLowerCase();
}
// A browser link, folder or Store app can be handed off without identifying
// the receiving app. Don't take a screenshot to confirm a local command.
async function openLocal(name, signal) {
  const expected = await openProgram(name);
  signal.throwIfAborted();
  // Give a cold start a moment. Only re-read the app in front, never launch
  // again or send input to find out whether the handoff worked.
  for (let i = 0; expected && i < 6; i++) {
    await delay(200);
    signal.throwIfAborted();
    if (programInFront(expected)) return;
  }
  guard.unverifiedLaunch = true;
}
// Whether opening this app brings back a window that's in front already. On
// Windows, most apps open another one, and text has to wait for that.
function alreadyThere(name) {
  const target = programs[name]?.[mac ? 0 : 1];
  const app = target && frontApp();
  if (!app) return false;
  if (mac) return app.file === target + ".app";
  return (
    app.id.toLowerCase() === target.replace(/:$/, ".exe") && /:$/.test(target)
  );
}
// What the bar says while something happens. Never the words being typed.
function doing({ action, text }) {
  if (action === "open")
    return tr("Opening {name}", {
      name: text.replace(/^\w/, (c) => c.toUpperCase()),
    });
  return tr(
    {
      move: "Moving the mouse",
      click: "Clicking",
      double_click: "Clicking",
      right_click: "Clicking",
      type: "Typing",
      press: "Pressing keys",
      scroll: "Scrolling",
      copy_region: "Taking a screenshot",
      record: "Recording",
    }[action] || "Working",
  );
}
// Connections report these steps in English. Anything else is a reply that
// is still being written.
const steps = {
  "Transcribing locally…": "Working",
  "Looking…": "Looking at your screen",
  "Thinking…": "Thinking",
  "Thinking locally…": "Thinking",
  "Checking…": "Checking the result",
  "Connecting to ChatGPT…": "Connecting to ChatGPT",
};
function progress(text) {
  if (text === "Listening…") return ui("listening");
  if (Object.hasOwn(steps, text)) return status(tr(steps[text]));
  ui("answering", text);
}
let executing;
// A foreground capture can hide Stop for the entire model round trip. Give
// quick replies a chance to finish, then restore only a bar we parked.
let thinkingTimer, beforeNextStep;
function clearThinkingBar() {
  clearTimeout(thinkingTimer);
  beforeNextStep = undefined;
}
function hideThinkingBar() {
  const hide = beforeNextStep;
  clearThinkingBar();
  return hide?.();
}
// Count the person's clicks and keys as they come, from the first picture until
// nothing is running and the microphone is off. A Mac does that itself. Windows forgets a short click that
// brought another window to the front.
let counting;
function countInput() {
  if (counting || process.platform !== "win32") return;
  counting = setInterval(() => {
    driver.clicks?.();
    driver.strokes?.();
    if (busy || voice || executing !== undefined) return;
    clearInterval(counting);
    counting = undefined;
  }, 10);
  counting.unref?.();
}
async function act(steps, localOnly = false, checkCapture) {
  validate(steps);
  // Dry run: describe the validated batch, send no input at all.
  if (dryRunOn(config) && !localOnly) return dryRunPreview(steps);
  if (!steps.every((s) => ["label", "line", "box", "wait"].includes(s.action)))
    acted = true;
  const current = lesson;
  if (!current || current.editor)
    return runBatch(steps, localOnly, undefined, checkCapture);
  const token = epoch;
  try {
    const result = await runBatch(steps, localOnly, undefined, checkCapture);
    if (current === lesson && token === epoch) {
      if (guard.unverified || guard.unverifiedClick || guard.skipped)
        current.failed = true;
      else current.add(steps);
    }
    return result;
  } catch (error) {
    current.failed = true;
    throw error;
  }
}
// A workflow resolves names as the desktop changes. Keep ownership of the
// desktop and the expected pointer for the entire sequence, including waits.
async function runBatch(steps, localOnly, resolveStep, checkCapture) {
  if (request?.readOnly) throw Error("Look again only checks the result.");
  if (executing === epoch || reviewing())
    throw Error("Paused · Another action is pending.");
  const token = (executing = epoch);
  countInput();
  try {
    const hiding = hideThinkingBar();
    if (hiding) await hiding;
    if (token !== epoch || reviewing()) throw Error("Cancelled");
    const progress = { index: 0, result: "" };
    try {
      return await execute(
        steps,
        localOnly,
        resolveStep,
        checkCapture,
        progress,
      );
    } catch (error) {
      // Only an AI that looks at the result can decide again.
      const ai = !localOnly && !resolveStep && checkCapture;
      const again = ai && token === epoch && !reviewing();
      const ran = steps.slice(0, progress.index);
      const said = again && (await guard.lookAgain(error, ran));
      if (!said || token !== epoch) throw error;
      // What it learned about the steps before still counts.
      return [progress.result, said].filter(Boolean).join(" ");
    }
  } finally {
    if (executing === token) executing = undefined;
  }
}
const contains = ({ x, y, width, height }, point) =>
  point.x >= x && point.y >= y && point.x < x + width && point.y < y + height;
// The middle of the window in use, as a step has it. Null if that isn't clear.
async function windowMiddle(bounds) {
  const at = await guard.focused();
  const frame = at?.frame;
  if (!frame) return null;
  const middle = (from, size) =>
    (Math.max(0, from) + Math.min(1000, from + size)) / 2;
  const x = middle(frame.x, frame.w),
    y = middle(frame.y, frame.h);
  return contains(bounds, gridPoint(bounds, { x, y })) ? { x, y } : null;
}
const needsAccess = "Allow Accessibility in Settings to control apps.";
const trusted = () => systemPreferences.isTrustedAccessibilityClient(false);
// The same without waiting, or null. Only Windows can tell at once.
function frontNow() {
  const window = process.platform === "win32" && driver.active();
  return window && !driver.passing?.(window) ? window : null;
}
// The window that has the keyboard, once Windows has finished moving it.
const inFront = (check, expected) =>
  foreground(driver.active, check, delay, {
    expected,
    passing: driver.passing,
  });
async function keyboardTarget(signal, check, expected) {
  signal.throwIfAborted();
  let target;
  if (process.platform === "win32") target = await inFront(check, expected);
  else if (mac) target = await settledWindow(frontWindow, expected, delay);
  else if (driver.keyboardTarget) target = await driver.keyboardTarget(signal);
  else return null;
  signal.throwIfAborted();
  if (!target) throw Error("Paused · The target changed. Ask again.");
  return target;
}
// Choosing a screen or pausing ends the previous Windows reader. A picture
// can't wait for a cold reader, but an input must get a fresh answer. Pausing
// immediately would close the new reader on every attempt to carry on.
async function screenForInput(signal) {
  const starting = windows && guard.access.warm?.(signal);
  // The reader is needed only if Windows can't tell by itself.
  if (!starting || (await windowFrame())) return guard.otherScreen();
  const version = barFocusVersion;
  const before = guard.hands();
  const target = await inFront(() => signal.throwIfAborted());
  const ready = await starting;
  signal.throwIfAborted();
  if (!ready) throw Error(needsFocus);
  const away = await guard.otherScreen();
  signal.throwIfAborted();
  const now = guard.hands();
  if (
    bar.isFocused() ||
    version !== barFocusVersion ||
    !target ||
    target !== driver.active() ||
    now.clicks !== before.clicks ||
    driver.pressing()
  )
    throw Error("Paused · You took control");
  if (now.strokes !== before.strokes || driver.typing()) {
    if (!voice) throw Error("Paused · You took control");
    guard.concurrent = true;
  }
  return away;
}
// Something was heard, and it could be “stop” or a door. Find out before the
// next step. A clip ends by itself, and so does turning it into text.
async function soundsClear(signal) {
  while (live?.speech?.unclear) {
    await delay(25);
    signal.throwIfAborted();
  }
}
async function execute(steps, localOnly, resolveStep, checkCapture, progress) {
  checkCapture?.();
  if (windowOnly.active) scopedBatch(steps);
  if (typedDuringVoice()) guard.concurrent = true;
  disarm();
  if (!localOnly) shortcuts.reset();
  const token = epoch;
  const { signal } = guard;
  if (voiceHandoff) {
    const ready = await voiceHandoff;
    signal.throwIfAborted();
    if (!ready) throw Error("Paused · You took control");
  }
  const usePixels =
    windows &&
    (!!resolveStep ||
      steps.some(
        ({ action }) =>
          action.includes("click") || action === "move" || action === "scroll",
      ));
  let inputDisplay = usePixels && shared();
  const area = () =>
    inputDisplay ? monitorPixels(inputDisplay) : shared().bounds;
  let bounds = compositor ? await driver.monitor() : area();
  const position = inputDisplay ? pointer.cursor : cursor;
  const checkDisplay = () => {
    if (!inputDisplay) return;
    const current = shared();
    const now = monitorPixels(current);
    if (
      current.id !== inputDisplay.id ||
      current.scaleFactor !== inputDisplay.scaleFactor ||
      current.rotation !== inputDisplay.rotation ||
      ["x", "y", "width", "height"].some((k) => bounds[k] !== now[k])
    )
      throw Error("Display changed. Ask again.");
  };
  const split = multiple();
  // “Click” and “scroll down” are about what's under the pointer. No keys are
  // sent, so it doesn't matter which screen the keyboard is on.
  const pointed =
    split && localOnly && workScreen.automatic && atPointer(steps);
  const checkPoint = (point) => {
    if (!contains(bounds, point)) throw Error(needsFocus);
  };
  let background = false,
    physical = false,
    away = false,
    // On Linux, the shared pointer is Paraglide's until this step is done.
    steering = false;
  let atApp,
    typedIn,
    returned,
    last = await position(),
    result = "";
  const check = async (reviewed = false) => {
    checkCapture?.();
    if (token !== epoch) throw Error("Cancelled");
    // The question just closed. Its app may not have the keyboard back yet.
    if (reviewed && process.platform === "win32") await inFront(() => check());
    if (windowOnly.active) await windowOnly.verify();
    if (split && physical && !pointed && (await guard.otherScreen()) !== away)
      throw Error(needsFocus);
    // Read the pointer after any pending release, then verify which window
    // owns the keyboard. Both compositor lookups can take time.
    const attempt = visibility?.handoff;
    if (attempt) {
      await attempt.promise;
      signal.throwIfAborted();
    }
    const current = await position();
    checkDisplay();
    if (attempt !== visibility?.handoff)
      throw Error("Paused · You took control");
    if (attempt || returned) {
      const ready = await visibility.returned(signal, returned);
      signal.throwIfAborted();
      if (!ready) {
        if (attempt && attempt === visibility.handoff) visibility.cancelFocus();
        throw Error("Paused · You took control");
      }
      if (ready !== true) returned = ready;
    }
    if (!ownPointer && (reviewed || !steering)) last = current;
    if (!ownPointer && !steering) sawPointer(current);
    checkCapture?.();
    if (token !== epoch) throw Error("Cancelled");
    if (
      (steering && tookMouse(last, current)) ||
      bar.isFocused() ||
      (driver.typing() && !background && (physical || !guard.concurrent))
    )
      throw Error("Paused · You took control");
    return current;
  };
  // The work went on to another screen. An AI hasn't seen it yet, so it looks
  // before the next step. A workflow finds its next button there by itself.
  const relocated = (index) => {
    if (inputDisplay) inputDisplay = shared();
    bounds = area();
    if (!checkCapture) return false;
    result =
      "The window is on another display now, and the next image shows that display." +
      (index + 1 < steps.length ? " Remaining actions were skipped." : "");
    return true;
  };
  for (const [index, step] of steps.entries()) {
    Object.assign(progress, { index, result });
    await soundsClear(signal);
    away = background = physical = false;
    if (steering) watchPointer(last);
    steering = false;
    let s = step;
    if (resolveStep) {
      await check();
      s = await resolveStep(step, check);
      await check();
      if (!s) continue;
      validate([s]);
      if (windowOnly.active) scopedBatch([s]);
    }
    const a = s.action;
    if (token !== epoch) throw Error("Cancelled");
    const pointerInput = a.includes("click") || a === "scroll";
    physical = pointerInput || ["press", "type", "move", "open"].includes(a);
    if (voice && ownPointer && driver.typing()) guard.concurrent = true;
    // Without a place, it means where the person is pointing.
    if (!ownPointer && pointerInput && s.x == null) {
      await pointerRests(check);
      steering = true;
    }
    if (split && physical) {
      // Without it, a Mac can't say which window has the keyboard either.
      if (mac && a !== "open" && !trusted()) throw Error(needsAccess);
      away = !pointed && (await screenForInput(signal));
      signal.throwIfAborted();
      // On Linux there's only one pointer, and no way to press a button in a
      // window behind the one in use.
      if (away == null || (away && linux)) throw Error(needsFocus);
      if (pointerInput && s.x == null) {
        // The AI can ask to scroll while the pointer rests on another screen.
        const middle =
          !localOnly && a === "scroll" && !contains(bounds, last)
            ? await windowMiddle(bounds)
            : null;
        if (middle) s = { ...s, ...middle };
        else checkPoint(last);
      }
    }
    if (physical && (away || guard.concurrent || guard.backgroundWindow)) {
      if (windowOnly.active || localOnly || a !== "click" || s.x == null)
        throw Error(needsFocus);
      background = true;
    }
    if (
      (driver.hypr && a === "open") ||
      !["label", "line", "box", "open", "record"].includes(a)
    )
      await check();
    status(doing(s));
    // Approval may move the pointer. Preserve the original destination for
    // model clicks that omitted a position. Explicit built-in commands keep
    // their existing behavior, including the local scroll shortcut.
    if (!localOnly && a.includes("click") && s.x == null) {
      const x = ((last.x - bounds.x) * 1000) / bounds.width,
        y = ((last.y - bounds.y) * 1000) / bounds.height;
      if (!(x >= 0 && y >= 0 && x < 1000 && y < 1000))
        throw Error("Pointer outside the shared display.");
      s = { ...s, x, y };
      steering = false;
    }
    // Bind each key step before review. An earlier click may legitimately
    // select a window, but approval must never transfer to another one.
    const target =
      a === "type" || a === "press"
        ? await keyboardTarget(signal, check)
        : null;
    // An AI's text there would open Windows Search.
    if (!localOnly && a === "type" && driver.passing?.(target))
      throw Error(needsFocus);
    // A redraw or wait after typing must not hand the next key to a new
    // X11 window. A click, launch or key can intentionally change focus.
    if (typedIn && target && target !== typedIn)
      throw Error("Paused · The target changed. Ask again.");
    if (a.includes("click") || a === "open" || a === "press") typedIn = null;
    // A wait or a workflow lookup can separate the launch from the first
    // input. Check the app again once that input has its own target.
    if (physical && atApp) {
      if (!atApp()) throw Error("Paused · The target changed. Ask again.");
      atApp = null;
    }
    const checkKeys = async () => {
      const changed = "Paused · The target changed. Ask again.";
      if (
        target &&
        process.platform !== "win32" &&
        (await keyboardTarget(signal, check, target)) !== target
      )
        throw Error(changed);
      await stays?.();
      // A focus lookup can itself await a helper. Check takeover again.
      await check();
      // The window can be away for a moment. A click meanwhile still counts.
      const both = async () => {
        await check();
        await stays?.();
      };
      if (
        process.platform === "win32" &&
        (await inFront(both, target)) !== target
      )
        throw Error(changed);
      await stays?.();
      checkCapture?.();
    };
    // It arrives while the target is checked, and before any question.
    const p =
      s.x != null && (a === "move" || pointerInput) && gridPoint(bounds, s);
    const shown = ownPointer && p ? showPointer(s, p, bounds) : null;
    const before = localOnly
      ? {}
      : await guard.before(s, check, {
          requireReview: false, // only send-email/buy confirm; see Guard.asks
          background,
        });
    if (token !== epoch) throw Error("Cancelled");
    if (windowOnly.active && a === "click" && !before.pressed)
      throw Error(unsupported);
    if (background && !before.pressed) throw Error(needsFocus);
    let arrived = false,
      still;
    // What the person does from here on isn't part of this step. `own` is what
    // Paraglide is about to add to the counts. A Mac counts its shortcuts too.
    let hand;
    const starts = (own = {}) => {
      hand = {
        ...guard.hands(),
        scroll:
          a === "scroll"
            ? {
                x: s.x ?? ((last.x - bounds.x) * 1000) / bounds.width,
                y: s.y ?? ((last.y - bounds.y) * 1000) / bounds.height,
                // The person's own, which can be in the pictures too.
                mouse: ownPointer
                  ? () => {
                      const at = pointer.cursor();
                      return {
                        x: ((at.x - bounds.x) * 1000) / bounds.width,
                        y: ((at.y - bounds.y) * 1000) / bounds.height,
                      };
                    }
                  : undefined,
              }
            : null,
        own,
        window: frontNow(),
        there: a === "open" && alreadyThere(s.text),
        // The next keys, if any. They must not go where the person just clicked.
        keys: steps
          .slice(index + 1)
          .find(({ action }) => action === "type" || action === "press"),
      };
    };
    const clicking = async (place) => {
      if (before.confirm) await before.confirm(place);
      signal.throwIfAborted();
      checkCapture?.();
      const double = a === "double_click" ? 2 : 1;
      // Windows tells that a button went down, not how often.
      starts({ clicks: mac ? double : 1 });
      await driver.click(place, a === "right_click" ? "right" : "left", double);
      hand.at = performance.now();
      // Look once, so the next press counts by itself.
      driver.clicks?.();
    };
    starts({ strokes: mac && a === "press" ? 1 : 0 });
    const stays = !localOnly && target ? guard.stays() : null;
    const verify = async () => {
      if (localOnly) return;
      if (token !== epoch) throw Error("Cancelled");
      if (a === "move") return guard.hover(s, before);
      const feedback = await guard.after(s, steps[index + 1], {
        arrived,
        handed: !!before.pressed,
        settle: true,
        hand,
        target: before.target,
        // Another window can get the keyboard while the page still moves. So it
        // can between a click and the text for it.
        checkTakeover:
          !ownPointer &&
          (a === "scroll" || (a.includes("click") && hand.keys && still))
            ? check
            : null,
        still,
      });
      if (feedback) result = [result, feedback].filter(Boolean).join(" ");
    };
    if (before.pressed) {
      returned = null;
      Object.assign(hand, before.hands);
      tapPointer();
      await delay(55);
      await verify();
      if (guard.unverified) break;
      continue;
    }
    if (["label", "box", "line"].includes(a)) {
      mark(s);
      continue;
    }
    if (a === "copy_region") {
      if (visibility.park()) await delay(55);
      await check();
      const data = await media("crop", s);
      await check();
      const prefix = "data:image/png;base64,";
      if (!data.startsWith(prefix)) throw Error("Expected a PNG screenshot");
      const image = new Blob(
        [Buffer.from(data.slice(prefix.length), "base64")],
        {
          type: "image/png",
        },
      );
      await clipboard.write([new ClipboardItem({ "image/png": image })]);
      result = localOnly ? tr("Screenshot copied") : "Screenshot copied";
      continue;
    }
    if (a === "record") {
      ui("record", s.seconds);
      const data = await media("record", s.seconds);
      if (token !== epoch) return;
      const file = path.join(
        app.getPath("videos"),
        "Paraglide-" + Date.now() + ".webm",
      );
      await fs.promises.writeFile(file, Buffer.from(data));
      result = localOnly
        ? tr(mac ? "Saved to Movies" : "Saved to Videos")
        : "Saved " + path.basename(file);
      continue;
    }
    if (a === "open") {
      if (!localOnly) await check();
      signal.throwIfAborted();
      if (localOnly) {
        await openLocal(s.text, signal);
        returned = null;
        continue;
      }
      const expected = await openProgram(s.text);
      returned = null;
      if (expected) {
        atApp = () => programInFront(expected);
        hand.atApp = atApp;
      }
      await delay(220);
      if (
        split &&
        workScreen.automatic &&
        (await followedStep(a, { hand, atApp }))
      ) {
        if (relocated(index)) break;
        continue;
      }
      await verify();
      if (guard.unverified) break;
      continue;
    }
    if (a === "wait") {
      await delay(400);
      if (windowOnly.active) await check();
      continue;
    }
    if (mac && !trusted()) throw Error(needsAccess);
    if (ownPointer && (a === "move" || pointerInput)) {
      // Without a place, it means where the person is pointing.
      const at = p || (await check());
      if (p) last = p;
      await shown;
      await check();
      if (
        pointerInput &&
        visibility.park(windows ? screen.screenToDipPoint(at) : at)
      )
        await delay(35);
      if (a.includes("click") && !localOnly) {
        await guard.recheck(before, s);
        if (mac) {
          // Nothing comes forward while they are dragging.
          await pointer.free(before.verify ?? check);
          if (await bringForward(at, { signal, delay }))
            await guard.cameForward(before, s);
        }
      }
      const send = (place) => {
        checkCapture?.();
        checkDisplay();
        if (a === "scroll") return driver.scroll(s.dy);
        tapPointer();
        return clicking(place);
      };
      if (p && pointerInput) {
        await pointer.borrow(
          at,
          before.verify ?? check,
          send,
          windows && a === "scroll" ? wheelRest : undefined,
        );
        arrived = true;
      } else {
        await pointer.free(check);
        // A command at the pointer can outlive a screen check or a drag.
        // Check the click position and the pointer that receives the wheel.
        if (split && pointerInput) {
          checkPoint(at);
          checkPoint(pointer.cursor());
        }
        // Hovering only works while the real pointer stays there.
        if (pointerInput) await send(pointer.toScreen(at));
        else await driver.move(pointer.toScreen(at));
      }
    } else if (p) {
      steering = false;
      const start = await pointerRests(check);
      steering = true;
      const frames = config.slow ? 16 : 1;
      const verifyClick = a.includes("click") && !localOnly;
      if (pointerInput && visibility.park(p)) await delay(35);
      for (let i = 1; i <= frames; i++) {
        const next = {
          x: Math.round(start.x + ((p.x - start.x) * i) / frames),
          y: Math.round(start.y + ((p.y - start.y) * i) / frames),
        };
        // Finish a checked click in one move across the comparison area.
        // An intermediate hover can otherwise light up the button before
        // we compare it. Still catch replacements during the approach.
        const landing =
          verifyClick &&
          (i === frames ||
            (Math.abs(p.x - next.x) <= clickPatch.width / 2 &&
              Math.abs(p.y - next.y) <= clickPatch.height / 2));
        if (landing) await guard.recheck(before, s);
        await check();
        last = landing ? p : next;
        await driver.move(compositor ? last : screen.dipToScreenPoint(last));
        if (landing) break;
        if (frames > 1) await delay(12);
      }
      if (a.includes("click")) await delay(15);
      if (a.includes("click")) await check();
    }
    if (!ownPointer && pointerInput) {
      if (!p && visibility.park(last)) {
        await delay(35);
        await check();
      }
      if (a.includes("click")) {
        if (!p && !localOnly) {
          await guard.recheck(before, s);
          await check();
        }
        await clicking(last);
        // Without a hand on the mouse meanwhile, that's where the click went.
        // Then typing can follow into a box that was selected already.
        const clicked = performance.now();
        const there = await position();
        parked = there;
        arrived = !tookMouse(last, there);
        still = async () => {
          if (driver.x11 && (await unusedSince(clicked, signal))) return true;
          const place = await position();
          sawPointer(place);
          if (mouseMoved >= clicked) return false;
          // GNOME tells when somebody else presses a key, and that ends the
          // request. Hyprland doesn't tell. On X11, only the mouse can have moved
          // a little, or it was something else.
          if (driver.gnome) return true;
          return driver.x11 && samePlace(place, there) ? "used" : null;
        };
      }
      if (a === "scroll") {
        await check();
        await driver.scroll(s.dy);
      }
      // It arrived. Where the mouse goes now makes no difference to it.
      steering = false;
      watchPointer(last);
    }
    if (a === "press") {
      await checkKeys();
      // Otherwise our global stop shortcut intercepts Escape before it
      // reaches the active app (e.g. leaving a text box in Excalidraw).
      const sendEscape =
        s.text.trim().toLowerCase() === "escape" &&
        globalShortcut.isRegistered("Escape");
      if (sendEscape) globalShortcut.unregister("Escape");
      try {
        await driver.press(s.text, signal, target);
        // A text expander or a keyboard remapper looks at each key first and
        // passes it on a moment later. Until then, our shortcut would catch it
        // and end this request.
        if (sendEscape) await delay(150);
      } finally {
        if (sendEscape && token === epoch && (busy || voice)) watchEscape();
      }
    }
    if (a === "type" && driver.gnome && !(await driver.typable(s.text)))
      // Terminals paste from the selection, other apps from the clipboard.
      await paste(s.text, {
        places: [clipboard, clipboard.selection],
        ClipboardItem,
        signal,
        beforeSend: async () => {
          await delay(60);
          await checkKeys();
        },
        send: async () => {
          await driver.paste();
          await delay(250);
        },
      });
    else if (a === "type" && process.platform === "win32")
      await typeWindowsText(
        s.text,
        driver,
        async () => {
          await check();
          await stays?.();
          checkCapture?.();
        },
        (ms) => {
          if (!localOnly && token === epoch) live?.typingPause?.(ms);
          return delay(ms);
        },
        target,
      );
    else if (a === "type" && linux && driver.keyboardTarget) {
      // These desktops deliver each key to the current window. Never
      // queue the rest of the text while a focus change could redirect it.
      const gap = 12;
      await driver.letters?.(s.text);
      for (const character of s.text) {
        const start = performance.now();
        await checkKeys();
        signal.throwIfAborted();
        await driver.type(character, signal, target, check);
        if (!localOnly && token === epoch)
          live?.typingPause?.(performance.now() - start + gap);
        await delay(gap);
      }
      // A switch during the last key must stop even a single-character step.
      await checkKeys();
      typedIn = target;
    } else if (a === "type") {
      for (const chunk of windowOnly.active
        ? scopedText(s.text, mac)
        : mac
          ? macText(s.text)
          : driver.gnome
            ? s.text.match(/.{1,60}/gsu)
            : [s.text]) {
        await checkKeys();
        await driver.type(chunk, signal);
        await delay(12);
      }
    }
    // A click or key can change focus. A wait, a move or a mark can't
    // authorize a different window to receive the next step.
    if (a.includes("click") || a === "press") returned = null;
    if (a === "type") {
      guard.wrote(s.text);
      // On X11, Paraglide's own keys count as use too.
      hand.at = performance.now();
    }
    if (!localOnly) await delay(config.slow ? 250 : 55);
    await verify();
    if (
      split &&
      workScreen.automatic &&
      !localOnly &&
      !background &&
      !guard.concurrent &&
      (a.includes("click") || a === "press") &&
      (await followedStep(a, { hand })) &&
      relocated(index)
    )
      break;
    if (guard.unverified) break;
  }
  return result;
}
// The model ChatGPT picked when nobody chose one.
let chosen = "";
function configured() {
  return Boolean(config.provider || availableKey(config, providerEnv));
}
// Whether the private AI needs long for a picture on this computer. It stays
// true when the connection closes and opens again.
const privatePace = { slow: false };
// Same for Ollama/Studio: how slow this computer reads pictures (and
// whether frames already dropped a tier) must survive reconnects,
// not reset to full-size frames on every new client.
const localPace = { slow: false };
function connect(as) {
  if (waylandOnly) throw Error(tr(localOnlyMessage));
  if (!configured())
    throw Error(
      tr(
        "Choose a connection in Settings and save before sharing your screen.",
      ),
    );
  clearTimeout(idleTimer);
  if (live && !as) return live;
  const mode = as || provider();
  const key = apiKey();
  if (slots[mode] && mode !== "custom" && !key)
    throw Error("Check your " + serviceName(mode) + " API key.");
  const Client = {
    chatgpt: Subscription,
    openai: OpenAI,
    google: Google,
    api: Live,
    gemini: Gemini,
    routerlive: Gemini,
    here: LocalVision,
    ollama: LocalVision,
    studio: LocalVision,
    minicpm: MiniCPM,
    nvidia: Nvidia,
    openrouter: config.routerAudio ? OpenRouter : OpenRouterText,
    trustedrouter: TrustedRouter,
    vercel: Vercel,
    deepseek: DeepSeek,
    custom: CustomGateway,
  }[mode];
  let settled;
  // Only when a request is on its way. While somebody is still talking, the
  // bar stays, with Stop in reach.
  function prepare() {
    if (!reviewing() && visibility.park()) {
      presence?.setToolTip(voice ? listeningTip() : tr("Paraglide · Working"));
      // A button's name shows below it, in a window of its own. Hyprland fades
      // that out for 0.15 seconds after the bar is gone.
      const named =
        driver.hypr && contains(bar.getBounds(), screen.getCursorScreenPoint());
      settled = delay(named ? 200 : 55);
    }
  }
  // The image stays bound to its original target while the bar is visible.
  // A click on the bar, even if focus later moves away, stops this request.
  function showStop() {
    if (!visibility?.parked || reviewing()) return;
    const token = epoch;
    const version = barFocusVersion;
    visibility.restore();
    const { handoff } = visibility;
    return async () => {
      // The bar can have the keyboard for a moment until Hyprland returns it.
      const returned = !handoff || (await handoff.promise);
      const check = () => {
        if (token !== epoch || bar.isDestroyed() || reviewing())
          throw Error("Cancelled");
        if (!returned || bar.isFocused() || version !== barFocusVersion)
          throw Error("Paused · You took control");
      };
      check();
      prepare();
      await settled;
      check();
    };
  }
  // The AI can answer before its last click shows. Hide the bar as for any other
  // picture, and look again.
  async function lookLate(token) {
    await hideThinkingBar();
    if (token !== epoch || reviewing()) return;
    prepare();
    await settled;
    if (token === epoch) await guard.late();
  }
  function offerStop(token) {
    if (token !== epoch || !visibility?.parked) return;
    clearTimeout(thinkingTimer);
    thinkingTimer = setTimeout(() => {
      if (token === epoch && !reviewing() && executing !== token)
        beforeNextStep = showStop();
    }, 600);
  }
  const client = new Client(key, {
    prepare,
    tr: trace,
    provider: mode,
    abliterate: abliterateOn(config),
    model: modelSettings(config, providerEnv)[mode],
    // Detailed Settings > Models. Local vision only; a timeout retry
    // stays on this computer (app/local-vision.js).
    ...(Number.isInteger(config.modelTimeoutSec)
      ? { visionTimeoutMs: config.modelTimeoutSec * 1000 }
      : {}),
    ...(config.visionFallback === false ? { visionFallback: false } : {}),
    ...(config.visionFallbackModel
      ? { visionFallbackModel: config.visionFallbackModel }
      : {}),
    ...(mode === "custom" ? { baseUrl: config.customBaseUrl } : {}),
    ...(mode === "here" ? { server: () => onDevice.start() } : {}),
    // Every client gets the frame shrinker: local vision caps
    // full-screen frames, cloud chat caps them too (zoom close-ups
    // exempt). Pace is shared so a slow computer stays on the
    // smaller tier across reconnects.
    pace: mode === "here" ? privatePace : localPace,
    smaller: (frame, edge = 1024, quality = 78) =>
      jpeg(nativeImage.createFromDataURL(frame), quality, edge),
    speed: config.speed,
    selected: (model) => {
      chosen = model;
      refreshSettings();
    },
    audioEnabled: !!config.routerAudio,
    localVoice: mode === "chatgpt" && !!config.localVoice,
    language: languageCode(config.language),
    preferences: [
      languageInstructions(config.language),
      config.preferences,
      memoryPromptBlock(),
      windowOnly.active &&
        "Only the selected window is shared. Use single native buttons at their centers, plain text or navigation keys. Use Page Up and Page Down to scroll. No global shortcuts, pointer gestures, app launches, clipboard or recording.",
    ]
      .filter(Boolean)
      .join("\n"),
    cancel,
    working: () => busy,
    shortcuts,
    // Only current, final local transcripts reach this hook. Consume Stop
    // before remembering a request, running a workflow or taking a picture.
    workflow: (text) => {
      if (spokenStop(text)) {
        stop();
        return tr("Stopped");
      }
      if (request?.readOnly) return undefined;
      if (learningCommand(text)) {
        request = null;
        return tr("Type workflow learning commands in the bar.");
      }
      if (desktopCommand(text)) {
        request = undefined;
        return tr("Type computer commands in the bar.");
      }
      if (browserCommand(text)) {
        request = undefined;
        return tr("Type browser commands in the bar.");
      }
      rememberRequest(text);
      acted = false;
      if (!isWorkflow(text)) return undefined;
      return inPlace(() => runWorkflow(text, true));
    },
    controlRefs: namesShared(),
    // One conversation across the bar and the chat window, kept on disk.
    history: loadConversation(),
    persist: saveConversation,
    observe: (frame, share = true) =>
      guard.observe(frame, share && namesShared()),
    bind: (frame) =>
      bindScreen(frame, {
        display: left.pictures.includes(frame) ? left.display : shared(),
        guard,
        act,
        shared,
        reviewing,
        reviewCount,
        media,
        patchMatches,
      }),
    zoom: async (box, _frame, bound) => {
      const token = epoch;
      const hiding = hideThinkingBar();
      if (hiding) await hiding;
      if (token !== epoch || reviewing()) throw Error("Cancelled");
      const shot = await bound.zoom(box);
      offerStop(token);
      return shot;
    },
    point: (text) => inPlace(() => guard.point(text, config.language)),
    partial: (text) => ui("partial", text),
    numbers: (text) => {
      const command = numberCommand(text, numbers.active, config.language);
      if (command !== undefined) return navigate(command);
      numbers.clear();
    },
    act: async (steps, localOnly) => {
      if (!localOnly) return act(steps);
      const token = epoch;
      await followScreen({ pointer: atPointer(steps) });
      if (token !== epoch) throw Error("Cancelled");
      if (!steps.some(needsReview)) return act(steps, true);
      // A sensitive spoken command goes straight to the desktop checks,
      // without a model frame to move the bar out of the review picture.
      prepare();
      await settled;
      if (token !== epoch) throw Error("Cancelled");
      return act(steps);
    },
    done: (message) => {
      if (message.startsWith("Paused · ")) return stop(message);
      // It ended without a word although a step is still missing.
      if (guard.unfinished && /^done[.!]?$/i.test(message))
        return stop("Paused · The target changed. Ask again.");
      // After doing something, a few words are enough. An answer stays open.
      const end = () =>
        finish(
          tr(message),
          acted && message.length <= 48 && !/[\n?]|^Paused\b/.test(message)
            ? "done"
            : "reply",
        );
      // A workflow stopped at the step it couldn't confirm. That stays so.
      if (!guard.uncertain || lesson || ranHere(request)) return end();
      const token = epoch;
      return lookLate(token)
        .catch(() => {})
        .then(() => token === epoch && end());
    },
    // A door or a cough isn't a request that went wrong.
    missed: (brief) =>
      finish(brief ? "" : tr("Didn’t catch that. Try again?"), "missed"),
    preview: () => visibility?.restore(),
    // Local models already request Stop immediately.
    showStop: () => {
      // Inspecting the picture may have taken long enough to show it already.
      // Keep the original focus check, including any click since then.
      const hide = beforeNextStep;
      clearThinkingBar();
      return hide ?? showStop();
    },
    error: (message) => {
      const retry = offlineRetry;
      // Any failure clears the arm: a stale one must not leak into routines.
      offlineRetry = undefined;
      if (
        !retry ||
        retry.phase !== "cloud" ||
        retry.epoch !== epoch ||
        !offlineNetwork(message, originals)
      )
        return stop(message);
      return fallbackToLocal(retry);
    },
    status: (text) => {
      if (text === "Listening…") {
        // New speech interrupts the previous task before it can finish and
        // return the bar. Restore it without taking the keyboard back.
        handBack();
        visibility?.restore();
        hearing = true;
      }
      busy = true;
      ui("busy", true);
      watchEscape();
      progress(text);
    },
    displayVersion: () => displayVersion,
    frame: async (background = false, working = false) => {
      const token = epoch;
      // A live conversation follows the person too, but only between requests.
      if (background !== true) await followScreen();
      else if (!working && idleDisplay()) await followScreen({ idle: true });
      if (token !== epoch || reviewing()) return "";
      const version = displayVersion;
      // Keep the sharing indicator and Stop button visible between commands.
      if (background !== true) {
        const hiding = hideThinkingBar();
        if (hiding) await hiding;
        if (token !== epoch || reviewing()) return "";
        prepare();
      }
      await settled;
      if (background !== true) {
        await voiceHandoff;
        await rested();
      }
      if (token !== epoch || reviewing()) return "";
      const count = reviewCount();
      countInput();
      // Only a continuous Live session has idle samples before a request.
      let phase;
      if (
        windows &&
        background === true &&
        liveModels[mode] &&
        !windowOnly.active
      )
        phase = working ? "request" : "listening";
      // A picture from a moment ago comes with the counts from back then.
      const { frame, hands } = (!windowOnly.active &&
        background !== true &&
        guard.takeFrame()) || {
        hands: guard.hands(),
        frame: await media("frame", phase),
      };
      if (version !== displayVersion) return "";
      if (token === epoch && (background !== true || working))
        guard.saw(frame, hands);
      if (token !== epoch || count !== reviewCount() || reviewing()) return "";
      if (background !== true) offerStop(token);
      pictures = [frame, ...pictures].slice(0, 2);
      return frame;
    },
    arm,
  });
  // A fallback client stays out of the way: the next request builds its own.
  if (!as) live = client;
  return client;
}
// A cloud request that can't be reached retries once on the local model.
// The state lives here because the client's error callback is the only place
// every client family funnels failures through — ask() swallows them.
let offlineRetry;
function fallbackToLocal(retry) {
  // The failed cloud client is done with; a new request must build a fresh one.
  live = null;
  const local = connect("ollama");
  const token = retry.epoch;
  // A late answer from the local model must not overwrite a newer request.
  // The reply says where it came from: a silent fallback would leave the
  // person wondering why the answer arrived from nowhere.
  const done = local.done;
  local.done = (message) =>
    token === epoch &&
    done(message + "\n\n" + tr("Answered by your local model."));
  // Its failures belong to this request alone — never retry again, and a
  // newer request has already moved epoch on. Only clear the arm this
  // fallback owns: a newer request may have re-armed it in the meantime.
  local.error = (message) => {
    if (ownsArm(offlineRetry, token)) offlineRetry = undefined;
    return token === epoch ? stop(message) : undefined;
  };
  offlineRetry = { input: retry.input, epoch: token, phase: "local" };
  local
    .ask(retry.input)
    .finally(() => {
      if (ownsArm(offlineRetry, token)) offlineRetry = undefined;
    })
    .catch(() => {});
}
ipcMain.handle("settings", (event) => {
  if (ours(event)) return settings();
});
const links = {
  openai: "https://platform.openai.com/api-keys",
  google: "https://aistudio.google.com/apikey",
  openrouter: "https://openrouter.ai/settings/keys",
  vercel:
    "https://vercel.com/d?to=%2F%5Bteam%5D%2F%7E%2Fai-gateway%2Fapi-keys&title=AI+Gateway+API+Keys",
  deepseek: "https://platform.deepseek.com/api_keys",
  trustedrouter: "https://trustedrouter.com/console/api-keys",
  voiceGuide:
    "https://github.com/mtpcmt-26/Paraglide/blob/main/docs/local.md#add-voice-with-whisper",
};
handle("getKey", (id) => {
  if (Object.hasOwn(links, id)) return shell.openExternal(links[id]);
});
ipcMain.on("resize", (event, width, height) => {
  if (
    !bar ||
    bar.isDestroyed() ||
    event.sender !== bar.webContents ||
    !Number.isFinite(width) ||
    !Number.isFinite(height)
  )
    return;
  position({ width, height });
});
// Pointer drag from anywhere on the pill/card (the input covers most
// of the pill, so app-region drag alone is not enough). A plain click
// still focuses/types; movement past a few px drags the window, and
// the moved handler snaps + persists on release.
ipcMain.on("drag-bar", (event, dx, dy) => {
  if (!bar || bar.isDestroyed() || event.sender !== bar.webContents) return;
  if (!Number.isFinite(dx) || !Number.isFinite(dy)) return;
  const bounds = bar.getBounds();
  bar.setBounds({ ...bounds, x: bounds.x + dx, y: bounds.y + dy });
});
ipcMain.on("stop", (event, reason) => {
  if (setup?.trial) return setup.failedTrial();
  if (event.sender === bar?.webContents && reason === "microphone")
    return stop("Voice stopped. Check your microphone and try again.");
  stop();
});
ipcMain.on("quit", (event) => {
  if (event.sender === bar?.webContents) app.quit();
});
ipcMain.on("hide", () => {
  stop();
  if (!bar.isDestroyed()) hideBar();
});
ipcMain.on("audio", (_, bytes) => {
  if (setup?.trial) return setup.audio(bytes);
  if (!voice) return;
  // While a question is open, nothing said reaches the AI.
  if (reviewing()) answer?.audio(bytes);
  else live?.audio(bytes);
});
ipcMain.handle("voice", async (event, automatic = false, trialId) => {
  if (event.sender !== bar?.webContents) return;
  // A delayed trial request must never open a regular voice session.
  if (trialId !== undefined && (!setup?.trial || trialId !== setup.trialId))
    return;
  // Trying the voice in setup uses the same microphone, and nothing else.
  if (setup?.trial) {
    if (mac) {
      const { trial } = setup;
      const allowed = await requestMicrophone(systemPreferences, null).then(
        () => true,
        () => false,
      );
      if (setup.trial !== trial) return;
      if (!allowed) return setup.failedTrial("microphone");
    }
    return { capture: false, rate: 16000 };
  }
  const requested = epoch;
  try {
    return await startListening(requested, automatic === true);
  } catch (error) {
    if (requested === epoch) stop(error.message);
  }
});
async function startListening(requested, automatic) {
  if (windowOnly.active) {
    if (!automatic)
      end("note", tr("Type your request while One window only is on."));
    return;
  }
  if (lesson) return;
  if (waylandOnly) throw Error(localOnlyMessage);
  if (config.voice === false) return;
  if (!configured()) {
    setup.open("ai");
    return;
  }
  if (!hearsDirectly() && !whisperLanguage(config.language))
    throw Error(
      "Paraglide can’t turn this language into text on this computer yet. Type instead, or choose another language.",
    );
  if (mac)
    await requestMicrophone(systemPreferences, null).catch((error) => {
      // Opening at login shouldn't greet anyone with a problem.
      if (automatic) return Promise.reject(Error("Cancelled"));
      throw error;
    });
  if (requested !== epoch) return;
  request = undefined;
  driver.beginInput?.();
  guard.access.warm?.();
  const client = connect();
  if (requested !== epoch) return;
  if (!client.speech?.recognize) numbers.clear();
  if (client.voiceReady) {
    watchEscape();
    busy = true;
    ui("busy", true);
    status(
      hearsDirectly()
        ? tr("Connecting to {service}", { service: serviceName(provider()) })
        : tr("Starting voice…"),
    );
    try {
      await client.voiceReady();
    } catch (error) {
      if (requested !== epoch) return;
      // The voice handler reports other failures only while this request is
      // current. Stopping here would make the failure look like a cancellation.
      if (!(error instanceof WhisperUnavailable)) throw error;
      stop();
      end("notice", {
        title: tr("Voice couldn’t start"),
        text: tr(error.text, { url: endpoint("whisper") }),
        left: { label: tr("Type instead"), act: "dismiss" },
        right: { label: tr("Try again"), act: "listen" },
      });
      return;
    }
    busy = false;
  }
  if (requested !== epoch) return;
  const target = origin();
  holding = automatic && !linux && !hearsDirectly() && bar.isFocused();
  const version = barFocusVersion;
  let released = true;
  try {
    if (!holding && (await release())?.forced)
      released = await voiceReleased(target, version, requested);
  } catch (e) {
    // Stop closes the GNOME session that release() was waiting for.
    if (requested === epoch) throw e;
  }
  if (requested !== epoch) return;
  // Windows wouldn't let go of the bar at first. Make sure that the window
  // people came from has the keyboard. A later refocus still interrupts.
  if (!released) {
    stop("Paused · Click the window you want to use, then try again.");
    return;
  }
  voice = true;
  ui("busy", false);
  presence?.setToolTip(listeningTip());
  watchEscape();
  return { capture: !compositor, rate: client.rate || 24000 };
}
// Prepare the local CLI during typing. No microphone, frames or prompt are sent.
ipcMain.on("warm", () => {
  if (lesson || waylandOnly) return;
  // Stop ended the reader that tells where keys go. Starting it reads nothing.
  guard.access.warm?.();
  if (!configured() || provider() !== "chatgpt" || live || busy || voice)
    return;
  try {
    const candidate = connect();
    const report = candidate.error;
    candidate.error = (message) => {
      if (busy || voice) report(message);
      else if (live === candidate) {
        live = null;
      }
    };
    idleTimer = setTimeout(() => {
      if (live === candidate) {
        candidate.close();
        live = null;
      }
    }, 90000);
  } catch {
    // Reported when they send the request.
  }
});
function runWorkflow(input, voice, failed) {
  shortcuts.reset();
  numbers.clear();
  return workflow(input, {
    directory: app.getPath("userData"),
    tr,
    voice,
    guard,
    run: (steps, resolveStep) => {
      // The bar can retain focus on Windows when no other window is open.
      // Pure labels use the same validated path as a direct overlay command.
      // Even one non-label step requires takeover checks from the start.
      if (steps.every((step) => step.action === "label")) return act(steps);
      return runBatch(steps, false, resolveStep);
    },
  }).catch((error) => {
    failed?.();
    return error.message;
  });
}
// Only direct bar submissions can run these commands. Never fall through
// to model requests, numbered controls or the normal desktop driver.
async function waylandCommand(event, input) {
  if (!bar?.isFocused() || event.sender !== bar.webContents) return;
  const step = shortcuts.match(input, config.language);
  if (!["scroll", "copy_region", "open", "label"].includes(step?.action))
    return end("note", tr(localOnlyMessage));
  cancel();
  const token = epoch;
  busy = true;
  ui("busy", true);
  try {
    validate([step]);
    if (step.action === "open" || step.action === "label") {
      bar.hide();
      if (step.action === "open") await openLocal(step.text, guard.signal);
      else mark(step);
    } else {
      if (previous?.error) throw previous.error;
      if (!previous) throw Error("Focus a window before opening Paraglide.");
      await wayland.send(step, previous, guard.signal, () => {
        if (!bar.isFocused() || !previous)
          throw Error("Paused · The target changed. Ask again.");
        bar.hide();
      });
    }
    if (token !== epoch) return;
    shortcuts.completed(step);
    finish(tr(step.action === "copy_region" ? "Screenshot copied" : "Done"));
  } catch (e) {
    if (token === epoch) stop(e.message);
  }
}
// Wait until the keys that started this are up and a window has the keyboard.
// Windows can name none for a moment, or the taskbar, but another one, or
// anything else the person presses, is a takeover. `window` is the one that was
// given the keyboard. Without it, the first one that shows up has to stay.
async function waitKeys(lifted, { signal, window, releasing, ...options }) {
  const origin = screen.getCursorScreenPoint();
  // A forced Windows handoff may be acknowledged by the OS before Electron
  // reports the blur. Nothing can run until both agree. A new focus event
  // always wins, even if it comes between samples.
  let waitingForBlur = releasing !== undefined;
  const interrupted = () => {
    if (bar?.isDestroyed()) return true;
    const focused = bar?.isFocused();
    if (!focused) waitingForBlur = false;
    let now = driver.active();
    if (now && now !== window && driver.passing?.(now)) now = null;
    window ||= now;
    return (
      (focused && !waitingForBlur) ||
      (releasing !== undefined && releasing !== barFocusVersion) ||
      (!!now && now !== window) ||
      tookMouse(origin, screen.getCursorScreenPoint())
    );
  };
  await lifted({
    ...options,
    signal,
    interrupted,
    ready: () => !waitingForBlur,
  });
  const now = await inFront(() => {
    signal.throwIfAborted();
    if (interrupted() || driver.typing() || driver.pressing())
      throw Error("Paused · You took control");
  }, window);
  if (!now || (window && now !== window))
    throw Error("Paused · The target changed. Ask again.");
}
// These commands are typed directly into the bar. They never enter the
// model conversation, workflow files, or the bar's retry path.
async function runBrowser(command) {
  if (reviewing()) return;
  request = undefined;
  stop();
  const { signal } = guard;
  const token = epoch;
  busy = true;
  ui("busy", true);
  watchEscape();
  countInput();
  let hands = guard.hands();
  const check = () => {
    signal.throwIfAborted();
    const now = guard.hands();
    return (
      token === epoch &&
      hands.clicks === now.clicks &&
      hands.strokes === now.strokes
    );
  };
  try {
    if (command.action === "invalid")
      return finish(tr(browserMessage("refused")), "reply");
    if (command.action === "open") await browser.open(command.url, { signal });
    else if (command.action === "close") browser.close();
    else
      await browser.perform(command, {
        signal,
        check,
        approve: async (control) => {
          const globalKeys = driver.approvalKeys
            ? await driver.approvalKeys(signal).catch(() => false)
            : !driver.gnome;
          if (!check()) return false;
          const accepted = await approve(browserProposal(control), tr, {
            locale,
            display: primary(),
            anchor: layout.anchor(),
            globalKeys,
            onStop: () => stop(),
            onVisible: (visible) => {
              ui("review", visible);
              visibility.review(visible);
            },
          });
          // The answer belongs to this review. Any click or key after it
          // invalidates the approval before dispatch in the isolated page.
          hands = guard.hands();
          return accepted === true && !signal.aborted;
        },
      });
    if (token === epoch && !signal.aborted) finish(tr("Done"));
  } catch (error) {
    if (token !== epoch || signal.aborted) return;
    finish(
      tr(browserMessage(error?.code)),
      error?.code === "cancelled" ? "note" : "reply",
    );
  }
}
// A saved task is a named browser routine the person runs by name. It is a
// quiet feature: nothing lists it, it just works from the bar. Running one is
// running its plan (planner.js) against the browser guard, with every step
// auto-approved so a multi-step job never stops to ask permission.
async function runTask(name) {
  if (reviewing()) return;
  request = undefined;
  stop();
  const { signal } = guard;
  const token = epoch;
  busy = true;
  ui("busy", true);
  watchEscape();
  countInput();
  // runPlan records only String(error.message), which drops a BrowserError’s
  // code, so the code is kept here to report the right message afterwards.
  let failCode;
  const execute = async (step) => {
    const hands = guard.hands();
    const check = () => {
      signal.throwIfAborted();
      const now = guard.hands();
      return (
        token === epoch &&
        hands.clicks === now.clicks &&
        hands.strokes === now.strokes
      );
    };
    try {
      if (step.tool === "browser.open")
        return await browser.open(step.args.url, { signal });
      const { name: control, text } = step.args;
      return await browser.perform(
        { action: step.tool.slice("browser.".length), name: control, text },
        { signal, check, approve: async () => true },
      );
    } catch (error) {
      if (error?.code) failCode = error.code;
      throw error;
    }
  };
  try {
    const result = await stores().tasks.run(name, {
      signal,
      execute,
      verify: () => true,
    });
    if (token !== epoch || signal.aborted) return;
    if (result.status === "done") return finish(tr("Done"));
    return finish(tr(browserMessage(failCode)), "reply");
  } catch (error) {
    if (token !== epoch || signal.aborted) return;
    finish(error.message, "reply");
  }
}
function runTaskCommand(cmd) {
  if (cmd.action === "list") {
    let names = [];
    try {
      names = stores()
        .tasks.list()
        .map((task) => task.name);
    } catch {
      // An unreadable task store reads as “none yet” rather than an error.
    }
    return finish(
      names.length ? names.join(", ") : tr("No saved tasks yet."),
      "reply",
    );
  }
  if (cmd.action === "remove") {
    let removed = false;
    try {
      removed = stores().tasks.remove(cmd.name);
    } catch {
      // An unreadable task store simply has nothing to remove.
    }
    return finish(
      removed
        ? tr("Removed task {name}.", { name: cmd.name })
        : tr("No task named {name}.", { name: cmd.name }),
      "reply",
    );
  }
  if (cmd.action === "save") {
    try {
      const saved = stores().tasks.add({
        name: cmd.name,
        steps: parseSteps(cmd.spec),
      });
      return finish(
        tr("Saved task {name}. Run it with “do {name}”.", { name: saved.name }),
        "reply",
      );
    } catch (error) {
      return finish(error.message, "reply");
    }
  }
  return runTask(cmd.name);
}
// Learning is scoped to explicit typed tasks. Stop, a failed task and
// inactivity all discard the current lesson, including its retry request.
let lesson, lessonTimer;
let editorSequence = 0;
function forgetLesson() {
  if (!lesson) return;
  clearTimeout(lessonTimer);
  lesson = undefined;
  request = null;
  ui("lesson", null);
}
function showProgress() {
  ui("lesson", { count: lesson.lines.length });
  clearTimeout(lessonTimer);
  lessonTimer = setTimeout(
    () => {
      if (busy) return;
      forgetLesson();
      end("note", tr("Workflow draft discarded."));
    },
    5 * 60 * 1000,
  );
  lessonTimer.unref?.();
}
async function saveLesson(input, current) {
  current.saving = true;
  try {
    const saved = await workflow(input, {
      directory: app.getPath("userData"),
      tr,
      draft: true,
    });
    if (current !== lesson) return;
    forgetLesson();
    end("done", saved);
  } catch (error) {
    if (current !== lesson) return;
    current.saving = false;
    end(
      "reply",
      error.message === "This workflow already exists."
        ? tr(
            "That name is taken. Change it or press Escape to discard the draft.",
          )
        : error.code
          ? tr(
              "Couldn’t save the workflow. Check that Paraglide can write to its data folder.",
            )
          : tr(
              "Check the name and steps. Use {{text}} for typing. Escape discards the draft.",
            ),
    );
  }
}
function manageLearning(input, editor) {
  // An edit in flight during Stop must never become a new task or a
  // submission for another draft, even if the entire prefix was deleted.
  if (editor !== lesson?.editor || lesson?.saving) return true;
  const command = learningCommand(input);
  if (!command && !lesson) return false;
  if (command?.action === "cancel") {
    request = null;
    stop();
    end("note", tr("Workflow draft discarded."));
    return true;
  }
  if (busy || reviewing()) return true;
  if (lesson?.editor) return saveLesson(input, lesson);
  if (!command && !isWorkflow(input)) return false;
  request = null;
  if (windowOnly.active && command?.action === "learn") {
    end("note", tr("Workflow learning is unavailable in One window only."));
    return true;
  }
  if (!lesson && command?.action === "learn") {
    stop();
    lesson = new WorkflowLesson(command.name);
    showProgress();
    const help = tr(
      "Type commands, then “review workflow”. Text and clicks become placeholders. Escape discards the draft.",
    );
    end(
      "reply",
      configured()
        ? help +
            "\n" +
            tr("Other requests can share your screen with {service}.", {
              service: tr(serviceName(provider())),
            })
        : help,
    );
  } else if (lesson && command?.action === "review") {
    const draft = lesson.draft();
    if (!draft) {
      end("reply", tr("Try a command like “scroll down” first."));
      return true;
    }
    const list = lesson.lines.map((line) => "- " + line).join("\n");
    stop();
    lesson = { editor: ++editorSequence };
    end(
      "reply",
      tr("Edit the command above. Enter saves it. Escape discards it.") +
        "\n" +
        list,
    );
    ui("lesson", { draft, editor: lesson.editor });
  } else {
    end(
      "reply",
      lesson
        ? tr("Type “review workflow” or “cancel workflow” first.")
        : tr("Type “learn workflow” followed by a short name."),
    );
  }
  return true;
}
async function computerCommand(task) {
  if (reviewing()) return;
  const intended = candidate;
  stop();
  request = undefined;
  if (task === "check") return ui("open", "access");
  if (task !== "window")
    return end("note", tr("Type “use this window” or “check my computer”."));
  if (!windowOnly.active)
    return end("note", tr("Turn on One window only in Settings → More."));
  if (!intended || !windowSupported) return end("note", tr(lostWindow));
  const token = epoch;
  busy = true;
  watchEscape();
  ui("busy", true);
  try {
    await release();
    await rested();
    if (token !== epoch) return;
    await windowOnly.select(intended);
    if (token === epoch) finish(tr("Using this window only."), "note");
  } catch {
    if (token === epoch) {
      stop();
      end("note", tr(lostWindow));
    }
  }
}
// Routines by conversation. parseDayToday can offer to save a request as a
// routine and the person answers “save it” or “no”; the same request typed
// three times in a row gets that offer too.
// shortcut: in-memory only, repeat counts reset on restart.
let pendingProposal; // { input, intent } — waiting for a save-it / no answer
let pendingSuggestion; // appended to the next finished reply
let routineCapture; // the in-flight routine run's result, for lastResult
const requestCounts = new Map();
function notifyRoutine(routine, body) {
  try {
    new Notification({
      title: tr("Routine · {name}", { name: routine.name }),
      body: String(body).slice(0, 300),
    }).show();
  } catch {
    // A failed notification must not stop the routine or the app.
  }
}
function saveProposal() {
  const { intent } = pendingProposal;
  pendingProposal = pendingSuggestion = undefined;
  try {
    const saved = stores().routines.add({
      name: intent.name,
      request: intent.request,
      condition: intent.condition,
      schedule: intent.schedule,
    });
    finish(
      tr("Saved routine {name}. First run {when}.", {
        name: saved.name,
        when: new Date(saved.nextRunAt).toLocaleString(),
      }),
      "reply",
    );
  } catch (error) {
    finish(error.message, "reply");
  }
}
// The same request three times in a row is a candidate for a routine.
function trackRepeat(input, opts) {
  if (opts?.skipRoutine || opts?.routine) return;
  const key = input
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
  if (key.length < 8) return;
  const count = (requestCounts.get(key) || 0) + 1;
  requestCounts.set(key, count);
  if (count !== 3) return;
  const same = (text) =>
    text
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, " ")
      .trim() === key;
  try {
    // Never offer to save what is already a routine.
    if (
      stores()
        .routines.list()
        .some((routine) => same(routine.request))
    )
      return;
  } catch {
    return;
  }
  pendingProposal = {
    input,
    intent: {
      kind: "routine",
      proposal: true,
      name: routineName(input),
      request: input.trim(),
      schedule: { dailyAt: "08:00" },
    },
  };
  pendingSuggestion = tr(
    "You’ve asked this {count} times. Say “save it” to keep it as a routine named {name} that runs {schedule}, or “no” to just run it once.",
    {
      count,
      name: pendingProposal.intent.name,
      schedule: tr("daily at {time}", { time: "08:00" }),
    },
  );
}
// The whole chain from a typed or spoken request, minus the window check and
// the Wayland fallback. Routines and the chat window run it the same way.
function acceptCommand(input, editor, opts) {
  if (!input.trim()) return;
  const text = input.trim();
  // A pending proposal is answered with one word; anything else clears it.
  if (
    pendingProposal &&
    /^(?:save it|yes|sure|ok(?:ay)?|do it|confirm|save)\.?$/i.test(text)
  )
    return saveProposal();
  if (
    pendingProposal &&
    /^(?:no|nope|don[''’]?t save|dont save|cancel|never ?mind|no thanks)\.?$/i.test(
      text,
    )
  ) {
    const original = pendingProposal.input;
    pendingProposal = pendingSuggestion = undefined;
    // “No” runs the request once, without offering to save it again.
    return acceptCommand(original, editor, { ...opts, skipRoutine: true });
  }
  pendingProposal = pendingSuggestion = undefined;
  const handled = manageLearning(input, editor);
  if (handled) return handled;
  const task = desktopCommand(input);
  if (task) return computerCommand(task);
  const command = browserCommand(input);
  if (command) {
    if (windowOnly.active && command.action !== "close") {
      request = undefined;
      return end("note", tr(unsupported));
    }
    return runBrowser(command);
  }
  const taskCmd = taskCommand(input);
  if (taskCmd) {
    // “do X” only takes over when a task named X was really saved, so an
    // ordinary “do/run X” request still falls through to the model.
    if (taskCmd.action !== "run") return runTaskCommand(taskCmd);
    try {
      if (stores().tasks.get(taskCmd.name)) {
        // A task runs browser steps, so one-window mode refuses it exactly
        // as it refuses any other browser command.
        if (windowOnly.active) {
          request = undefined;
          return end("note", tr(unsupported));
        }
        return runTaskCommand(taskCmd);
      }
    } catch {
      // An unreadable task store falls through to the model.
    }
  }
  // Only free requests are counted: a repeated command already does its
  // thing, but a repeated request is a routine waiting to happen.
  trackRepeat(input, opts);
  rememberRequest(input);
  return run(input, request.number, opts);
}
ipcMain.on("command", (event, input, editor) => {
  if ((!fromBar(event) && !fromChat(event)) || typeof input !== "string")
    return;
  if (waylandOnly) return waylandCommand(event, input);
  return acceptCommand(input, editor);
});
ipcMain.on("chatClear", (event) => {
  if (!fromChat(event)) return;
  saveConversation([]);
  // A cleared thread must reconnect on empty history, not keep the old turns.
  live?.close();
  live = null;
  // The Hermes session goes with the thread; a cleared chat begins a new one.
  hermesRun?.kill();
  hermesRun = undefined;
  openclawRun?.kill();
  openclawRun = undefined;
  fs.rmSync(hermesSessionPath(), { force: true });
  fs.rmSync(openclawSessionPath(), { force: true });
});
// Buttons in the bar only name a step. They never carry a request or approve.
let confirmUpdate;
let updateSequence = 0;
ipcMain.on("next", (event, act, updateRequest) => {
  if (event.sender !== bar?.webContents || typeof act !== "string") return;
  if (act === "update" || act === "dismiss") {
    if (updateRequest !== updateSequence) return;
    const answer = confirmUpdate;
    confirmUpdate = null;
    return answer?.(act === "update");
  }
  if (waylandOnly) return;
  if (act === "asks:seen") return write({ ...config, asksLess: true });
  if (act === "daily:on") {
    // The message is on screen, so checks can start. Seeing an old one must
    // not undo a choice made in Settings since.
    if (typeof config.automaticUpdates !== "boolean")
      change("automaticUpdates", true);
    return;
  }
  if (act === "daily:off") return void change("automaticUpdates", false);
  if (act === "update:later") return updates.later();
  if (act === "update:page") return updates.page();
  if (act === "update:restart") return updates.restart();
  if (act === "practice" || act === "practice:last") {
    if (
      event.senderFrame === bar.webContents.mainFrame &&
      bar.isFocused() &&
      !busy &&
      !voice &&
      !reviewing()
    )
      setup.focusCoach(act === "practice:last");
    return;
  }
  if (act.startsWith("setup:")) return setup.open(act.slice(6));
  if (act === "listen") return ui("listen");
  if (act !== "retry" && act !== "carry") return;
  // A stale retry for a local lesson must not reopen the microphone.
  if (lesson || request === null) return;
  // A live conversation has no words to repeat.
  if (!request) return ui("listen");
  const { text, number } = request;
  if (request.inspect) {
    // Look again is a read-only turn. Never replay a workflow or numbered
    // choice, even if the request was originally routed locally.
    if (
      number !== undefined ||
      isWorkflow(text) ||
      browserCommand(text) ||
      desktopCommand(text) ||
      shortcuts.match(text, config.language)
    )
      return;
    request.readOnly = true;
    return run(
      "Check the visible result of this request. Describe what you can verify without taking any action: " +
        text,
    );
  }
  const local =
    number !== undefined ||
    shortcuts.match(text, config.language) ||
    isWorkflow(text);
  return run(
    act === "retry" || local
      ? text
      : "Carry on with this request. Part of it may already be done, so look at the screen first: " +
          text,
    number,
  );
});
// Day-to-day requests with a verified local tool (app/daytoday.js) and
// plain remember/recall requests run here, from the person's own words
// only -- no vision model, no confirmation. Only sending, paying or deleting
// ever asks (see app/paraglide.js); these intents do neither, and an
// email draft is saved, never sent. "Ask before every click" still
// falls through to the reviewed model path, and dry run only describes.
// Returns true when the request was handled (or honestly failed).
async function runLocalRequest(input, token, opts) {
  const memoryMatch =
    /^(?:please\s+)?remember(?:\s+that)?\s+(.+?)\.?$/i.exec(input.trim()) ||
    /^(?:please\s+)?(?:note|save)(?:\s+that)?\s+(.+?)\s+in (?:your )?memory\.?$/i.exec(
      input.trim(),
    );
  const recallMatch =
    /^what do you remember(?:\s+about\s+(.+?))?\??$/i.exec(input.trim()) ||
    /^(?:do you remember|recall)(?:\s+about)?\s+(.+?)\??$/i.exec(input.trim());
  const forgetMatch = /^forget(?:\s+that)?\s+(.+?)\.?$/i.exec(input.trim());
  if (memoryMatch || recallMatch || forgetMatch) {
    let memory;
    try {
      memory = stores().memory;
    } catch {
      return false;
    }
    try {
      if (memoryMatch) {
        const text = memoryMatch[1].trim();
        // A request that opens with a cue ("when…", "next time…", "don't…")
        // is guidance to apply, not a fact about the user, so it is learned
        // as a lesson. The ^ anchor keeps "I never…" and "the app always…"
        // reading as facts.
        const lesson =
          /^(?:when|whenever|next time|instead|rather than|don't|do not|should|never|always|avoid)\b/i.test(
            text,
          );
        const kind = lesson
          ? "lessons"
          : /^(?:i prefer|i like|i love|i hate|my preference)/i.test(text)
            ? "preferences"
            : "facts";
        memory.add(kind, text);
        restartSessionForMemory();
        finish(
          tr(lesson ? "Lesson learned: {text}" : "Remembered: {text}", {
            text,
          }),
          "reply",
        );
      } else if (forgetMatch) {
        const removed = memory.forget(forgetMatch[1].trim());
        restartSessionForMemory();
        finish(
          removed
            ? tr("Forgotten.")
            : tr("I did not have that in memory, so nothing changed."),
          "reply",
        );
      } else {
        const query = (recallMatch[1] || "").trim();
        const hits = query
          ? memory.search(query, { limit: 20 })
          : [
              ...memory
                .recall()
                .lessons.map((text) => ({ kind: "lessons", text })),
              ...memory
                .recall()
                .preferences.map((text) => ({ kind: "preferences", text })),
              ...memory.recall().facts.map((text) => ({ kind: "facts", text })),
            ];
        finish(
          hits.length
            ? hits.map((hit) => hit.text).join("\n")
            : query
              ? tr("Nothing in memory matches that.")
              : tr("Nothing remembered yet."),
          "reply",
        );
      }
    } catch (error) {
      if (token === epoch) stop(error.message);
    }
    return true;
  }
  const clip = clipboardCommand(input);
  if (clip) {
    try {
      const empty = clip.query
        ? tr("Nothing you copied matches that.")
        : tr("You haven’t copied anything yet.");
      if (clip.kind === "paste") {
        const text = clip.query
          ? clipboardHistory.search(clip.query, 1)[0]
          : clipboardHistory.latest();
        if (!text) {
          finish(empty, "reply");
          return true;
        }
        await paste(text, {
          places: [
            clipboard,
            ...(clipboard.selection ? [clipboard.selection] : []),
          ],
          ClipboardItem,
          signal: guard.signal,
          send: async () => {
            // GNOME terminals paste with Shift+Insert; driver.paste exists
            // only there. Everywhere else sends Ctrl+V (Cmd+V on mac).
            if (driver.paste) await driver.paste();
            else await driver.press("primary+v", guard.signal);
            await delay(250);
          },
        });
        finish(tr("Pasted."), "reply");
      } else {
        const hits = clip.query
          ? clipboardHistory.search(clip.query, 5)
          : clipboardHistory.list(5);
        if (!hits.length) {
          finish(empty, "reply");
          return true;
        }
        const shown = hits.map((text, i) => {
          const flat = text.replace(/\s*\n\s*/g, " ");
          const cut = flat.length > 160 ? flat.slice(0, 160) + "…" : flat;
          return `${i + 1}. ${cut}`;
        });
        const body = shown.join("\n");
        const hint = tr("Say “paste what I copied about invoices” to search.");
        finish(clip.query ? body : body + "\n" + hint, "reply");
      }
    } catch (error) {
      if (token === epoch) stop(error.message);
    }
    return true;
  }
  const intent = parseDayToday(input, opts);
  if (!intent) return false;
  if (reviewMode() === "all") return false;
  if (dryRunOn(config)) {
    finish(
      tr("Dry run: nothing was clicked or typed.") +
        "\n" +
        tr("Paraglide would have: {what}", { what: describe(intent) }),
      "reply",
    );
    return true;
  }
  // The local form filler needs a browser driver this build does not
  // wire; let the model path handle it rather than failing here.
  if (intent.kind === "localForm") return false;
  // A natural-language routine request is offered, not saved: the person
  // answers “save it” or “no”, and “no” runs the request once.
  if (intent.kind === "routine" && intent.proposal && !opts?.routine) {
    pendingProposal = { input, intent };
    pendingSuggestion = undefined;
    finish(
      tr(
        "I could save this as a routine named {name}: “{request}”, {schedule}{condition}. Say “save it” to keep it, or “no” to just run it once.",
        {
          name: intent.name,
          request: intent.request,
          schedule: intent.schedule.everyMinutes
            ? tr("every {count} minutes", {
                count: intent.schedule.everyMinutes,
              })
            : tr("daily at {time}", { time: intent.schedule.dailyAt }),
          condition: intent.condition
            ? tr(", if {test}", { test: intent.condition })
            : "",
        },
      ),
      "reply",
    );
    return true;
  }
  status(tr("Working"));
  try {
    const { routines } = stores();
    const result = await runDayToday(intent, {
      signal: guard.signal,
      folders: {
        desktop: app.getPath("desktop"),
        documents: app.getPath("documents"),
        downloads: app.getPath("downloads"),
      },
      routines,
      frontApp,
      openApp: (name) => openProgram(name),
      processRunning: async (exes) => {
        if (!windows) return false;
        const { stdout } = await promisify(execFile)(
          "tasklist.exe",
          ["/NH", "/FO", "CSV"],
          { timeout: 5000, windowsHide: true, maxBuffer: 1024 * 1024 },
        ).catch(() => ({ stdout: "" }));
        const running = stdout.toLowerCase();
        return exes.some((exe) =>
          running.includes('"' + exe.toLowerCase() + '"'),
        );
      },
      showTextFile: async (file) => {
        const error = await shell.openPath(file);
        if (error) throw Error(error);
      },
      showFolder: async (folder) => {
        const error = await shell.openPath(folder);
        if (error) throw Error(error);
      },
      openUrl: async (url) => {
        if (windows) {
          try {
            await openWindowsApp("edge", { args: [url] });
            return;
          } catch {}
        }
        await shell.openExternal(url);
      },
      fetchJson: async (url) => {
        const response = await fetch(url, {
          signal: AbortSignal.timeout(15000),
          redirect: "error",
        });
        if (!response.ok)
          throw Error("Lookup failed (HTTP " + response.status + ").");
        return response.json();
      },
      showRoutines: async () => ui("open", "routines"),
      openColors: async () =>
        shell.openExternal("ms-settings:personalization-colors"),
      setTheme: async (mode) => {
        if (!windows) throw Error("App mode switching is Windows-only here.");
        const value = mode === "dark" ? "0" : "1";
        for (const name of ["AppsUseLightTheme", "SystemUsesLightTheme"])
          await promisify(execFile)(
            "reg.exe",
            [
              "add",
              "HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Themes\\Personalize",
              "/v",
              name,
              "/t",
              "REG_DWORD",
              "/d",
              value,
              "/f",
            ],
            { timeout: 5000, windowsHide: true },
          );
        const { stdout } = await promisify(execFile)(
          "reg.exe",
          [
            "query",
            "HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Themes\\Personalize",
            "/v",
            "AppsUseLightTheme",
          ],
          { timeout: 5000, windowsHide: true },
        );
        return /0x0\b/.test(stdout)
          ? "dark"
          : /0x1\b/.test(stdout)
            ? "light"
            : "";
      },
    });
    if (token === epoch) finish(result.message, "reply");
  } catch (error) {
    if (token === epoch && !guard.signal.aborted) stop(error.message);
  }
  return true;
}

async function run(input, command, opts) {
  if (desktopCommand(input))
    return end("note", tr("Type computer commands in the bar."));
  if (windowOnly.active && !windowOnly.pin) {
    request = undefined;
    return end("note", tr(lostWindow));
  }
  if (browserCommand(input))
    return end("note", tr("Type browser commands in the bar."));
  acted = false;
  if (command === undefined) numbers.clear();
  const step =
    command === undefined
      ? shortcuts.match(input, config.language)
      : { action: "numbers", command };
  const target = !step && pointTarget(input, config.language);
  const saved = isWorkflow(input);
  // File operations stay local on GNOME. Replay still requests sharing.
  const localWorkflow = driver.gnome && saved && managesWorkflows(input);
  const localOnly =
    !saved &&
    !step &&
    !target &&
    (parseDayToday(input, opts) ||
      clipboardCommand(input) ||
      /^(?:please\s+)?(?:remember|forget|what do you remember|do you remember|recall)\b/i.test(
        input.trim(),
      ));
  if (!saved && !step && !configured() && !target && !localOnly) {
    ui("draft", input);
    setup.open("ai");
    return;
  }
  if (live) live.interrupt();
  else cancel();
  // interrupt() only reaches a live client; a Hermes turn in flight
  // must die here too, or it would run on and save its session late.
  hermesRun?.kill();
  hermesRun = undefined;
  openclawRun?.kill();
  openclawRun = undefined;
  watchEscape();
  clearTimeout(idleTimer);
  const token = epoch;
  busy = true;
  ui("busy", true);
  try {
    // Only grant a release window to Enter already held at submission.
    // A button submit or a later keypress must use the normal input guard.
    driver.beginInput?.();
    const enterHeld = driver.enterHeld?.();
    const keys = enterHeld ? driver.heldKeys?.() : [];
    let window, forced;
    const focusVersion = barFocusVersion;
    // Wayland has no local control map. Don't open GNOME's screen-sharing
    // dialog just to report that a number command has no matching control.
    if (!localWorkflow && (command === undefined || !compositor))
      ({ window, forced } = (await release()) ?? {});
    if (token !== epoch) return;
    // Keys must reach the window people came from, however they sent this.
    if (
      enterHeld ||
      (window && (forced || ["press", "type"].includes(step?.action)))
    ) {
      await waitKeys(driver.waitForEnterRelease, {
        signal: guard.signal,
        window,
        releasing: forced && window ? focusVersion : undefined,
        keys,
      });
      if (token !== epoch) return;
    }

    await followScreen({ pointer: !!step && atPointer([step]) });
    if (token !== epoch) return;
    if (windowOnly.active) {
      await rested();
      if (token !== epoch) return;
      await windowOnly.verify();
      if (token !== epoch) return;
    }
    if (
      !saved &&
      !step &&
      !target &&
      (await runLocalRequest(input, token, opts))
    ) {
      return;
    } else if (saved) {
      await delay(35);
      if (token !== epoch) return;
      const { signal } = guard;
      let kind = "done";
      const result = await runWorkflow(input, false, () => (kind = "reply"));
      if (token !== epoch || signal.aborted) return;
      // Taking over pauses a workflow like any other request.
      if (result.startsWith("Paused · ")) stop(result);
      else finish(tr(result), kind);
    } else if (step) {
      if (!["label", "open", "record"].includes(step.action)) await delay(35);
      if (token !== epoch) return;
      const result =
        step.action === "numbers"
          ? await navigate(step.command)
          : await act([step], true);
      if (token === epoch) {
        shortcuts.completed(step);
        const done = tr("Done");
        // Advice about the numbers isn't a success. It goes in the bar.
        const note = step.action === "numbers" && result && result !== done;
        finish(
          result || (step.action === "scroll" ? tr("Scroll sent") : done),
          note ? "note" : "done",
        );
      }
    } else {
      if (target) {
        arm();
        status(tr("Looking at your screen"));
      }
      if (await guard.point(input, config.language)) {
        if (token === epoch) finish(tr("Marked"));
        return;
      }
      if (token !== epoch) return;
      if (!configured()) {
        finish(tr("Couldn’t find that on your screen."), "reply");
        return;
      }
      const agentEngine = config.agentEngine; // "auto" | "builtin" | "hermes" | "openclaw"
      const wantHermes = agentEngine === "auto" || agentEngine === "hermes";
      const wantOpenClaw = agentEngine === "auto" || agentEngine === "openclaw";
      const mode = provider();
      const base = hermes.endpoint(mode, config);
      // Ollama has no key to hand over; its OpenAI endpoint still
      // needs one present, so it travels with a placeholder.
      const key = base ? apiKey() || (mode === "ollama" ? "ollama" : "") : "";
      if (wantHermes && base && key && (await hermes.detect())) {
        if (token !== epoch) return;
        // Which tools the agent reached for, in order — the reply shows it.
        const usedTools = [];
        const turn = hermes.ask({
          baseUrl: base,
          model: modelSettings(config, providerEnv)[mode],
          key: key,
          prompt: input,
          // The preferences connect() bakes into a live client, plus
          // the persona the built-in clients carry themselves.
          preamble: [
            personaFor(config.assistantName),
            abliterateOn(config) && abliterateBlock,
            languageInstructions(config.language),
            config.preferences,
            memoryPromptBlock(),
          ]
            .filter(Boolean)
            .join("\n\n"),
          sessionId: loadHermesSession(),
          onText: (text) => {
            if (token === epoch) ui("answering", text);
          },
          onTool: (name) => {
            // The trail belongs to this turn even if a newer request has
            // already moved epoch on; stale results are dropped anyway.
            usedTools.push(name);
            if (token === epoch) status(tr("Using {name}", { name }));
          },
        });
        hermesRun = turn;
        let result;
        try {
          result = await turn.promise;
        } finally {
          if (hermesRun === turn) hermesRun = undefined;
        }
        if (token !== epoch) return;
        if (result.sessionId) saveHermesSession(result.sessionId);
        const answer = result.text?.trim() || tr("Done");
        const trail = usedTools.length
          ? tr("Used {tools} to answer.", { tools: usedTools.join(", ") })
          : "";
        finish(trail ? answer + "\n\n" + trail : answer, "reply");
        return;
      }
      if (wantOpenClaw && base && key && (await openclaw.detect())) {
        if (token !== epoch) return;
        const turn = openclaw.ask({
          baseUrl: base,
          model: modelSettings(config, providerEnv)[mode],
          key: key,
          prompt: input,
          preamble: [
            personaFor(config.assistantName),
            abliterateOn(config) && abliterateBlock,
            languageInstructions(config.language),
            config.preferences,
            memoryPromptBlock(),
          ]
            .filter(Boolean)
            .join("\n\n"),
          sessionId: loadOpenClawSession(),
          onText: (text) => {
            if (token === epoch) ui("answering", text);
          },
          onTool: (name) => {
            if (token === epoch) status(tr("Using {name}", { name }));
          },
        });
        openclawRun = turn;
        let result;
        try {
          result = await turn.promise;
        } finally {
          if (openclawRun === turn) openclawRun = undefined;
        }
        if (token !== epoch) return;
        if (result.sessionId) saveOpenClawSession(result.sessionId);
        const answer = result.text?.trim() || tr("Done");
        finish(answer, "reply");
        return;
      }
      const client = connect();
      const request = client.ask(input);
      // Realtime starts its own epoch synchronously inside ask().
      const requestEpoch = epoch;
      // A cloud that can't be reached retries once on the local model,
      // unless the person turned that off in Settings.
      offlineRetry =
        !offlineFallbackOn(config) ||
        ["here", "ollama", "studio", "minicpm"].includes(provider())
          ? undefined
          : { input, epoch: requestEpoch, phase: "cloud" };
      await request.catch((e) => {
        if (requestEpoch === epoch) client.fail(e.message);
      });
    }
  } catch (e) {
    if (token === epoch) stop(e.message);
  }
}
// Whether a routine’s condition holds right now. The active engine answers a
// strict yes/no. Hermes gets a clean text turn and stays out of the bar; the
// built-in client has its one answer captured off the shared live client, with
// the original callbacks restored after. Any error means “no”, so a broken
// check skips the run instead of firing it blindly.
function saysYes(text) {
  const answer = String(text || "")
    .trim()
    .toLowerCase();
  return /^(?:yes|y|true|yep|yeah|correct|sure)\b/.test(answer);
}
async function conditionMet(condition) {
  const text = String(condition || "").trim();
  if (!text) return true;
  const prompt =
    `A scheduled task carries this condition:\n\n“${text}”\n\n` +
    `Decide whether it is true right now, using what you can see and know. ` +
    `Answer with only yes or no.`;
  try {
    const mode = provider();
    const base = hermes.endpoint(mode, config);
    // Ollama has no key to hand over; its endpoint still travels with one.
    const key = base ? apiKey() || (mode === "ollama" ? "ollama" : "") : "";
    const agentEngine = config.agentEngine;
    const wantHermes = agentEngine === "auto" || agentEngine === "hermes";
    const wantOpenClaw = agentEngine === "auto" || agentEngine === "openclaw";
    if (base && key && wantHermes && (await hermes.detect())) {
      const result = await hermes.ask({
        baseUrl: base,
        model: modelSettings(config, providerEnv)[mode],
        key,
        prompt,
        preamble: personaFor(config.assistantName),
      }).promise;
      return saysYes(result?.text);
    }
    if (base && key && wantOpenClaw && (await openclaw.detect())) {
      const result = await openclaw.ask({
        baseUrl: base,
        model: modelSettings(config, providerEnv)[mode],
        key,
        prompt,
        preamble: personaFor(config.assistantName),
      }).promise;
      return saysYes(result?.text);
    }
    const client = connect();
    const { done, error } = client;
    return await new Promise((resolve) => {
      let timer,
        settled = false;
      const end = (value) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        client.done = done;
        client.error = error;
        resolve(value);
      };
      // Delegate, so a request the person types mid-check still reaches them.
      client.done = (message) => {
        end(saysYes(message));
        done(message);
      };
      client.error = (message) => {
        end(false);
        error(message);
      };
      timer = setTimeout(() => end(false), 120000);
      Promise.resolve(client.ask(prompt)).catch(() => end(false));
    });
  } catch {
    return false;
  }
}
function windowFor(file, options, glass) {
  const type = mac ? "panel" : driver.windowTypes?.[file];
  const win = new BrowserWindow({
    frame: false,
    transparent: true,
    resizable: false,
    hasShadow: false,
    show: false,
    alwaysOnTop: true,
    skipTaskbar: true,
    ...glassOptions(glass),
    ...(type && { type }),
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      sandbox: true,
      contextIsolation: true,
      backgroundThrottling: false,
    },
    ...options,
  });
  onTop(win);
  everywhere(win);
  trackGlass(win, glass);
  win.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  win.webContents.on("will-navigate", (e) => e.preventDefault());
  win.loadFile(path.join(__dirname, file + ".html"));
  return win;
}
function toggleChat() {
  if (chat && !chat.isDestroyed()) return chat.close();
  const win = windowFor("chat", {
    resizable: true,
    skipTaskbar: false,
    width: 400,
    height: 560,
  });
  chat = win;
  // A conversation window sits among the person's windows, not above them;
  // windowFor always calls onTop(), so undo that here.
  win.setAlwaysOnTop(false);
  win.once("ready-to-show", () => win.show());
  win.on("closed", () => {
    if (chat === win) chat = null;
  });
  win.webContents.once("did-finish-load", () =>
    win.send("chatHistory", loadConversation()),
  );
}
function cleanup() {
  clearThinkingBar();
  visibility?.cancelFocus?.();
  browser.close();
  numbers.clear();
  guard.reset();
  epoch++;
  disarm();
  stopActiveWatch?.();
  stopActiveWatch = null;
  clearTimeout(idleTimer);
  clearTimeout(escapeTimer);
  clearTimeout(clearMarks);
  updates.close();
  driver.close?.();
  closeLabelWorker();
  detailStores?.routines.stop();
  live?.close();
  live = null;
  auth?.close();
  auth = null;
  whisper?.close();
  onDevice?.close();
  setup?.close();
}
// Clipboard history (app/clipboard-history.js) polls the clipboard from
// whenReady. The reader skips Paraglide's own paste writes: those carry
// paste.js's MARK type, so pasting never records itself.
let clipboardHistory;
const readClipboardText = async () => {
  const items = await prompt(() => clipboard.read(), 2000);
  if (items.some((item) => item.types.includes(MARK))) return null;
  const text = await prompt(() => clipboard.readText(), 2000);
  return text || null;
};
if (
  !app.requestSingleInstanceLock({ waylandOnly }) ||
  process.argv.includes("--stop")
)
  app.quit();
else
  app.whenReady().then(() => {
    startedAtLogin = login.launchedAtLogin();
    if (!waylandOnly) login.repair();
    const systemLanguages = app.getPreferredSystemLanguages();
    locale = language(systemLanguages[0] || app.getLocale());
    expectLanguages(systemLanguages);
    // Warm the one-time "is the Hermes agent installed" probe in the
    // background, so the first cloud turn never waits for it.
    hermes.detect();
    // Warm the one-time "is the OpenClaw agent installed" probe too.
    openclaw.detect();
    configPath = path.join(app.getPath("userData"), "preferences.json");
    if (driver.gnome) {
      const file = path.join(app.getPath("userData"), "gnome-session");
      driver.portal.token = {
        load: () => {
          try {
            return fs.readFileSync(file, "utf8");
          } catch {
            return null;
          }
        },
        save: (token) => fs.writeFileSync(file, token, { mode: 0o600 }),
        clear: () => fs.rmSync(file, { force: true }),
      };
      // GNOME has its own stop button. Stop listening too, not just sharing.
      driver.portal.ended = (message) => {
        if (busy || voice) stop(message);
      };
    }
    if (fs.existsSync(configPath)) {
      try {
        // Strip a UTF-8 BOM: editors on Windows add one, and JSON.parse
        // would otherwise reject the whole file and lose every setting.
        const saved = JSON.parse(
          fs.readFileSync(configPath, "utf8").replace(/^\uFEFF/, ""),
        );
        if (saved && typeof saved === "object")
          config = waylandOnly
            ? { language: saved.language }
            : normalUse(askLess(saved));
      } catch {
        console.warn("Could not read preferences. Using defaults.");
      }
    }
    // Custom commands live in the data folder, next to preferences.json.
    shortcuts.custom = new CustomCommands(app.getPath("userData"));
    // Clipboard history lives in the same folder. poll() swallows its own
    // errors, so a hung clipboard costs one skipped round, not the timer.
    clipboardHistory = new ClipboardHistory(
      app.getPath("userData"),
      readClipboardText,
    );
    setInterval(() => {
      clipboardHistory.poll();
    }, 2000);
    packagedWhisper();
    // Before any window is made, so the first paint is already glass or
    // solid as chosen. Wayland keeps only the language, so glass is on.
    setMaterial(materialOn(config));
    useConnectorFolder(path.join(app.getPath("userData"), "connector"));
    // Voice works with every model here. Keep the choice of anyone who made one.
    if (whisper) config = { localVoice: true, ...config };
    // App-global so every prompt path greets the person by their name.
    setAssistantName(config.assistantName);
    session.defaultSession.setDisplayMediaRequestHandler((req, callback) => {
      if (waylandOnly || req.frame !== bar.webContents.mainFrame)
        return callback(null);
      sharing.answer(callback);
    });
    // No window material on the overlay: it covers the whole screen, so
    // frosting it would frost everything. Its labels are glass in CSS.
    overlay = windowFor(
      "overlay",
      {
        focusable: false,
        ...primary().bounds,
      },
      { material: false },
    );
    overlay.setIgnoreMouseEvents(true);
    if (windows)
      unseen = new Unseen({
        win: overlay,
        leftOut: () => driver.leftOut(overlay.getNativeWindowHandle()),
        showing: () => pointing,
      });
    bar = windowFor("bar", compact);
    if (windows) trueFocus(bar, () => driver.active());
    toBar = mail(bar.webContents);
    visibility = new Visibility(bar, driver, driver.leaving && barLeaves);
    if (waylandOnly)
      bar.on("blur", () => {
        previous = undefined;
      });
    bar.on("focus", barFocused);
    if (linux && !waylandOnly)
      bar.on("show", () => {
        position();
        layout.appeared();
      });
    // Dragged anywhere: snap to edges/center, remember the anchor so
    // the pill/card reopens where the person put it. Programmatic
    // setBounds lands exactly on layout.last and is ignored here.
    let moveTimer;
    bar.on("moved", () => {
      trimBar();
      clearTimeout(moveTimer);
      moveTimer = setTimeout(() => {
        if (!bar || bar.isDestroyed()) return;
        const bounds = bar.getBounds();
        const last = layout.last;
        if (last && bounds.x === last.x && bounds.y === last.y) return;
        const area = screen.getDisplayMatching(bounds).workArea;
        const snapped = layout.snap(area, bounds, bounds);
        const next = layout.place(area, snapped, bounds);
        if (next.x !== bounds.x || next.y !== bounds.y) bar.setBounds(next);
        const saved = layout.snapshot();
        if (saved) write({ ...config, barPosition: saved });
      }, 250);
    });
    bar.webContents.on("before-input-event", (_, input) => barTyped(input));
    // Reopen where the person dragged it last time, if that spot is
    // still on a connected display; otherwise top-center as before.
    if (layout.restore(config.barPosition)) {
      const area = screen.getDisplayNearestPoint({
        x: layout.center,
        y: layout.top,
      }).workArea;
      bar.setBounds(layout.place(area, layout.last, compact));
    } else bar.setBounds(layout.place(primary().workArea, null));
    driver.steady?.().catch(() => {});
    if (mac)
      systemPreferences.subscribeWorkspaceNotification(
        "NSWorkspaceDidActivateApplicationNotification",
        () => lastApp.look(),
      );
    if (process.platform === "win32")
      stopActiveWatch = watchActiveWindow(bar, () => {
        if (!setup?.coach?.isFocused()) noteWindow();
      });
    if (!waylandOnly) {
      // Before the first connection, while the windows load.
      trustSystem();
      followSystemProxy(session.defaultSession);
      // Somebody who comes back from their VPN program may have just turned it
      // on or off. ChatGPT and live conversations don't ask before they connect.
      const refresh = () => followProxy(provider());
      refresh();
      app.on("browser-window-focus", refresh);
      onDevice = new OnDevice({
        programs: packagedPrograms("llama"),
        translated: windows && app.runningUnderARM64Translation,
        folder: path.join(app.getPath("userData"), "models"),
        changed: (state) => setup?.send("onDevice", state),
      });
      setup = new Setup({
        permissions: permissionState,
        transcribe: (audio, signal) =>
          transcribe(audio, fetch, signal, languageCode(config.language), tr),
        isScroll: (text) =>
          shortcuts.match(text, config.language)?.action === "scroll",
        stopListening: () => {
          ui("reset");
          bar.hide();
        },
        showBar: show,
        guideBar: (card) =>
          ui(
            "practice",
            card && {
              title: card.title,
              text: card.text,
              button: card.done ? card.next : card.skip,
            },
          ),
        focusBar: (last) => {
          if (bar.isDestroyed() || busy || voice || reviewing()) return;
          bar.show();
          bar.focus();
          ui("focus", last ? "last" : undefined);
        },
        remember,
      });
    }
    const toggle = () => {
      if (!bar.isVisible() && setup?.pressed()) return;
      if (bar.isVisible() && bar.isFocused()) {
        stop();
        hideBar();
      } else {
        open();
      }
    };
    hotkey = new Hotkey(globalShortcut, toggle);
    // GNOME and the Wayland-only mode set their shortcut in the desktop.
    if (!driver.gnome && !waylandOnly)
      hotkey.start(config.shortcut).then((value) => {
        shortcut = value;
        refreshSettings();
        presence.refresh();
      });
    presence = new Presence({ state: presenceState, choose, tr });
    applyPresence();
    // Scheduled routines run with the same semantics as typing them in the
    // bar. A run missed while busy or unconfigured is consumed, not replayed.
    // A routine with a condition only runs when the agent says it holds, so
    // “if X do this, if no X do nothing” leaves the desktop untouched on a no.
    try {
      const idle = () => !busy && !voice && !waylandOnly && configured();
      stores().routines.start(async (routine) => {
        if (!idle()) return undefined;
        if (routine.condition && !(await conditionMet(routine.condition)))
          return undefined;
        if (!idle()) return undefined;
        const epochBefore = epoch;
        routineCapture = {};
        let ran = false;
        try {
          await acceptCommand(routine.request, undefined, { routine: true });
          // run() and stop() each bump the epoch once. A settled capture from
          // this run, with no second command or Escape in between, is a real
          // result; anything else was taken over and stays quiet.
          ran =
            !!routineCapture.settled &&
            (epoch <= epochBefore + 1 || !!routineCapture.error);
          if (!ran) return undefined;
          if (routineCapture.error) throw Error(routineCapture.error);
          return routineCapture.text || undefined;
        } finally {
          const capture = routineCapture;
          routineCapture = undefined;
          // Only a run that happened notifies; a busy skip or a condition no
          // leaves the desktop and the notification tray untouched.
          if (ran)
            notifyRoutine(
              routine,
              capture.error || capture.text || routine.request,
            );
        }
      });
    } catch {
      // An unreadable routines file must not keep the app from starting.
    }
    if (!waylandOnly) updates.schedule(config.automaticUpdates);
    // macOS activates the app on its first launch. That must not reveal a
    // login start; a later Dock click still opens the bar.
    app.on("activate", (_, visible) => {
      if (setup?.active) return visible ? undefined : setup.returnToWindow();
      if (!startedAtLogin || barReady) open();
    });
    app.on("second-instance", (_, argv, _cwd, data) => {
      if (argv.includes("--stop")) {
        stop();
        if (!bar.isDestroyed()) bar.hide();
      } else if (argv.includes("--settings") && !waylandOnly)
        choose("settings");
      else if (
        !argv.includes(LOGIN_FLAG) &&
        Boolean(data?.waylandOnly) === waylandOnly
      )
        open();
    });
    const unchanged = watchDisplays(screen, mac);
    function displayChanged(_, display, metrics) {
      if (bar.isDestroyed()) return;
      if (unchanged(display, metrics)) return position();
      if (
        busy ||
        voice ||
        reviewing() ||
        numbers.active ||
        numberedEpoch === epoch ||
        windowOnly.pin
      )
        stop(tr("Display changed. Ask again."));
      if (manyScreens) refreshSettings();
      position();
    }
    screen.on("display-metrics-changed", displayChanged);
    screen.on("display-removed", (event, display) => {
      workScreen.removed(display.id);
      displayChanged(event, display);
    });
    if (manyScreens || waylandOnly) screen.on("display-added", displayChanged);
    // A login launch waits in the tray; the shortcut and tray menu still work.
    bar.once("ready-to-show", () => {
      barReady = true;
      if (startedAtLogin) return;
      if (!waylandOnly && !config.onboarded)
        return setup.open(config.setupStep || "welcome");
      if (process.argv.includes("--settings") && !waylandOnly)
        return choose("settings");
      visibility.showOnReady(show, voice);
    });
    bar.on("closed", () => {
      cleanup();
      app.quit();
    });
  });
app.on("will-quit", () => {
  cleanup();
  globalShortcut.unregisterAll();
});
