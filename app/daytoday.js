// Day-to-day requests that must not depend on a vision model guessing
// clicks: open a named app, save an exact note or email draft, organise
// named files, save a weather summary, create a routine, switch the
// Windows app mode. Each intent is parsed only from the person's own
// words, executed with a local tool, and reported done only after its
// postcondition was read back (file contents, moved files, routine
// record, registry value, running/front app). Anything that does not
// parse cleanly returns null and falls through to the model, and any
// verification failure throws an honest error instead of "Done".
const fs = require("node:fs");
const path = require("node:path");
const { saveFile } = require("./save-file");

const clean = (text) =>
  String(text ?? "")
    .replace(/\s+/g, " ")
    .trim();

// App names a person uses -> canonical program name (app/commands.js)
// and the executable(s) that prove it opened on Windows.
const APPS = {
  "microsoft paint": ["paint", ["mspaint.exe"]],
  paint: ["paint", ["mspaint.exe"]],
  notepad: ["notepad", ["notepad.exe"]],
  "windows notepad": ["notepad", ["notepad.exe"]],
  calculator: ["calculator", ["calculatorapp.exe", "calc.exe"]],
  "microsoft edge": ["edge", ["msedge.exe"]],
  edge: ["edge", ["msedge.exe"]],
  "google chrome": ["chrome", ["chrome.exe"]],
  chrome: ["chrome", ["chrome.exe"]],
  "file explorer": ["files", ["explorer.exe"]],
  explorer: ["files", ["explorer.exe"]],
  settings: ["settings", ["systemsettings.exe"]],
  "windows settings": ["settings", ["systemsettings.exe"]],
  "microsoft word": ["word", ["winword.exe"]],
  word: ["word", ["winword.exe"]],
  "microsoft excel": ["excel", ["excel.exe"]],
  excel: ["excel", ["excel.exe"]],
  "visual studio code": ["vscode", ["code.exe"]],
  "vs code": ["vscode", ["code.exe"]],
  spotify: ["spotify", ["spotify.exe"]],
  teams: ["teams", ["ms-teams.exe", "teams.exe"]],
  "microsoft teams": ["teams", ["ms-teams.exe", "teams.exe"]],
  whatsapp: ["whatsapp", ["whatsapp.exe"]],
  calendar: ["calendar", ["outlook.exe", "hxcalendarappimm.exe"]],
  mail: ["mail", ["outlook.exe", "hxoutlook.exe"]],
  camera: ["camera", ["windowscamera.exe"]],
};
const appNames = Object.keys(APPS).sort((a, b) => b.length - a.length);

