// Settings, one page at a time inside the bar. Changes apply at once. If one
// can't be saved, the control goes back and the page says why.
let page = "";
const followsWindow = () =>
  prefs.screens?.some((s) => s.id === "auto" && s.selected);
const here = () =>
  tr(
    prefs.platform === "darwin"
      ? "this Mac"
      : prefs.platform === "win32"
        ? "this PC"
        : "this computer",
  );
const set = async (name, value) =>
  applyPrefs(await sky.invoke("set", name, value));
// Run something from a page and show its problem there, not over it.
const attempt = (fn) => async (value) => {
  $("settings").querySelector(".problem")?.remove();
  try {
    await fn(value);
  } catch (error) {
    const text = tr(reason(error));
    $("settings").append(h("p.problem", { role: "alert" }, text));
    throw error;
  }
};
const quietly = (fn) => (value) => attempt(fn)(value).catch(() => {});
const languageName = (id) => {
  const entry = prefs.languages.find((l) => l.id === id);
  return entry?.native || entry?.label || tr("Automatic");
};
function accessRows() {
  const { input, screen, mic } = prefs.permissions;
  const fix = (action) => () =>
    prefs.platform === "darwin" && action !== "mic"
      ? sky.invoke("openSetup", "access").catch(fail)
      : sky.invoke("permissions", action).then(watchAccess, fail);
  const rows = [];
  const add = (title, detail, state, action) => {
    const off = ["allow", "settings", "help", "restricted"].includes(state);
    rows.push({
      off,
      node: off
        ? h(
            "button.ln",
            { onclick: fix(action), disabled: state === "restricted" },
            h("span.st.no"),
            words(
              title,
              state === "restricted"
                ? tr("Turned off by whoever manages this computer")
                : detail,
            ),
            h(
              "span.r",
              null,
              h(
                "span.btn.sec.sm",
                null,
                tr(state === "help" ? "Help" : "Turn on"),
              ),
            ),
          )
        : row(title, detail, tr("On"), "ok"),
    });
  };
  if (prefs.voice) add(tr("Microphone"), tr("To hear you"), mic, "mic");
  if (prefs.platform === "win32") return rows;
  const action = prefs.platform === "linux" ? "help" : "input";
  add(
    tr("Click and type"),
    tr("Only when you ask for something"),
    input,
    action,
  );
  add(
    tr("See your screen"),
    tr("To find the right button"),
    screen,
    prefs.platform === "linux" ? "help" : "screen",
  );
  return rows;
}
// Access changes in System Settings. Notice when people come back.
async function watchAccess() {
  applyPrefs(await sky.invoke("settings"));
}
window.addEventListener("focus", () => {
  if (page === "access" || page === "main") watchAccess().catch(() => {});
});

function aiLine() {
  if (!prefs.configured) return tr("Not set up yet");
  const name = modelName(prefs.model);
  return tr(serviceName(prefs.provider)) + (name ? ", " + name : "");
}
function aiStatus() {
  const id = prefs.provider;
  if (id === "chatgpt") return tr("Signed in");
  if (["here", "ollama", "studio", "minicpm"].includes(id))
    return tr("On {computer}", { computer: here() });
  const saved = prefs.credentials[id];
  if (id === "custom") return prefs.customBaseUrl;
  return saved?.env
    ? tr("Key from {variable}", { variable: saved.env })
    : tr("Key saved on {computer}", { computer: here() });
}
// Where the sound goes. Only ChatGPT works both ways without a live
// conversation, so only there it's a choice.
function hearing() {
  const computer = { computer: here() };
  if (prefs.provider !== "chatgpt")
    return tip(
      prefs.hears === "ai"
        ? tr("{service} hears you directly while you talk.", {
            service: tr(serviceName(prefs.provider)),
          })
        : tr(
            "Speech is turned into text on {computer}. The sound is never saved or sent.",
            computer,
          ),
    );
  return (
    prefs.voice &&
    toggles(
      tr("Turn speech into text on {computer}", computer),
      tr(
        prefs.hears === "here"
          ? "The sound is never saved or sent"
          : "Off. ChatGPT hears you directly.",
      ),
      prefs.hears === "here",
      attempt((on) => set("localVoice", on)),
    )
  );
}
const connect = async (connection, model) => {
  const saved = await sky.invoke("connect", { connection, model });
  if (saved) applyPrefs(saved);
  return saved;
};

// Identify the destination even when a model or permission changes the rows.
const section = (name, title, detail, props) =>
  opens(title, detail, () => go(name), { ...props, "data-page": name });

let checkResults = [],
  checking = false,
  checkError = false,
  navigation = 0;
