// The chat window: the bar's conversation, in a window that stays open.
// Requests travel the same "command" channel as the bar, so memory, tools
// and desktop control work here exactly as they do when typed.

const turns = document.getElementById("turns");
const prompt = document.getElementById("prompt");
const ask = document.getElementById("ask");

let busyNow = false;
let indicator = null;
let streaming = null;

function down() {
  turns.scrollTop = turns.scrollHeight;
}
function add(text, who) {
  const node = h("p.turn." + who, { dir: "auto" }, text);
  turns.append(node);
  down();
  return node;
}
function setIndicator(text) {
  indicator?.remove();
  indicator = null;
  if (text) indicator = h("p.indicator", { dir: "auto" }, text);
  else if (busyNow)
    indicator = h(
      "p.indicator",
      { "aria-hidden": "true" },
      h("i.dot"),
      h("i.dot"),
      h("i.dot"),
    );
  if (indicator) {
    turns.append(indicator);
    down();
  }
}

sky.on("chatHistory", (history) => {
  turns.replaceChildren();
  streaming = null;
  // The file on disk is a trust boundary: render only well-formed turns.
  for (const turn of Array.isArray(history) ? history : [])
    if (turn && typeof turn.content === "string" && turn.content.trim())
      add(turn.content, turn.role === "user" ? "user" : "bot");
  down();
});

sky.on("ui", (name, data) => {
  if (name === "busy") {
    busyNow = Boolean(data);
    return setIndicator();
  }
  if (name === "status") return setIndicator(String(data ?? ""));
  if (name === "answering") {
    streaming ??= add("", "bot");
    return (streaming.textContent = String(data ?? ""));
  }
  if (name !== "end") return;
  busyNow = false;
  setIndicator();
  if (!data || typeof data !== "object") return;
  const text =
    data.kind === "notice"
      ? [data.notice?.title, data.notice?.text].filter(Boolean).join("\n")
      : data.text;
  if (typeof text !== "string" || !text.trim()) {
    streaming?.remove();
    streaming = null;
    return;
  }
  if (streaming) {
    streaming.textContent = text;
    if (data.kind === "notice") add(text, "bot");
    return down();
  }
  add(text, "bot");
  down();
});

ask.addEventListener("submit", (event) => {
  event.preventDefault();
  const text = prompt.value.trim();
  if (!text) return;
  prompt.value = "";
  // A fresh question gets a fresh bubble; a stale stream must not fill it.
  streaming = null;
  add(text, "user");
  busyNow = true;
  setIndicator();
  sky.send("command", text);
});

document.getElementById("top").append(
  round("", tr("New chat"), "chat", () => {
    sky.send("chatClear");
    turns.replaceChildren();
    streaming = null;
    busyNow = false;
    setIndicator();
  }),
);
ask.append(round("", tr("Send"), "send", null, { type: "submit" }));

sky
  .invoke("settings")
  .then((prefs) => {
    setPlatform(prefs.platform);
    setUiLanguage(prefs.locale);
  })
  .catch(() => {});