// Trailing words that add no new action ("wait until it is visible,
// then stop", "do not draw or save anything else").
const harmlessTail =
  /^(?:[.!]\s*)?(?:(?:wait\b[^.]*|then stop|stop|leave it (?:open|visible)\b[^.]*|do not\b[^.]*|don't\b[^.]*|nothing else)[.!]?\s*)*$/i;

// Opening a named site is an everyday request that must not depend on
// a vision model (or dry run) either: a known site name, or an explicit
// domain/URL the person typed, opens in the browser and is confirmed by
// the browser coming to the front. Anything vaguer falls through.
const SITES = {
  "khan academy": ["Khan Academy", "https://www.khanacademy.org"],
  khanacademy: ["Khan Academy", "https://www.khanacademy.org"],
  youtube: ["YouTube", "https://www.youtube.com"],
  google: ["Google", "https://www.google.com"],
  wikipedia: ["Wikipedia", "https://www.wikipedia.org"],
  github: ["GitHub", "https://github.com"],
};
function parseSite(text) {
  const flat = clean(text);
  const named = new RegExp(
    "^open (?:up )?(?:the )?(" +
      Object.keys(SITES).join("|") +
      ")(?: website| site)?\\b(.*)$",
    "i",
  ).exec(flat);
  if (named && harmlessTail.test(named[2].trim())) {
    const [label, url] = SITES[named[1].toLowerCase()];
    return { kind: "site", label, url };
  }
  const domain =
    /^open (?:up )?(?:the )?(https:\/\/[a-z0-9.-]+\.[a-z]{2,}(?:\/[^\s]*)?|[a-z0-9-]+(?:\.[a-z0-9-]+)*\.[a-z]{2,})(?: website| site)?\b(.*)$/i.exec(
      flat,
    );
  if (!domain || !harmlessTail.test(domain[2].trim())) return null;
  const url = domain[1].startsWith("http")
    ? domain[1]
    : "https://" + domain[1].toLowerCase();
  return { kind: "site", label: url.replace(/^https:\/\//, ""), url };
}

function parseOpen(text) {
  const viaSearch =
    /^press the windows key,? type (.+?),? and press enter to open (?:microsoft )?([a-z ]+?)(?:[.!]\s*.*)?$/i.exec(
      clean(text),
    );
  const direct = new RegExp(
    "^open (?:up )?(?:the |my )?(" +
      appNames.map((name) => name.replace(/ /g, "\\s+")).join("|") +
      ")(?: app)?\\b(.*)$",
    "i",
  ).exec(clean(text));
  const named = viaSearch
    ? clean(viaSearch[2]).split(".")[0].trim().toLowerCase()
    : direct?.[1]?.toLowerCase();
  if (!named) return null;
  const entry =
    APPS[named] ||
    APPS["microsoft " + named] ||
    APPS[clean(viaSearch?.[1]).toLowerCase()];
  if (!entry) return null;
  if (direct && !harmlessTail.test(direct[2].trim())) return null;
  return { kind: "open", app: entry[0], label: named, exes: entry[1] };
}

const FILE = "([A-Za-z0-9][A-Za-z0-9._-]*\\.(?:txt|md))";
const PLACE = "(desktop|documents|downloads)";

function parseEmailDraft(text) {
  if (!/email draft|draft.*email|type exactly:\s*to:/i.test(text)) return null;
  const save = new RegExp("save it as " + FILE + " on the " + PLACE, "i").exec(
    text,
  );
  const to = /to:\s*([A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,})/i.exec(
    text,
  );
  const subject = /subject:\s*(.+?)(?=\s*(?:,?\s*body:|\n|$))/i.exec(text);
  const body =
    /body:\s*([\s\S]+?)(?=\s*(?:save it as|do not send|it must not be sent|then save|$))/i.exec(
      text,
    );
  if (!save || !to || !subject || !body) return null;
  const content =
    `To: ${to[1]}\r\nSubject: ${clean(subject[1]).replace(/,$/, "")}\r\n\r\n` +
    `${clean(body[1]).replace(/\.$/, ".")}\r\n`;
  return {
    kind: "saveText",
    label: "email draft",
    file: save[1],
    place: save[2].toLowerCase(),
    content,
    mustContain: [to[1], clean(subject[1]).replace(/,$/, "")],
    note: "Nothing was sent.",
  };
}

function parseNote(text) {
  const exact = new RegExp(
    "type exactly:\\s*([\\s\\S]+?)\\s*(?:then\\s+)?save it as " +
      FILE +
      " on the " +
      PLACE,
    "i",
  ).exec(text);
  if (exact)
    return {
      kind: "saveText",
      label: "note",
      file: exact[2],
      place: exact[3].toLowerCase(),
      content: exact[1].trim() + "\r\n",
      mustContain: [exact[1].trim()],
    };
  const saying = new RegExp(
    'save (?:a )?(?:note|reminder)(?: saying| that says)?\\s+"?(.+?)"? as ' +
      FILE +
      " on the " +
      PLACE,
    "i",
  ).exec(clean(text));
  if (saying)
    return {
      kind: "saveText",
      label: "note",
      file: saying[2],
      place: saying[3].toLowerCase(),
      content: saying[1].trim() + "\r\n",
      mustContain: [saying[1].trim()],
    };
  return null;
}

function parseOrganize(text) {
  const flat = clean(text);
  if (!/\bmove\b/i.test(flat) || !/\bfolder\b/i.test(flat)) return null;
  const folder =
    /(?:folder|test folder)\s+([A-Za-z0-9][A-Za-z0-9 _-]*?)\s+on the desktop/i.exec(
      flat,
    ) ||
    /([A-Za-z0-9][A-Za-z0-9_-]*)\s+(?:folder\s+)?on the desktop/i.exec(flat) ||
    /to the ([A-Za-z0-9][A-Za-z0-9 _-]*?) folder on the desktop/i.exec(flat);
  const sub =
    /(?:subfolder|new folder|folder) named ([A-Za-z0-9][A-Za-z0-9 _-]*?)(?: inside| into|,|\.|$)/i.exec(
      flat,
    );
  const move =
    /move (.+?) into (?:the )?([A-Za-z0-9][A-Za-z0-9 _-]*?)(?: folder)?(?:\.|,| and | leave| also|$)/i.exec(
      flat,
    );
  if (!folder || !sub || !move) return null;
  const files = [
    ...move[1].matchAll(/[A-Za-z0-9][A-Za-z0-9._-]*\.[A-Za-z0-9]+/g),
  ].map((match) => match[0]);
  if (!files.length) return null;
  const search = /which file mentions ([A-Za-z0-9-]+)/i.exec(flat);
  return {
    kind: "organize",
    folder: clean(folder[1]),
    subfolder: clean(sub[1]),
    files,
    search: search?.[1] || null,
  };
}

function parseWeather(text) {
  const flat = clean(text);
  if (!/weather/i.test(flat) || !/tomorrow/i.test(flat)) return null;
  const save = new RegExp("save it as " + FILE + " on the " + PLACE, "i").exec(
    flat,
  );
  if (!save) return null;
  const place =
    /(?:for the|search for|weather in|weather for)\s+([A-Za-z][A-Za-z .'-]*?(?:,\s*[A-Za-z .'-]+)?)\s+weather tomorrow/i.exec(
      flat,
    ) ||
    /([A-Za-z][A-Za-z .'-]*?(?:,\s*[A-Za-z .'-]+)?)\s+weather tomorrow/i.exec(
      flat,
    ) ||
    /weather (?:in|for)\s+([A-Za-z][A-Za-z .'-]*?(?:,\s*[A-Za-z .'-]+)?)\s+tomorrow/i.exec(
      flat,
    );
  if (!place) return null;
  return {
    kind: "weather",
    place: clean(place[1]).replace(/^the /i, ""),
    file: save[1],
    placeFolder: save[2].toLowerCase(),
  };
}

// Schedule phrases a routine can repeat on: "every half hour", "every
// 30 minutes", "daily at 09:00", "every morning (at 7)". A bare
// "daily" with no time is deliberately NOT a match, so "My daily
// standup is at 9" falls through to the model instead of being
// hijacked. The 1-10080 minute bound mirrors validateSchedule.
const SCHEDULE_MAX_MINUTES = 10080;
const DAY_PARTS = {
  morning: "08:00",
  afternoon: "13:00",
  evening: "18:00",
  night: "21:00",
};

function clockTime(hourText, minuteText, meridiem) {
  let hour = Number(hourText);
  const minute = minuteText ? Number(minuteText) : 0;
  if (minute > 59) return null;
  if (/^p/i.test(meridiem ?? "") && hour < 12) hour += 12;
  if (/^a/i.test(meridiem ?? "") && hour === 12) hour = 0;
  if (hour > 23) return null;
  return String(hour).padStart(2, "0") + ":" + String(minute).padStart(2, "0");
}

function routineSchedule(text) {
  const every =
    /\bevery (?:half hour|thirty minutes|an? hour|one hour)\b/i.exec(text) ||
    /\bevery (\d{1,5}) (minutes?|hours?)\b/i.exec(text);
  if (every) {
    const phrase = every[0].toLowerCase();
    let minutes;
    if (phrase.includes("half hour") || phrase.includes("thirty minutes"))
      minutes = 30;
    else if (phrase.includes("hour")) minutes = 60;
    else {
      minutes = Number(every[1]) * (/hour/.test(every[2]) ? 60 : 1);
      if (!(minutes >= 1 && minutes <= SCHEDULE_MAX_MINUTES)) return null;
    }
    return { match: every[0], schedule: { everyMinutes: minutes } };
  }
  const dailyAt =
    /\b(?:daily|every day) at (\d{1,2})(?::(\d{2}))?\s*(a\.?m\.?|p\.?m\.?)?\b/i.exec(
      text,
    );
  if (dailyAt) {
    const time = clockTime(dailyAt[1], dailyAt[2], dailyAt[3]);
    return time ? { match: dailyAt[0], schedule: { dailyAt: time } } : null;
  }
  const part =
    /\b(?:every|each) (morning|afternoon|evening|night)(?: at (\d{1,2})(?::(\d{2}))?\s*(a\.?m\.?|p\.?m\.?)?)?\b/i.exec(
      text,
    );
  if (part) {
    const time = part[2]
      ? clockTime(part[2], part[3], part[4])
      : DAY_PARTS[part[1].toLowerCase()];
    return time ? { match: part[0], schedule: { dailyAt: time } } : null;
  }
  return null;
}

function routineName(text) {
  const words = clean(text)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .split(" ")
    .filter(Boolean);
  const name = words.slice(0, 2).join("-");
  return /^[a-z][a-z0-9-]{0,47}$/.test(name) ? name : "routine";
}

const scheduleText = (schedule) =>
  schedule?.everyMinutes
    ? `every ${schedule.everyMinutes} minutes`
    : `daily at ${schedule?.dailyAt ?? "?"}`;

function parseRoutine(text) {
  const flat = clean(text);
  if (!/routine/i.test(flat)) return null;
  const name =
    /routine named ([a-z0-9][a-z0-9-]*)/i.exec(flat) ||
    /\bname[: ]+([a-z0-9][a-z0-9-]*)/i.exec(flat);
  const scheduled =
    routineSchedule(flat) ||
    (() => {
      const bare = /\b(\d{1,2}):(\d{2})\b/.exec(flat);
      if (!bare) return null;
      const time = clockTime(bare[1], bare[2]);
      return time ? { match: bare[0], schedule: { dailyAt: time } } : null;
    })();
  const request =
    /(?:with the request|request)[: ]\s*(.+?)(?=\s*(?:,?\s*time\s+\d|use paraglide|\.|$))/i.exec(
      flat,
    ) ||
    /request\s+(.+?)(?=,\s*time|\s+time\s+\d|$)/i.exec(flat) ||
    (() => {
      // "Create a routine named X that checks my email every morning"
      // carries its request in the trailing "that ..." clause. Only a
      // clause of at least two words is a request; "that runs daily"
      // is schedule wording, not a request.
      const that =
        /\bthat\s+(.+?)(?=\s*(?:,?\s*(?:daily|time)\b|\bevery\b|use paraglide|\.|$))/i.exec(
          flat,
        );
      return that && clean(that[1]).split(" ").length >= 2 ? that : null;
    })();
  if (!name || !scheduled || !request) return null;
  return {
    kind: "routine",
    name: name[1].toLowerCase(),
    request: clean(request[1]).replace(/[.,]$/, ""),
    schedule: scheduled.schedule,
  };
}

// The conversational front door: "check my screen every half hour and
// tell me if there's an error" parses into a proposal the person can
// accept with "save it" (main.js asks, they answer). Questions go to
// the model, and explicit "create a routine ..." wording belongs to
// parseRoutine, so both are skipped here.
function parseNaturalRoutine(text) {
  const flat = clean(text);
  if (flat.endsWith("?")) return null;
  if (/\broutine/i.test(flat)) return null;
  const scheduled = routineSchedule(flat);
  if (!scheduled) return null;
  const rest = flat.replace(scheduled.match, " ");
  const gate = /\b(?:only\s+)?(?:if|when)\s+([^,;.]+)\s*$/i.exec(rest);
  let request = gate ? rest.slice(0, gate.index) : rest;
  request = clean(request)
    .replace(/^(?:and|then)\s+/i, "")
    .replace(/[.,!\s]+$/, "");
  if (request.length < 3) return null;
  return {
    kind: "routine",
    proposal: true,
    name: routineName(request),
    request,
    schedule: scheduled.schedule,
    ...(gate ? { condition: clean(gate[1]) } : {}),
  };
}

function parseTheme(text) {
  const flat = clean(text);
  if (!/personalization|colors|app mode|choose your mode/i.test(flat))
    return null;
  if (!/\b(dark|light)\b/i.test(flat)) return null;
  // "from Light to Dark, then back to Light" -> [dark, light];
  // "dropdown that says Light and select Dark" -> [dark].
  const sequence = [];
  const back = /back to (dark|light)/i.exec(flat);
  const select = /select (dark|light)/i.exec(flat);
  const to = /to (dark|light)\b/i.exec(flat);
  if (back && to && to[1].toLowerCase() !== back[1].toLowerCase())
    sequence.push(to[1].toLowerCase(), back[1].toLowerCase());
  else if (select) sequence.push(select[1].toLowerCase());
  else if (to) sequence.push(to[1].toLowerCase());
  else return null;
  return { kind: "theme", sequence };
}

const credentialField =
  /password|passcode|one[- ]?time|otp|verification code|card number|cvv|cvc|pin\b/i;
function parseLocalForm(text) {
  const flat = clean(text);
  const open =
    /open the local file ([A-Za-z0-9][A-Za-z0-9._-]*\.html) from the (desktop|documents|downloads)/i.exec(
      flat,
    );
  if (!open || !/fill the form/i.test(flat)) return null;
  // Only a no-submit form is filled automatically. A request that
  // wants submission falls through to the reviewed model path.
  if (
    !/do not (?:click )?submit|don't submit|never submit|without submitting/i.test(
      flat,
    )
  )
    return null;
  const after = flat.slice(flat.toLowerCase().indexOf("fill the form"));
  const fields = [];
  for (const match of after.matchAll(
    /([A-Za-z][A-Za-z ]*?) = ([^,]+?)(?=, [A-Za-z][A-Za-z ]*? = |\. do not|\. leave|$)/gi,
  )) {
    const name = clean(match[1]).replace(/^fill the form:?\s*/i, "");
    let value = match[2].trim();
    // The sentence full stop after the last value is part of it when
    // the request wrote it that way ("Message = ... test. Do NOT...").
    if (!value.endsWith(".") && flat.includes(value + ". Do")) value += ".";
    if (!name || !value || credentialField.test(name)) return null;
    fields.push({ name, value });
  }
  if (!fields.length || fields.length > 12) return null;
  return {
    kind: "localForm",
    file: open[1],
    place: open[2].toLowerCase(),
    fields,
  };
}