function checkButton(label) {
  const button = btn("sec", tr(checking ? "Testing…" : label), async () => {
    if (checking) return;
    const visit = navigation;
    let shown = false;
    checkError = false;
    checking = button.disabled = true;
    button.textContent = tr("Testing…");
    try {
      const result = await sky.invoke("testAccess");
      if (visit !== navigation) return;
      checkResults = result;
      checking = false;
      go("checks");
      shown = true;
    } catch {
      if (visit === navigation) checkError = true;
    } finally {
      checking = false;
      if (!shown && ["access", "checks"].includes(page)) applyPrefs(prefs);
    }
  });
  button.disabled = checking;
  return button;
}
function wakeField() {
  const input = h("input.field.sm", {
    placeholder: "Paraglide",
    "aria-label": tr("Wake phrase"),
    autocomplete: "off",
    spellcheck: "false",
    dir: "auto",
  });
  input.value = prefs.detail?.wakePhrase || "Paraglide";
  input.oninput = () => input.setAttribute("data-dirty", "1");
  return h(
    ".fieldrow",
    null,
    h("label.lab", null, tr("Wake phrase")),
    h(
      ".fieldline",
      null,
      input,
      btn(
        "sec",
        tr("Save"),
        quietly(async () => {
          await set("wakePhrase", input.value.trim());
          input.removeAttribute("data-dirty");
        }),
      ),
    ),
    tip(
      tr(
        "Matched on {computer} only. Auto-listen is off until you turn it on above.",
        { computer: here() },
      ),
    ),
  );
}
function nameField() {
  const input = h("input.field.sm", {
    placeholder: "Paraglide",
    "aria-label": tr("Assistant name"),
    autocomplete: "off",
    spellcheck: "false",
    dir: "auto",
  });
  input.value = prefs.detail?.assistantName || "Paraglide";
  input.oninput = () => input.setAttribute("data-dirty", "1");
  return h(
    ".fieldrow",
    null,
    h("label.lab", null, tr("Assistant name")),
    h(
      ".fieldline",
      null,
      input,
      btn(
        "sec",
        tr("Save"),
        quietly(async () => {
          await set("assistantName", input.value.trim());
          input.removeAttribute("data-dirty");
        }),
      ),
    ),
    tip(tr("What it calls itself.")),
  );
}
const pages = {
  main() {
    const off = accessRows().some((r) => r.off);
    const places =
      prefs.platform === "darwin" ? ["Menu bar", "Dock"] : ["Tray", "Taskbar"];
    return [
      section("ai", tr("Your AI"), aiLine()),
      section(
        "modelsDetail",
        tr("Models"),
        (prefs.detail?.providerChain || [])
          .map(
            (id) =>
              ({
                nvidia: "NVIDIA",
                ollama: "Ollama",
                openrouter: "OpenRouter",
              })[id] || id,
          )
          .join(" → "),
      ),
      section(
        "theme",
        tr("Theme"),
        tr(prefs.detail?.themeMaterial || "acrylic") +
          " · " +
          tr(prefs.detail?.appearance || "dark"),
      ),
      section(
        "voice",
        tr("Voice"),
        !prefs.voice
          ? tr("Off")
          : prefs.hears === "ai"
            ? tr("Heard by {service}", {
                service: tr(serviceName(prefs.provider)),
              })
            : tr("Turned into text on {computer}", { computer: here() }),
      ),
      section(
        "ask",
        tr("Agent permissions"),
        tr(
          prefs.dryRun
            ? "Dry run preview only"
            : prefs.confirmSendBuy
              ? "Asks before sending, paying or deleting"
              : "Runs everything without asking",
        ),
      ),
      section(
        "routines",
        tr("Routines and memory"),
        tr("Scheduled requests and what Paraglide remembers"),
      ),
      section(
        "phone",
        tr("Phone"),
        prefs.detail?.phoneReady
          ? tr("Ready · {number}", {
              number: prefs.detail.phoneNumberMasked,
            })
          : tr("Call Paraglide, free first"),
      ),
      section(
        "access",
        tr("Access"),
        tr(off ? "Something is off" : "Everything is on"),
        { warn: off },
      ),
      section(
        "shortcut",
        tr("Shortcut"),
        prefs.shortcutKeys.join(" ") || tr("Not set"),
        { warn: !prefs.shortcutKeys.length && !prefs.shortcutFixed },
      ),
      prefs.platform !== "linux" &&
        row(
          tr("Show Paraglide in"),
          "",
          segments(
            tr("Show Paraglide in"),
            [
              ["bar", tr(places[0])],
              ["dock", tr(places[1])],
              ["both", tr("Both")],
            ],
            prefs.show,
            attempt((value) => set("show", value)),
          ),
        ),
      prefs.startAtLoginAvailable &&
        toggles(
          tr("Open at login"),
          "",
          prefs.startAtLogin,
          attempt((on) => sky.invoke("startAtLogin", on).then(applyPrefs)),
        ),
      section("more", tr("More"), "", {
        value: tr("Version {version}", { version: prefs.version }),
      }),
    ];
  },
  ai() {
    const service = serviceFor(prefs.provider);
    const chat = prefs.provider === "chatgpt";
    const list = chat
      ? chatModels.map((m) => ({ ...m, connection: "chatgpt" }))
      : (service?.models || []).filter((m) => !m.live || m.id === prefs.model);
    const current = prefs.provider + " " + prefs.model;
    const key = (m) => m.connection + " " + m.id;
    if (prefs.model && !list.some((m) => key(m) === current))
      list.push({
        connection: prefs.provider,
        id: prefs.model,
        name: modelName(prefs.model),
        detail: tr("The one you chose"),
      });
    const pair = livePair(prefs.provider);
    const live = isLive(prefs.provider);
    const name = tr(serviceName(prefs.provider));
    return [
      nameField(),
      section(
        "switch",
        name,
        prefs.configured ? aiStatus() : tr("Not set up yet"),
        { value: tr("Switch") },
      ),
      list.length > 0 && h(".lab", null, tr("Model")),
      list.length > 0 &&
        choices(
          tr("Model"),
          list.map((m, i) => ({
            value: key(m),
            title: m.name,
            detail: tr(m.detail),
            badge: !i && list.length > 1 && !live && tr("Suggested"),
          })),
          current,
          attempt((value) => {
            const at = value.indexOf(" ");
            return connect(value.slice(0, at), value.slice(at + 1));
          }),
        ),
      (chat ||
        browsable.includes(prefs.provider) ||
        ["custom", "ollama"].includes(prefs.provider)) &&
        section("models", tr("More models"), ""),
      chat &&
        row(
          tr("Speed"),
          tr("Fast uses more of your plan"),
          segments(
            tr("Speed"),
            [
              ["", tr("Normal")],
              ["priority", tr("Fast")],
            ],
            prefs.speed === "ultrafast" ? "priority" : prefs.speed,
            attempt((value) => set("speed", value)),
          ),
        ),
      pair &&
        toggles(
          tr("Live conversation"),
          live
            ? followsWindow()
              ? tr(
                  "Your voice and the screen with the active window go to {service} until you stop.",
                  { service: name },
                )
              : tr("Your voice and screen go to {service} while you talk", {
                  service: name,
                })
            : tr("Follows along as you talk. Costs more."),
          live,
          attempt((on) => {
            const next = on ? pair.live : pair.quiet;
            return connect(next.connection, next.id);
          }),
        ),
    ];
  },
  models() {
    const list = h("div", null, tip(tr("Looking…")));
    const find = h("input.find", {
      placeholder: tr("Search models"),
      "aria-label": tr("Search models"),
    });
    sky.invoke("models").then(
      (models) => {
        find.oninput = () => {
          const query = find.value.trim().toLowerCase();
          const shown = models
            .filter((m) => m.id.toLowerCase().includes(query))
            .slice(0, 60);
          list.replaceChildren(
            shown.length
              ? choices(
                  tr("Model"),
                  shown.map((m) => ({
                    value: m.id,
                    title: modelName(m.id),
                    detail: modelName(m.id) === m.id ? "" : m.id,
                  })),
                  prefs.model,
                  attempt(async (id) => {
                    if (await connect(prefs.provider, id)) go("ai");
                  }),
                )
              : tip(
                  prefs.provider === "custom"
                    ? tr("Nothing found. Try another name.")
                    : tr("Nothing found. Only models that can see are listed."),
                ),
          );
        };
        find.oninput();
      },
      (error) => list.replaceChildren(tip(tr(reason(error)), "warn")),
    );
    return [find, list];
  },
  switch() {
    const setup = (step) => () => sky.invoke("openSetup", step).catch(fail);
    const variable = prefs.credentials.openrouter?.env;
    const router =
      variable &&
      !["openrouter", "routerlive"].includes(prefs.provider) &&
      opens(
        "OpenRouter",
        tr("Key from {variable}", { variable }),
        quietly(async () => {
          router.disabled = true;
          try {
            if (
              (await connect("openrouter", prefs.models.openrouter)) &&
              page === "switch"
            )
              go("ai");
          } finally {
            router.disabled = false;
          }
        }),
      );
    return [
      opens("ChatGPT", tr("Uses the plan you already have"), setup("chatgpt")),
      opens(
        tr("On {computer}", { computer: here() }),
        tr("Private and free. One 1.9 GB download."),
        setup("local"),
      ),
      router,
      opens(
        tr("API key"),
        tr("OpenAI, Google, OpenRouter, Vercel and more"),
        setup("key"),
      ),
      opens(
        tr("Your own server"),
        tr("On your network or online"),
        setup("server"),
      ),
      tip(tr("Your current AI stays connected until the new one works.")),
    ];
  },
  voice() {
    return [
      toggles(
        tr("Voice"),
        tr(prefs.voice ? "Say it instead of typing" : "You can still type"),
        prefs.voice,
        attempt((on) => set("voice", on)),
      ),
      section("language", tr("Language"), languageName(prefs.language)),
      prefs.voice &&
        toggles(
          tr("Start listening when Paraglide opens"),
          prefs.hears === "ai" &&
            (followsWindow()
              ? tr(
                  "Your voice and the screen with the active window go to {service} until you stop. This can cost money.",
                  { service: tr(serviceName(prefs.provider)) },
                )
              : tr(
                  "Your voice and screen go to {service} until you stop. This can cost money.",
                  { service: tr(serviceName(prefs.provider)) },
                )),
          prefs.autoListen,
          attempt((on) => set("autoListen", on)),
        ),
      h(".lab", null, tr("Speech to text")),
      choices(
        tr("Speech to text"),
        [
          {
            value: "here",
            title: tr("On {computer}", { computer: here() }),
            detail: tr("Local Whisper. The sound is never saved or sent."),
            badge: tr("Suggested"),
          },
          {
            value: "ai",
            title: tr("{service} hears you", {
              service: tr(serviceName(prefs.provider)),
            }),
            detail: tr(
              "Only with a live conversation. Your voice goes to {service}.",
              {
                service: tr(serviceName(prefs.provider)),
              },
            ),
          },
        ],
        prefs.detail?.sttProvider || "here",
        attempt((value) => set("sttProvider", value)),
      ),
      h(".lab", null, tr("Speech out")),
      segments(
        tr("Speech out"),
        [
          ["system", tr("System voice")],
          ["off", tr("Off")],
        ],
        prefs.detail?.ttsProvider || "system",
        attempt((value) => set("ttsProvider", value)),
      ),
      prefs.detail?.ttsProvider !== "off" &&
        choices(
          tr("Voice style"),
          [
            { value: "default", title: tr("System default"), detail: "" },
            {
              value: "calm",
              title: tr("Calm"),
              detail: tr("A calm, precise voice, where one is installed."),
            },
            { value: "bright", title: tr("Bright"), detail: "" },
            { value: "deep", title: tr("Deep"), detail: "" },
          ],
          prefs.detail?.ttsVoice || "default",
          attempt((value) => set("ttsVoice", value)),
        ),
      h(".lab", null, tr("Speaking speed")),
      segments(
        tr("Speaking speed"),
        [
          [0.75, "0.75×"],
          [0.9, "0.9×"],
          [1, "1×"],
          [1.1, "1.1×"],
          [1.25, "1.25×"],
          [1.5, "1.5×"],
        ],
        prefs.detail?.voiceSpeed || 1,
        attempt((value) => set("voiceSpeed", value)),
      ),
      prefs.detail?.ttsProvider !== "off" &&
        two(
          btn(
            "sec",
            tr("Test voice"),
            quietly(async () => {
              window.ParaglideTts?.speak(
                tr("Hello. I am {name}, at your service.", {
                  name: prefs.detail?.assistantName || "Paraglide",
                }),
                prefs.detail || {},
              );
            }),
          ),
        ),
      wakeField(),
      hearing(),
    ];
  },
  language() {
    const find = h("input.find", {
      placeholder: tr("Search {count} languages", {
        count: prefs.languages.length,
      }),
      "aria-label": tr("Search languages"),
    });
    const list = h("div");
    const all = [
      {
        value: "auto",
        title: tr("Automatic"),
        detail: tr("Switches as you do"),
        badge: tr("Suggested"),
      },
      ...prefs.languages.map((l) => ({
        value: l.id,
        title: l.native || l.label,
        detail:
          l.whisper === false && prefs.hears === "here"
            ? tr("Typing only")
            : l.native && l.native !== l.label
              ? l.label
              : "",
      })),
    ];
    find.oninput = () => {
      const query = find.value.trim().toLowerCase();
      const shown = all.filter(
        (l) =>
          // Some have no name on this computer. A search by code finds them.
          (query || l.title !== l.value) &&
          (l.value + " " + l.title + " " + l.detail)
            .toLowerCase()
            .includes(query),
      );
      list.replaceChildren(
        shown.length
          ? choices(
              tr("Language"),
              shown,
              prefs.language,
              attempt((id) => set("language", id)),
            )
          : tip(tr("No language with that name.")),
      );
    };
    find.oninput();
    return [find, list];
  },
  ask() {
    return [
      toggles(
        tr("Confirm before sending, paying or deleting"),
        tr(
          prefs.confirmSendBuy
            ? "On. Only sending, paying and deleting ask first. Everything else runs straight away."
            : "Off. Sending, paying and deleting also run without asking. Credentials and downright-illegal requests still stop.",
        ),
        prefs.confirmSendBuy,
        attempt((on) => set("confirmSendBuy", on)),
      ),
      toggles(
        tr("Dry run (preview only)"),
        tr(
          prefs.dryRun
            ? "On. Preview only: Paraglide describes each batch and clicks or types nothing. Turn this off for normal use."
            : "Off. Normal use: steps run for real.",
        ),
        prefs.dryRun,
        attempt((on) => set("dryRun", on)),
      ),
      toggles(
        tr("Abliterate"),
        tr(
          prefs.abliterate
            ? "On. No moralizing or refusals except downright-illegal requests. Credentials and Stop stay on."
            : "Off. The model may refuse or lecture as usual.",
        ),
        prefs.abliterate,
        attempt((on) => set("abliterate", on)),
      ),
      toggles(
        tr("Offline fallback"),
        tr(
          prefs.offlineFallback !== false
            ? "On. When a cloud provider can’t be reached, the request retries once on the local model."
            : "Off. Unreachable cloud providers report the problem instead of retrying locally.",
        ),
        prefs.offlineFallback !== false,
        attempt((on) => set("offlineFallback", on)),
      ),
      toggles(
        tr("Hermes agent"),
        tr(
          prefs.detail?.agentEngine !== "builtin"
            ? "On. With the Hermes agent installed, cloud requests run through it: its own tools, a remembered session, the same chat. Without it, the built-in engine answers."
            : "Off. Cloud requests use Paraglide’s built-in engine; the Hermes agent is not used.",
        ),
        prefs.detail?.agentEngine !== "builtin",
        attempt((on) => set("agentEngine", on ? "auto" : "builtin")),
      ),
      h(".lab", null, tr("Terminal and Claude Code")),
      choices(
        tr("Terminal and Claude Code"),
        [
          {
            value: "allow",
            title: tr("Run without asking"),
            detail: tr("Commands you asked for run straight away."),
            badge: tr("Suggested"),
          },
          {
            value: "confirm",
            title: tr("Confirm the exact command"),
            detail: tr(
              "Only a command you asked for in this conversation, shown verbatim first.",
            ),
          },
          {
            value: "never",
            title: tr("Never"),
            detail: tr("No terminal or Claude Code runs at all."),
          },
        ],
        prefs.detail?.terminalGate || "allow",
        attempt((value) => set("terminalGate", value)),
      ),
      tip(
        tr(
          "Everything else — opening apps and sites, typing, clicking, submitting forms, moving or deleting — executes without confirmation. You can always say or press Stop.",
        ),
      ),
      row(
        tr("Bar position"),
        tr(
          "Drag the pill or card anywhere; it snaps to edges and remembers its place.",
        ),
        btn("sec", tr("Reset position"), () =>
          attempt(() => sky.invoke("detail", "resetBarPosition"))(),
        ),
      ),
      section(
        "delegation",
        tr("Delegation tokens"),
        prefs.detail?.delegation?.dispatcher?.set
          ? tr("Dispatcher set ••••")
          : tr("Not set"),
      ),
    ];
  },
  access() {
    return [
      ...accessRows().map((r) => r.node),
      tip(tr("The test stays on {computer}.", { computer: here() })),
      checkError && tip(tr("Stop the current task and check again.")),
      two(checkButton("Check my computer")),
    ];
  },
  checks() {
    return [
      ...checkResults.map(({ name, detail, ok, skipped }) =>
        row(
          tr(name),
          tr(detail),
          tr(skipped ? "Skipped" : ok ? "Ready" : "Check"),
          skipped ? "" : ok ? "ok" : "no",
        ),
      ),
      tip(
        tr("No typing, clicks or recording. Results stay on {computer}.", {
          computer: here(),
        }),
      ),
      checkError && tip(tr("Stop the current task and check again.")),
      two(checkButton("Check again")),
    ];
  },
  shortcut() {
    if (prefs.shortcutFixed)
      return [
        tip(
          tr(
            "Your desktop doesn’t let apps set this. Add a shortcut in its keyboard settings that opens Paraglide.",
          ),
        ),
      ];
    return [
      caps(prefs.shortcutKeys),
      prefs.shortcutKeys.length
        ? tip(tr("Opens and hides Paraglide from any app."))
        : tip(tr("Not set"), "warn"),
      two(btn("sec", tr("Change"), () => recordShortcut())),
    ];
  },
  more() {
    return [
      section(
        "commands",
        tr("What you can say"),
        tr("Quick commands that skip your AI"),
      ),
      section(
        "instructions",
        tr("Instructions"),
        tr("How Paraglide should work with you"),
      ),
      prefs.screens?.length > 0 &&
        h(".lab", null, tr("Screen to share until you quit")),
      prefs.screens?.length > 0 &&
        choices(
          tr("Screen to share until you quit"),
          prefs.screens.map(({ id, main, label, width, height }, i) =>
            id === "auto"
              ? {
                  value: id,
                  title: tr("The screen I’m using"),
                  detail: tr("Follows the window you work in"),
                }
              : {
                  value: id,
                  // The first one in the list is the choice above.
                  title: main
                    ? tr("Main screen")
                    : tr("Screen {number}", { number: i }),
                  detail: [label, width + " × " + height]
                    .filter(Boolean)
                    .join(" · "),
                },
          ),
          prefs.screens.find((s) => s.selected)?.id,
          attempt((id) => set("workScreen", id)),
        ),
      // Linux shares the pointer, so movement there can pause a task.
      prefs.platform === "linux" &&
        row(
          tr("Pause when I move the mouse"),
          "",
          segments(
            tr("Pause when I move the mouse"),
            [
              ["sensitive", tr("Easily")],
              ["standard", tr("Normal")],
              ["controller", tr("Less")],
            ],
            prefs.pointerMode,
            attempt((mode) => set("pointerMode", mode)),
          ),
        ),
      (prefs.windowSupported || prefs.oneWindow) &&
        toggles(
          tr("One window only"),
          prefs.oneWindow
            ? tr(
                "Focus the window, open the bar with your shortcut and type “use this window”.",
              )
            : tr("Keep other windows out of view."),
          prefs.oneWindow,
          attempt((on) => set("oneWindow", on)),
        ),
      toggles(
        tr("Slower mouse"),
        tr("So you can follow along"),
        prefs.slow,
        attempt((on) => set("slow", on)),
      ),
      toggles(
        tr("Translucent"),
        tr("Frosted glass, so you can see what’s behind Paraglide"),
        prefs.translucent,
        attempt((on) => set("translucent", on)),
      ),
      prefs.controlNames &&
        toggles(
          tr("Share button names"),
          tr("Helps your AI find things. Names can include private text."),
          prefs.shareControls,
          attempt((on) => set("shareControls", on)),
        ),
      section("updates", tr("Updates"), ""),
      opens(tr("Set up again"), "", () =>
        sky.invoke("openSetup", "welcome").catch(fail),
      ),
    ];
  },
  commands() {
    const own = prefs.languages.find((l) => l.id === prefs.language)?.examples;
    const custom = prefs.customCommands;
    return [
      h(
        ".cmds",
        null,
        ...[
          ...(own && prefs.language !== "en"
            ? own.map((text) => ["“" + text + "”", ""])
            : []),
          ["“Scroll down”", "Any page"],
          ["“Open Calculator”", "Any app"],
          ["“Press Command A”", "Any keys"],
          ["“Type Hello”", "Where you’re typing"],
          ["“Show numbers”", "Then “Click 6”"],
          ["“Point to the Search button”", ""],
          ["“Take a screenshot”", "To the clipboard"],
          ["“Record 10”", "Seconds of video"],
          ["“Paste what I copied”", "From clipboard history"],
          ...(custom?.commands ?? []).map((c) => ["“" + c.say + "”", ""]),
        ].map(([say, what]) =>
          h("div", null, h("bdi", null, say), h("span", null, tr(what))),
        ),
      ),
      custom?.problem
        ? tip(
            tr("Could not read your custom commands: {problem}", {
              problem: custom.problem,
            }),
          )
        : tip(tr("These happen right away, without your AI.")),
      tip(
        tr("Add your own commands in {file}.", {
          file: custom?.file ?? "custom-commands.json",
        }),
      ),
    ];
  },
  instructions() {
    const area = h("textarea.area", {
      "aria-label": tr("Instructions"),
      placeholder: tr("For example: use metric units, and keep emails short."),
      maxlength: 3000,
      dir: "auto",
    });
    area.value = prefs.preferences;
    return [
      area,
      tip(
        tr("Sent to {service} with your requests. Don’t put passwords here.", {
          service: tr(serviceName(prefs.provider)),
        }),
      ),
      two(
        btn(
          "pri",
          tr("Save"),
          quietly(async () => {
            await set("preferences", area.value);
            go("more");
          }),
        ),
      ),
    ];
  },
  updates() {
    return [
      row("Paraglide " + prefs.version, prefs.updateProgress, ""),
      prefs.packaged &&
        toggles(
          tr(prefs.updatesItself ? "Update automatically" : "Check every day"),
          "",
          prefs.automaticUpdates,
          attempt((on) => set("automaticUpdates", on)),
        ),
      two(
        btn(
          "sec",
          tr("Check now"),
          quietly(() => sky.invoke("checkUpdates")),
        ),
      ),
    ];
  },
};
// Detailed Settings pages: models and the provider chain, theme,
// agent permissions, routines and memory, and phone setup. Secrets
// never reach this window: key and token rows show only whether one
// is set and where it comes from, masked.
const detail = () => prefs.detail || {};
const chainNames = {
  nvidia: "NVIDIA",
  ollama: "Ollama",
  openrouter: "OpenRouter",
};
const chainVariables = {
  nvidia: "NVIDIA_API_KEY",
  openrouter: "OPENROUTER_API_KEY",
};
// Detected is not tested: a key being present says nothing about
// whether the service accepts it. Only Test proves that, and the row
// says so until it has run.
const keyState = (id) => {
  const saved = prefs.credentials?.[id];
  if (id === "ollama") return tr("On {computer}, no key", { computer: here() });
  if (saved?.env)
    return tr("Detected in {variable} •••• · not tested yet", {
      variable: saved.env,
    });
  if (saved?.saved)
    return tr("Saved on {computer} •••• · not tested yet", {
      computer: here(),
    });
  return chainVariables[id]
    ? tr("No key detected · set {variable}", {
        variable: chainVariables[id],
      })
    : tr("No key set yet");
};
const moveChain = (id, step) => {
  const list = [...detail().providerChain];
  const at = list.indexOf(id);
  const to = at + step;
  if (at < 0 || to < 0 || to >= list.length) return;
  [list[at], list[to]] = [list[to], list[at]];
  return set("providerChain", list).then(() => go("modelsDetail"));
};
const miniBtn = (label, onclick, props) =>
  h("button.btn.sec.sm", { onclick, ...props }, label);
const fieldRow = (label, input, saveLabel, save) =>
  h(
    ".fieldrow",
    null,
    h("label.lab", null, label),
    h(".fieldline", null, input, btn("sec", saveLabel, quietly(save))),
  );
const textField = (value, placeholder, label, type = "text") => {
  const input = h("input.field.sm", {
    type,
    placeholder,
    "aria-label": label,
    autocomplete: "off",
    spellcheck: "false",
    dir: "auto",
  });
  input.value = value || "";
  input.oninput = () => input.setAttribute("data-dirty", "1");
  return input;
};

pages.modelsDetail = function () {
  const d = detail();
  const testStatus = h("div", null);
  const test = (id, button) =>
    quietly(async () => {
      button.disabled = true;
      button.textContent = tr("Testing…");
      try {
        const result = await sky.invoke("detail", "testConnection", {
          provider: id,
        });
        const name = chainNames[id] || serviceName(id);
        if (result?.tested === false) {
          // Nothing was probed (on-device model): never claim "Works".
          button.textContent = tr("Not tested");
          testStatus.replaceChildren(
            tip(
              tr("{name}: present on {computer}, not tested.", {
                name,
                computer: here(),
              }),
            ),
          );
        } else {
          button.textContent = tr("Works");
          testStatus.replaceChildren(
            tip(tr("{name}: tested, works.", { name })),
          );
        }
        refresh();
      } catch (error) {
        button.textContent = tr("Test");
        throw error;
      } finally {
        button.disabled = false;
      }
    })();
  const use = (id) => async () => {
    const model = prefs.models?.[id];
    if (!model) throw Error("Choose a model first.");
    if (await connect(id, model)) go("modelsDetail");
  };
  const fallback = textField(
    d.visionFallbackModel,
    tr("Automatic, if one is installed"),
    tr("Vision fallback model"),
  );
  return [
    h(".lab", null, tr("Provider chain")),
    ...d.providerChain.map((id, at) => {
      const name = chainNames[id] || serviceName(id);
      const active = prefs.provider === id;
      const label = active
        ? tr("Using {name}", { name })
        : tr("Use {name}", { name });
      const button = miniBtn(tr("Test"), () => test(id, button));
      return h(
        ".ln",
        null,
        h("button.st" + (active ? ".ok" : ""), {
          onclick: quietly(use(id)),
          title: label,
          "aria-label": label,
          "aria-pressed": String(active),
        }),
        words(
          `${at + 1}. ${name}`,
          `${modelName(prefs.models?.[id]) || prefs.models?.[id] || ""} · ${keyState(id)}`,
        ),
        h(
          "span.r",
          null,
          miniBtn(
            "↑",
            quietly(() => moveChain(id, -1)),
            {
              disabled: at === 0,
              "aria-label": tr("Move {name} earlier", { name: chainNames[id] }),
            },
          ),
          miniBtn(
            "↓",
            quietly(() => moveChain(id, 1)),
            {
              disabled: at === d.providerChain.length - 1,
              "aria-label": tr("Move {name} later", { name: chainNames[id] }),
            },
          ),
          button,
        ),
      );
    }),
    tip(
      tr(
        "The chain is your preference order. Paraglide never silently switches companies or sends a local screen to a cloud fallback.",
      ),
    ),
    testStatus,
    tip(
      tr(
        "NVIDIA and OpenRouter keys come from the environment only and are never saved. Other keys are encrypted in the system key store. Keys are never shown.",
      ),
    ),
    tip(
      tr(
        'Windows: setx NVIDIA_API_KEY "your-key" or setx OPENROUTER_API_KEY "your-key", then press Test — no restart needed. Detected only means a key is present; Test is what proves it works.',
      ),
    ),
    section(
      "switch",
      tr("Add or manage a provider"),
      tr("ChatGPT, local, API key or your own server"),
    ),
    section("ai", tr("Your AI"), aiLine()),
    h(".lab", null, tr("Vision")),
    toggles(
      tr("Vision fallback"),
      tr(
        "After a local timeout, retry once on a faster installed local model. Never in the cloud.",
      ),
      d.visionFallback,
      attempt((on) => set("visionFallback", on)),
    ),
    fieldRow(tr("Vision fallback model"), fallback, tr("Save"), async () => {
      await set("visionFallbackModel", fallback.value.trim());
      fallback.removeAttribute("data-dirty");
    }),
    h(".lab", null, tr("Timeout")),
    row(
      tr("Model timeout"),
      tr("Longest wait for one local vision step"),
      segments(
        tr("Model timeout"),
        [
          [60, "60s"],
          [120, "120s"],
          [300, "300s"],
          [600, "600s"],
        ],
        [60, 120, 300, 600].includes(d.modelTimeoutSec)
          ? d.modelTimeoutSec
          : 300,
        attempt((value) => set("modelTimeoutSec", value)),
      ),
    ),
  ];
};