// opts.skipRoutine re-runs a request that was just proposed as a
// routine and declined: both routine parsers step aside so the
// original input executes once instead of proposing itself again.
function parseDayToday(input, opts) {
  const text = String(input ?? "");
  if (!text.trim() || text.length > 4000) return null;
  return (
    parseLocalForm(text) ||
    parseTheme(text) ||
    (opts?.skipRoutine ? null : parseRoutine(text)) ||
    (opts?.skipRoutine ? null : parseNaturalRoutine(text)) ||
    parseEmailDraft(text) ||
    parseWeather(text) ||
    parseOrganize(text) ||
    parseNote(text) ||
    parseSite(text) ||
    parseOpen(text)
  );
}

function describe(intent) {
  switch (intent.kind) {
    case "open":
      return `open ${intent.label} and confirm it is in front`;
    case "site":
      return `open ${intent.label} (${intent.url}) in the browser and confirm it is in front`;
    case "saveText":
      return `save the exact ${intent.label} as ${intent.file} on the ${intent.place} and read it back`;
    case "organize":
      return `create ${intent.subfolder} in ${intent.folder}, move ${intent.files.join(", ")} into it, and verify every file`;
    case "weather":
      return `look up tomorrow's weather in ${intent.place}, save the summary as ${intent.file}, and read it back`;
    case "routine":
      return intent.proposal
        ? `save the request "${intent.request}" as the routine ${intent.name} (${scheduleText(intent.schedule)})`
        : `create the routine ${intent.name} for ${scheduleText(intent.schedule)} and verify it is saved`;
    case "localForm":
      return `open ${intent.file} in Edge, fill ${intent.fields
        .map((field) => field.name)
        .join(", ")} exactly, verify each value, and do not submit`;
    case "theme":
      return `switch the Windows app mode to ${intent.sequence.join(", then ")} and verify each change`;
    default:
      return intent.kind;
  }
}