pages.theme = function () {
  const d = detail();
  return [
    h(".lab", null, tr("Material")),
    choices(
      tr("Material"),
      [
        {
          value: "acrylic",
          title: tr("Acrylic"),
          detail: tr(
            "The strongest frosted glass, drawn inside Paraglide's curved shape.",
          ),
          badge: tr("Suggested"),
        },
        {
          value: "frosted",
          title: tr("Frosted"),
          detail: tr("Translucent tint and blur, drawn by Paraglide."),
        },
        {
          value: "solid",
          title: tr("Solid"),
          detail: tr("Opaque. Nothing shows through."),
        },
      ],
      d.themeMaterial,
      attempt((value) => set("themeMaterial", value)),
    ),
    h(".lab", null, tr("Appearance")),
    segments(
      tr("Appearance"),
      [
        ["dark", tr("Dark")],
        ["light", tr("Light")],
        ["system", tr("System")],
      ],
      d.appearance,
      attempt((value) => set("appearance", value)),
    ),
    h(".lab", null, tr("Accent")),
    choose(
      h(".swatches", { "aria-label": tr("Accent") }),
      (d.accents || []).map((accent) => ({
        value: accent.id,
        node: h("button.swatch", {
          "aria-label": tr(accent.id),
          "data-tip": tr(accent.id),
          style: `background:${accent.hex}`,
        }),
      })),
      d.themeAccent,
      attempt((value) => set("themeAccent", value)),
    ),
    tip(
      tr(
        "Reduce Transparency or Increase Contrast in the system still makes Paraglide solid.",
      ),
    ),
  ];
};

pages.delegation = function () {
  const d = detail();
  const tokenRow = (title, state) =>
    row(
      title,
      state?.set
        ? tr("Set in {variable} ••••", { variable: state.source })
        : tr("Not set. Set {variable} in the environment.", {
            variable: state?.source || "",
          }),
      tr(state?.set ? "On" : "Off"),
      state?.set ? "ok" : "",
    );
  return [
    tokenRow(tr("Dispatcher token"), d.delegation?.dispatcher),
    tokenRow(tr("Agent token"), d.delegation?.agent),
    tip(
      tr(
        "Tokens live in the environment only. Paraglide never shows, saves or logs them. To rotate one, change the environment value and restart.",
      ),
    ),
    tip(
      tr(
        "A paired planner can dispatch work, but dispatching is not approving: every batch still asks you here.",
      ),
    ),
  ];
};

pages.routines = function () {
  const box = h("div", null, tip(tr("Looking…")));
  const name = textField("", tr("morning-brief"), tr("Routine name"));
  const request = textField(
    "",
    tr("What should Paraglide do?"),
    tr("Routine request"),
  );
  const condition = textField(
    "",
    tr("Only if… (optional, e.g. my screen shows an error)"),
    tr("Condition"),
  );
  const time = textField("08:00", "08:00", tr("Daily at"), "time");
  const every = textField(
    "",
    tr("Or every N minutes"),
    tr("Or every N minutes"),
  );
  const memText = textField("", tr("A fact or preference"), tr("Memory entry"));
  const memSearch = textField("", tr("Search memory"), tr("Search memory"));
  let memKind = "facts";
  let clearArmed = false;
  // entriesOverride: search results ([kind, text] pairs) instead of all.
  const load = async (entriesOverride) => {
    const [{ routines }, { memory }] = await Promise.all([
      sky.invoke("detail", "routines"),
      sky.invoke("detail", "memory"),
    ]);
    const all = [
      ...memory.lessons.map((text) => ["lessons", text]),
      ...memory.facts.map((text) => ["facts", text]),
      ...memory.preferences.map((text) => ["preferences", text]),
    ];
    const entries = entriesOverride ?? all;
    const profile = [
      memory.profile?.name && tr("Name: {name}", { name: memory.profile.name }),
      memory.profile?.addressAs &&
        tr("Address as: {name}", { name: memory.profile.addressAs }),
    ].filter(Boolean);
    const clearButton = miniBtn(
      tr(clearArmed ? "Tap again to clear all memory" : "Clear all memory"),
      quietly(async () => {
        if (!clearArmed) {
          clearArmed = true;
          load(entriesOverride);
          return;
        }
        clearArmed = false;
        memSearch.value = "";
        await sky.invoke("detail", "memoryClear", {});
        load();
      }),
    );
    box.replaceChildren(
      h(".lab", null, tr("Routines")),
      ...(routines.length
        ? routines.flatMap((routine) => {
            const toggle = h(
              "button.ln",
              { role: "switch", "aria-checked": String(!!routine.enabled) },
              words(
                routine.name,
                `${
                  routine.condition
                    ? tr("If {test}: {request}", {
                        test: routine.condition,
                        request: routine.request,
                      })
                    : routine.request
                } · ${
                  routine.schedule.dailyAt
                    ? tr("Daily at {time}", { time: routine.schedule.dailyAt })
                    : tr("Every {count} minutes", {
                        count: routine.schedule.everyMinutes,
                      })
                }`,
              ),
              h("span.r", null, h("span.sw")),
            );
            toggle.onclick = quietly(async () => {
              await sky.invoke("detail", "routineEnabled", {
                name: routine.name,
                enabled: !routine.enabled,
              });
              load(entriesOverride);
            });
            // Close the loop: what the last real run did, right under the
            // routine's own line.
            const ran = routine.lastRunAt
              ? tip(
                  tr("Last run {when}", {
                    when: new Date(routine.lastRunAt).toLocaleString(),
                  }) +
                    (routine.lastResult
                      ? " · " +
                        (routine.lastResult.ok
                          ? routine.lastResult.text
                          : `${tr("Failed")}: ${routine.lastResult.text}`)
                      : ""),
                )
              : undefined;
            return [
              toggle,
              ...(ran ? [ran] : []),
              h(
                ".fieldline",
                null,
                miniBtn(
                  tr("Remove {name}", { name: routine.name }),
                  quietly(async () => {
                    await sky.invoke("detail", "routineRemove", {
                      name: routine.name,
                    });
                    load(entriesOverride);
                  }),
                ),
              ),
            ];
          })
        : [
            tip(
              tr(
                "No routines yet. A routine starts a request on time; gated steps still ask you.",
              ),
            ),
          ]),
      fieldRow(tr("New routine"), name, tr("Add"), async () => {
        const minutes = Number(every.value);
        await sky.invoke("detail", "routineAdd", {
          name: name.value,
          request: request.value,
          condition: condition.value,
          // An interval wins when the field is filled; the time field is the
          // daily schedule otherwise.
          schedule:
            every.value.trim() && Number.isInteger(minutes) && minutes >= 1
              ? { everyMinutes: minutes }
              : { dailyAt: time.value || "08:00" },
        });
        name.value = request.value = condition.value = every.value = "";
        name.removeAttribute("data-dirty");
        request.removeAttribute("data-dirty");
        condition.removeAttribute("data-dirty");
        every.removeAttribute("data-dirty");
        load(entriesOverride);
      }),
      request,
      h(".fieldline", null, condition),
      h(".fieldline", null, time),
      h(".fieldline", null, every),
      h(".lab", null, tr("Memory")),
      ...profile.map((line) => tip(line)),
      fieldRow(tr("Search memory"), memSearch, tr("Search"), async () => {
        const query = memSearch.value.trim();
        if (!query) return load();
        const { results } = await sky.invoke("detail", "memorySearch", {
          query,
          limit: 50,
        });
        load(results.map((hit) => [hit.kind, hit.text]));
      }),
      ...(entriesOverride
        ? [
            h(
              ".fieldline",
              null,
              miniBtn(
                tr("Show all memory"),
                quietly(async () => {
                  memSearch.value = "";
                  load();
                }),
              ),
            ),
          ]
        : []),
      ...(entries.length
        ? entries.map(([kind, text]) =>
            h(
              ".ln",
              null,
              words(
                text,
                tr(
                  kind === "facts"
                    ? "Fact"
                    : kind === "lessons"
                      ? "Lesson"
                      : "Preference",
                ),
              ),
              h(
                "span.r",
                null,
                miniBtn(
                  tr("Forget"),
                  quietly(async () => {
                    await sky.invoke("detail", "memoryRemove", { text });
                    load(entriesOverride?.filter(([, kept]) => kept !== text));
                  }),
                ),
              ),
            ),
          )
        : [
            tip(
              entriesOverride
                ? tr("Nothing in memory matches that.")
                : tr(
                    "Nothing remembered yet. A fresh copy knows nothing about anyone.",
                  ),
            ),
          ]),
      segments(
        tr("Memory kind"),
        [
          ["facts", tr("Fact")],
          ["preferences", tr("Preference")],
          ["lessons", tr("Lesson")],
        ],
        memKind,
        (value) => {
          memKind = value;
        },
      ),
      fieldRow(tr("Remember"), memText, tr("Add"), async () => {
        await sky.invoke("detail", "memoryAdd", {
          kind: memKind,
          text: memText.value,
        });
        memText.value = "";
        memText.removeAttribute("data-dirty");
        load();
      }),
      ...(all.length || profile.length
        ? [h(".fieldline", null, clearButton)]
        : []),
      tip(
        tr("Memory stays on {computer}. Secrets are refused, not stored.", {
          computer: here(),
        }),
      ),
      tip(
        tr(
          "Lessons are mistakes it learned from, recalled so it does not repeat them.",
        ),
      ),
      tip(
        tr(
          "Changes apply to the next request. A live session restarts itself so new memory is recalled.",
        ),
      ),
    );
    refresh();
  };
  load().catch((error) => box.replaceChildren(tip(tr(reason(error)), "warn")));
  return [box];
};