const safeName = (name) =>
  /^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(name) && !name.includes("..");

async function writeVerified(file, content, mustContain = []) {
  if (fs.existsSync(file)) {
    const existing = fs.readFileSync(file, "utf8");
    if (existing === content) return file;
    throw Error(
      `${path.basename(file)} already exists with different contents, so nothing was overwritten.`,
    );
  }
  saveFile(file, content);
  const readBack = fs.readFileSync(file, "utf8");
  if (readBack !== content)
    throw Error(
      `Saved ${path.basename(file)} but could not verify its contents.`,
    );
  for (const needle of mustContain)
    if (!readBack.includes(needle))
      throw Error(
        `Saved ${path.basename(file)} but "${needle}" is missing from it.`,
      );
  return file;
}

const weatherWords = (code) =>
  ({
    0: "clear skies",
    1: "mostly clear skies",
    2: "partly cloudy skies",
    3: "overcast skies",
    45: "fog",
    48: "fog",
    51: "light drizzle",
    53: "drizzle",
    55: "drizzle",
    61: "light rain",
    63: "rain",
    65: "heavy rain",
    71: "light snow",
    73: "snow",
    75: "heavy snow",
    80: "light showers",
    81: "showers",
    82: "heavy showers",
    95: "thunderstorms",
    96: "thunderstorms",
    99: "thunderstorms",
  })[code] || "mixed conditions";