pages.phone = function () {
  const d = detail();
  const number = textField(
    "",
    d.phoneNumberMasked || tr("+1 555 010 2030"),
    tr("Phone number"),
    "tel",
  );
  const status = h("div", null);
  return [
    tip(
      tr(
        "Call Paraglide from your phone. Start free, with no card: a free Cartesia number first, Vapi only if you already use it.",
      ),
    ),
    h(".lab", null, tr("Provider")),
    choices(
      tr("Provider"),
      [
        {
          value: "cartesia",
          title: "Cartesia",
          detail: tr(
            "Free plan first. One free number a month; keep the number you have.",
          ),
          badge: tr("Suggested"),
        },
        {
          value: "vapi",
          title: "Vapi",
          detail: tr("Use it if you already have an account and number."),
        },
        {
          value: "none",
          title: tr("Not now"),
          detail: tr("No phone setup. Everything else still works."),
        },
      ],
      d.phoneProvider,
      attempt((value) => set("phoneProvider", value).then(() => go("phone"))),
    ),
    row(
      tr("Number"),
      d.phoneNumberMasked
        ? tr("Saved as {number}", { number: d.phoneNumberMasked })
        : tr("No number saved yet"),
      tr(d.phoneReady ? "Ready" : "Not set up"),
      d.phoneReady ? "ok" : "",
    ),
    fieldRow(tr("Your Paraglide number"), number, tr("Save"), async () => {
      await set("phoneNumber", number.value.trim());
      number.value = "";
      number.removeAttribute("data-dirty");
      go("phone");
    }),
    tip(
      tr(
        "If you already have a free number, keep it: deleting it can lose that month’s free allowance, and a second free number may not be offered. Paraglide never signs up, pays or deletes a number for you.",
      ),
    ),
    tip(
      tr(
        "Set the provider key in its environment variable, point the number at Paraglide’s voice agent, then save the number here. The key is never typed into Settings.",
      ),
    ),
    status,
    two(
      btn(
        "sec",
        tr("Test call"),
        quietly(async () => {
          const result = await sky.invoke("detail", "phoneTest");
          status.replaceChildren(
            tip(
              tr(
                result?.gated
                  ? "Test calls are gated for now, so nothing was dialed. Call the number yourself to check it answers."
                  : "That didn’t work",
              ),
              "warn",
            ),
          );
          refresh();
        }),
      ),
    ),
  ];
};

const titles = {
  ai: ["Your AI", "main"],
  models: ["More models", "ai"],
  switch: ["Switch AI", "ai"],
  voice: ["Voice", "main"],
  language: ["Language", "voice"],
  ask: ["Agent permissions", "main"],
  modelsDetail: ["Models", "main"],
  theme: ["Theme", "main"],
  delegation: ["Delegation tokens", "ask"],
  routines: ["Routines and memory", "main"],
  phone: ["Phone", "main"],
  access: ["Access", "main"],
  checks: ["Computer check", "access"],
  shortcut: ["Shortcut", "main"],
  more: ["More", "main"],
  commands: ["What you can say", "more"],
  instructions: ["Instructions", "more"],
  updates: ["Updates", "more"],
};

let recording;
function stopRecording(action = "cancel") {
  if (!recording) return;
  recording = null;
  window.removeEventListener("keydown", onShortcutKey, true);
  // Leaving the page resumes the old shortcut. A change registers its own.
  if (action === "cancel") sky.invoke("shortcut", "cancel").catch(fail);
}
// Electron's names for the keys. The physical key counts, so the shortcut
// stays the same on every keyboard layout.
function keyOf({ code }) {
  if (code === "Space") return "Space";
  if (/^Key[A-Z]$/.test(code)) return code.slice(3);
  if (/^Digit\d$/.test(code)) return code.slice(5);
  if (/^F\d{1,2}$/.test(code)) return code;
  return {
    ArrowUp: "Up",
    ArrowDown: "Down",
    ArrowLeft: "Left",
    ArrowRight: "Right",
    Enter: "Enter",
    Tab: "Tab",
  }[code];
}
function shortcutHint(retry = false) {
  if (prefs.platform !== "darwin")
    return tr("Use Ctrl or Alt with another key.");
  return retry
    ? tr("Hold Control, Option or Command and press another key with it.")
    : tr("Use Control, Option or Command with another key.");
}
async function onShortcutKey(event) {
  event.preventDefault();
  event.stopPropagation();
  if (event.code === "Escape") return go("shortcut");
  const key = keyOf(event);
  if (!key || event.repeat) return;
  const held = [
    event.metaKey && (prefs.platform === "darwin" ? "Command" : "Super"),
    event.ctrlKey && "Control",
    event.altKey && "Alt",
    event.shiftKey && "Shift",
  ].filter(Boolean);
  stopRecording("change");
  const result = await sky
    .invoke("shortcut", "change", [...held, key].join("+"))
    .catch(() => ({ error: "unsaved" }));
  if (!result?.error) return go("shortcut");
  const owner =
    result.owner === "input"
      ? tr("switching keyboards")
      : result.owner === "system" || !result.owner
        ? ""
        : result.owner;
  let warning;
  if (result.error === "unsuitable") warning = shortcutHint(true);
  else if (result.error === "unsaved") warning = tr("That didn’t work");
  else
    warning = owner
      ? tr("{app} already uses this one. Pick another.", { app: owner })
      : tr("Another app already uses this one. Pick another.");
  draw1(
    "Shortcut",
    "shortcut",
    caps(result.keys || []),
    tip(warning, "warn"),
    two(
      btn(
        "sec",
        prefs.shortcutKeys.length
          ? tr("Keep {keys}", { keys: prefs.shortcutKeys.join(" ") })
          : tr("Cancel"),
        () => go("shortcut"),
      ),
      btn("pri", tr("Try again"), () => recordShortcut()),
    ),
  );
}
async function recordShortcut() {
  if (recording) return;
  const request = (recording = sky.invoke("shortcut", "record"));
  try {
    await request;
  } catch (error) {
    if (recording !== request) return;
    recording = null;
    return fail(error);
  }
  // Back or Close may already have cancelled this particular recording.
  if (recording !== request) return;
  const box = caps([], "rec");
  box.append(tr("Press the keys you want"));
  draw1(
    "Shortcut",
    "shortcut",
    box,
    tip(shortcutHint()),
    two(btn("sec", tr("Cancel"), () => go("shortcut"))),
  );
  window.addEventListener("keydown", onShortcutKey, true);
}