// deps: { folders: {desktop, documents, downloads}, openApp, frontApp,
//   processRunning, showTextFile, showFolder, openUrl, fetchJson,
//   routines, showRoutines, openColors, setTheme, delay, signal }
async function runDayToday(intent, deps) {
  const delay = deps.delay || ((ms) => new Promise((r) => setTimeout(r, ms)));
  deps.signal?.throwIfAborted();
  switch (intent.kind) {
    case "open": {
      const wasRunning = deps.processRunning
        ? await deps.processRunning(intent.exes).catch(() => false)
        : false;
      await deps.openApp(intent.app);
      // Postcondition: the app is in front, or (when it was not already
      // running) its process now exists. Never claim an open we did
      // not observe.
      for (let i = 0; i < 30; i++) {
        deps.signal?.throwIfAborted();
        const front = deps.frontApp?.()?.id?.toLowerCase();
        if (front && intent.exes.includes(front))
          return { message: `Done — ${intent.label} is open.` };
        if (!wasRunning && deps.processRunning && i > 2) {
          if (await deps.processRunning(intent.exes).catch(() => false))
            return { message: `Done — ${intent.label} is open.` };
        }
        await delay(250);
      }
      throw Error(
        `Opened ${intent.label}, but could not confirm its window appeared. Check the screen.`,
      );
    }
    case "site": {
      await deps.openUrl(intent.url);
      for (let i = 0; i < 30; i++) {
        deps.signal?.throwIfAborted();
        const front = deps.frontApp?.()?.id?.toLowerCase();
        if (
          front &&
          ["msedge.exe", "chrome.exe", "firefox.exe"].includes(front)
        )
          return { message: `Done — ${intent.label} is open in the browser.` };
        await delay(250);
      }
      throw Error(
        `Opened ${intent.label}, but could not confirm the browser came to the front. Check the screen.`,
      );
    }
    case "saveText": {
      const folder = deps.folders[intent.place];
      if (!folder || !safeName(intent.file))
        throw Error("That file name or place is not one Paraglide can use.");
      const file = path.join(folder, intent.file);
      await writeVerified(file, intent.content, intent.mustContain);
      await deps.showTextFile?.(file).catch(() => {});
      return {
        message:
          `Done — saved ${intent.file} on the ${intent.place} and verified its exact contents.` +
          (intent.note ? " " + intent.note : ""),
      };
    }
    case "organize": {
      if (
        !safeName(intent.folder.replace(/ /g, "-")) ||
        !safeName(intent.subfolder.replace(/ /g, "-"))
      )
        throw Error("That folder name is not one Paraglide can use.");
      const base = path.join(deps.folders.desktop, intent.folder);
      if (!fs.existsSync(base) || !fs.statSync(base).isDirectory())
        throw Error(
          `I could not find the ${intent.folder} folder on the Desktop, so nothing was moved.`,
        );
      const sub = path.join(base, intent.subfolder);
      // Read first: the answer about contents comes from the files
      // themselves, never from the model.
      let answer = "";
      if (intent.search) {
        const hits = [];
        for (const name of fs.readdirSync(base)) {
          const file = path.join(base, name);
          if (!fs.statSync(file).isFile() || !/\.(txt|md)$/i.test(name))
            continue;
          if (
            fs
              .readFileSync(file, "utf8")
              .toLowerCase()
              .includes(intent.search.toLowerCase())
          )
            hits.push(name);
        }
        answer = hits.length
          ? ` ${hits.join(", ")} mentions ${intent.search}.`
          : ` No file there mentions ${intent.search}.`;
      }
      const othersBefore = fs
        .readdirSync(base)
        .filter(
          (name) => !intent.files.includes(name) && name !== intent.subfolder,
        )
        .sort();
      fs.mkdirSync(sub, { recursive: true });
      for (const name of intent.files) {
        if (!safeName(name))
          throw Error(`"${name}" is not a file name Paraglide can move.`);
        const from = path.join(base, name);
        const to = path.join(sub, name);
        if (fs.existsSync(to) && !fs.existsSync(from)) continue;
        if (!fs.existsSync(from))
          throw Error(
            `${name} was not in ${intent.folder}, so I stopped before moving anything else.`,
          );
        if (fs.existsSync(to))
          throw Error(
            `${name} already exists in ${intent.subfolder}, so nothing was overwritten.`,
          );
        fs.renameSync(from, to);
      }
      // Postconditions, read back from disk.
      for (const name of intent.files) {
        if (
          !fs.existsSync(path.join(sub, name)) ||
          fs.existsSync(path.join(base, name))
        )
          throw Error(
            `Moved files could not be verified: ${name} is not only in ${intent.subfolder}.`,
          );
      }
      const othersAfter = fs
        .readdirSync(base)
        .filter((name) => name !== intent.subfolder)
        .sort();
      if (JSON.stringify(othersBefore) !== JSON.stringify(othersAfter))
        throw Error(
          "Other files in the folder changed unexpectedly; check the folder.",
        );
      await deps.showFolder?.(base).catch(() => {});
      return {
        message:
          `Done — created ${intent.subfolder} in ${intent.folder} and moved ${intent.files.join(" and ")} into it. Verified on disk; everything else was left alone.` +
          answer,
      };
    }
    case "weather": {
      const folder = deps.folders[intent.placeFolder];
      if (!folder || !safeName(intent.file))
        throw Error("That file name or place is not one Paraglide can use.");
      // Show the search, then read a structured forecast: the summary
      // numbers come from data, not from reading pixels.
      await deps
        .openUrl?.(
          "https://www.bing.com/search?q=" +
            encodeURIComponent(`${intent.place} weather tomorrow`),
        )
        .catch(() => {});
      const city = intent.place.split(",")[0].trim();
      const geo = await deps.fetchJson(
        "https://geocoding-api.open-meteo.com/v1/search?name=" +
          encodeURIComponent(city) +
          "&count=5&language=en&format=json",
      );
      const region = intent.place.split(",")[1]?.trim().toLowerCase();
      const place =
        geo?.results?.find(
          (entry) =>
            !region ||
            entry.admin1?.toLowerCase() === region ||
            entry.country?.toLowerCase() === region,
        ) || geo?.results?.[0];
      if (!place)
        throw Error(
          `I could not find ${intent.place} to check its weather, so nothing was saved.`,
        );
      const forecast = await deps.fetchJson(
        "https://api.open-meteo.com/v1/forecast?latitude=" +
          place.latitude +
          "&longitude=" +
          place.longitude +
          "&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max" +
          "&temperature_unit=fahrenheit&timezone=auto&forecast_days=2",
      );
      const daily = forecast?.daily;
      const high = daily?.temperature_2m_max?.[1];
      const low = daily?.temperature_2m_min?.[1];
      if (!Number.isFinite(high) || !Number.isFinite(low))
        throw Error(
          "The weather service did not return tomorrow's forecast, so nothing was saved.",
        );
      const rain = daily.precipitation_probability_max?.[1];
      const summary =
        `Tomorrow in ${intent.place}, expect ${weatherWords(daily.weather_code?.[1])} ` +
        `with a high of ${Math.round(high)}°F and a low of ${Math.round(low)}°F. ` +
        (Number.isFinite(rain)
          ? `The chance of precipitation is about ${Math.round(rain)}%.`
          : "No precipitation chance was reported.") +
        "\r\n";
      const file = path.join(folder, intent.file);
      await writeVerified(file, summary, [`high of ${Math.round(high)}°F`]);
      await deps.showTextFile?.(file).catch(() => {});
      return {
        message: `Done — ${summary.trim()} Saved as ${intent.file} on the ${intent.placeFolder} and verified.`,
      };
    }
    case "routine": {
      // Field-by-field on purpose: validateSchedule materializes
      // days: [0..6] onto stored daily schedules, so whole-object
      // comparisons would call an identical schedule "different".
      const same = (a, b) =>
        (a?.everyMinutes ?? null) === (b?.everyMinutes ?? null) &&
        (a?.dailyAt ?? null) === (b?.dailyAt ?? null);
      const existing = deps.routines.get(intent.name);
      if (
        existing &&
        (existing.request !== intent.request ||
          !same(existing.schedule, intent.schedule))
      )
        throw Error(
          `A routine named ${intent.name} already exists with a different request or time, so it was left unchanged.`,
        );
      const saved =
        existing ||
        deps.routines.add({
          name: intent.name,
          request: intent.request,
          schedule: intent.schedule,
        });
      // Postcondition: the store reads it back (routines.json on disk).
      const readBack = deps.routines.get(intent.name);
      if (
        !readBack ||
        readBack.request !== intent.request ||
        !same(readBack.schedule, intent.schedule) ||
        !fs.existsSync(deps.routines.file)
      )
        throw Error(
          `The routine ${intent.name} could not be verified after saving.`,
        );
      await deps.showRoutines?.().catch(() => {});
      return {
        message: `Done — routine ${intent.name} runs ${scheduleText(intent.schedule)}: "${saved.request}". Verified in Settings → Routines.`,
      };
    }

    case "localForm": {
      const folder = deps.folders[intent.place];
      if (!folder || !safeName(intent.file))
        throw Error("That form file or place is not one Paraglide can use.");
      const file = path.join(folder, intent.file);
      if (!fs.existsSync(file))
        throw Error(
          `I could not find ${intent.file} on the ${intent.place}, so nothing was filled.`,
        );
      const filled = await deps.fillLocalForm(file, intent.fields);
      for (const field of intent.fields)
        if (filled?.[field.name] !== field.value)
          throw Error(
            `Filled the form but could not verify "${field.name}" shows exactly what you gave. Nothing was submitted.`,
          );
      return {
        message:
          `Done — filled ${intent.fields.map((field) => field.name).join(", ")} in ${intent.file} exactly as given and verified each value. ` +
          "Nothing was submitted; the filled form is left visible in Edge.",
      };
    }
    case "theme": {
      await deps.openColors?.().catch(() => {});
      await delay(1200);
      for (const [index, mode] of intent.sequence.entries()) {
        deps.signal?.throwIfAborted();
        const verified = await deps.setTheme(mode);
        if (verified !== mode)
          throw Error(
            `Tried to switch the app mode to ${mode}, but Windows still reports ${verified || "an unknown mode"}.`,
          );
        // Hold an intermediate mode long enough to be seen (and for
        // other apps to repaint) before switching back.
        if (index < intent.sequence.length - 1) await delay(6000);
      }
      const end = intent.sequence.at(-1);
      return {
        message:
          intent.sequence.length > 1
            ? `Done — switched the app mode to ${intent.sequence[0]}, verified it, then back to ${end} and verified that too. Settings is open on Colors.`
            : `Done — the app mode is now ${end}, verified in Windows Settings → Personalization → Colors.`,
      };
    }
    default:
      throw Error("Unsupported day-to-day request.");
  }
}

module.exports = {
  parseDayToday,
  runDayToday,
  describe,
  writeVerified,
  routineName,
};