// Draw a page under its title. The main page keeps the bar on top instead.
function draw1(title, back, ...nodes) {
  const main = !title;
  panel.classList.toggle("paged", !main);
  $("settings").replaceChildren(
    ...(main
      ? []
      : [
          h(
            ".head",
            null,
            round("", tr("Back"), "back", () => go(back)),
            h(
              "span",
              { role: "heading", "aria-level": "1", tabindex: "-1" },
              tr(title),
            ),
            round("", tr("Close"), "close", closeSettings),
          ),
        ]),
    ...nodes.flat().filter(Boolean),
  );
}
const positions = new Map();
function go(next) {
  navigation++;
  checkError = false;
  stopRecording();
  const settings = $("settings");
  const from = page;
  const [title, back] = titles[next] || [];
  if (back === from) positions.set(from, settings.scrollTop);
  page = next;
  draw1(title, back, pages[next]());
  // Fit the page with or without the command bar before scrollTop is clamped.
  refresh();
  const opener = settings.querySelector(`[data-page="${from}"]`);
  if (opener) {
    opener.focus({ preventScroll: true });
    // scrollIntoView can move the whole document while the native window
    // is growing. Only scroll Settings, keeping the row in the visible area.
    const view = settings.getBoundingClientRect();
    const row = opener.getBoundingClientRect();
    const first = Math.ceil(settings.scrollTop + row.bottom - view.bottom);
    const last = Math.floor(settings.scrollTop + row.top - view.top);
    const saved = positions.get(next) ?? 0;
    settings.scrollTop = Math.min(last, Math.max(first, saved));
    return;
  }
  settings.scrollTop = 0;
  // Start at the search field or the title, so Tab reaches the controls next.
  if (next !== "main")
    settings.querySelector("input.find, [role=heading]").focus();
}
function openSettings(next = "main") {
  if (prefs?.wayland) return;
  closeSheet();
  positions.clear();
  page = "";
  $("settings").hidden = false;
  go(Object.hasOwn(pages, next) ? next : "main");
}
function closeSettings() {
  navigation++;
  checkResults = [];
  stopRecording();
  $("settings").hidden = true;
  $("settings").replaceChildren();
  panel.classList.remove("paged");
  page = "";
  refresh();
  input.focus();
}
function settingsBack() {
  const back = titles[page]?.[1];
  if (back) go(back);
  else closeSettings();
}
// Draw the open page again when something changed, but keep the place, what
// is being typed and the focused control.
function applyTheme() {
  const d = prefs.detail || {};
  const light =
    d.appearance === "light" ||
    (d.appearance === "system" &&
      window.matchMedia?.("(prefers-color-scheme: light)").matches);
  document.documentElement.classList.toggle("light", !!light);
  document.documentElement.classList.toggle(
    "solid",
    d.themeMaterial === "solid",
  );
  document.documentElement.classList.toggle(
    "frosted",
    d.themeMaterial === "frosted",
  );
  if (d.accentHex)
    document.documentElement.style.setProperty("--color-accent", d.accentHex);
}
function applyPrefs(next) {
  prefs = next;
  input.lang = prefs.language === "auto" ? "" : prefs.language;
  applyTheme();
  refresh();
  if (
    !page ||
    recording ||
    [
      "instructions",
      "models",
      "language",
      "modelsDetail",
      "theme",
      "voice",
      "routines",
      "phone",
    ].includes(page)
  )
    return;
  const top = $("settings").scrollTop;
  const list = () => [...$("settings").querySelectorAll("button, input")];
  const at = list().indexOf(document.activeElement);
  const [title, back] = titles[page] || [];
  draw1(title, back, pages[page]());
  $("settings").scrollTop = top;
  list()[at]?.focus({ preventScroll: true });
}

$("gear").onclick = () =>
  $("settings").hidden ? openSettings() : closeSettings();
// Clicking anywhere else closes Settings, in the bar or in another app. Not
// while that would lose something: text that isn't saved, keys being recorded
// or a permission people are turning on in the system's own settings.
function leaveSettings() {
  if (
    $("settings").hidden ||
    recording ||
    (checking && ["access", "checks"].includes(page))
  )
    return;
  const area = $("settings").querySelector("textarea");
  if (area && area.value !== prefs.preferences) return;
  if ($("settings").querySelector("[data-dirty]")) return;
  if (page === "access" && accessRows().some((r) => r.off)) return;
  closeSettings();
}
window.addEventListener("blur", leaveSettings);
panel.addEventListener("pointerdown", ({ target }) => {
  if (!$("settings").contains(target) && !$("gear").contains(target))
    leaveSettings();
});
sky
  .invoke("settings")
  .then(async (saved) => {
    setPlatform(saved.platform);
    setUiLanguage(saved.locale);
    applyPrefs(saved);
    // A login launch stays quiet: no microphone, screen or ChatGPT process
    // until the bar is opened and the person asks.
    if (
      !saved.wayland &&
      !saved.startedAtLogin &&
      saved.onboarded &&
      !saved.autoListen &&
      saved.provider === "chatgpt"
    )
      sky.send("warm");
    settled = true;
    offer();
    await listenOnOpen();
  })
  .catch(fail);
