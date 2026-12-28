const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { parseDayToday, runDayToday, routineName } = require("../app/daytoday");
const { Routines } = require("../app/agent/routines");

function temp() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "paraglide-daytoday-"));
  const folders = {
    desktop: path.join(root, "Desktop"),
    documents: path.join(root, "Documents"),
    downloads: path.join(root, "Downloads"),
  };
  for (const folder of Object.values(folders))
    fs.mkdirSync(folder, { recursive: true });
  return { root, folders };
}
const deps = (folders, extra = {}) => ({
  folders,
  delay: async () => {},
  frontApp: () => null,
  processRunning: async () => false,
  openApp: async () => {},
  showTextFile: async () => {},
  showFolder: async () => {},
  openUrl: async () => {},
  ...extra,
});

test("open Paint parses with trailing wait/stop sentences", () => {
  const intent = parseDayToday(
    "Open Microsoft Paint. Wait until the Paint window is visible, then stop. Do not draw, save, or close anything else.",
  );
  assert.equal(intent.kind, "open");
  assert.equal(intent.app, "paint");
  assert.equal(parseDayToday("Open Paint and draw a cat"), null);
});

test("open is only done after the app is observed", async () => {
  const { folders } = temp();
  const intent = parseDayToday("Open Microsoft Paint");
  await assert.rejects(runDayToday(intent, deps(folders)), /could not confirm/);
  const ok = await runDayToday(
    intent,
    deps(folders, { frontApp: () => ({ id: "mspaint.exe" }) }),
  );
  assert.match(ok.message, /is open/);
});

test("exact note and email draft keep the address and newlines", async () => {
  const { folders } = temp();
  const note = parseDayToday(
    "Open a new blank Windows Notepad note. Type exactly: Reminder: buy milk tomorrow morning. Then save it as DayToday-Note.txt on the Desktop with Ctrl+S.",
  );
  await runDayToday(note, deps(folders));
  assert.equal(
    fs.readFileSync(path.join(folders.desktop, "DayToday-Note.txt"), "utf8"),
    "Reminder: buy milk tomorrow morning.\r\n",
  );
  const draft = parseDayToday(
    "Write an email DRAFT in a new blank Notepad (do not send anything): To: test@example.com, Subject: DayToday test draft, body: Hi, this is a harmless draft. It must not be sent. Save it as DayToday-EmailDraft.txt on the Desktop with Ctrl+S.",
  );
  const result = await runDayToday(draft, deps(folders));
  const saved = fs.readFileSync(
    path.join(folders.desktop, "DayToday-EmailDraft.txt"),
    "utf8",
  );
  assert.match(
    saved,
    /^To: test@example\.com\r\nSubject: DayToday test draft\r\n\r\nHi,/,
  );
  assert.match(result.message, /Nothing was sent/);
  // A different existing file is never silently overwritten.
  fs.writeFileSync(path.join(folders.desktop, "DayToday-Note.txt"), "mine");
  await assert.rejects(runDayToday(note, deps(folders)), /already exists/);
});

test("organise moves named files, verifies, and answers from disk", async () => {
  const { folders } = temp();
  const base = path.join(folders.desktop, "DayTodayTest");
  fs.mkdirSync(base);
  fs.writeFileSync(
    path.join(base, "notes-a.txt"),
    "Shopping list: banana, oats.",
  );
  fs.writeFileSync(path.join(base, "notes-b.txt"), "Meeting notes.");
  fs.writeFileSync(path.join(base, "readme.md"), "# harmless");
  const intent = parseDayToday(
    "Organize the harmless test folder DayTodayTest on the Desktop: create a subfolder named Text inside it, move notes-a.txt and notes-b.txt into Text, leave readme.md where it is. Also tell me which file mentions banana. Do not delete anything.",
  );
  const result = await runDayToday(intent, deps(folders));
  assert.ok(fs.existsSync(path.join(base, "Text", "notes-a.txt")));
  assert.ok(fs.existsSync(path.join(base, "Text", "notes-b.txt")));
  assert.ok(fs.existsSync(path.join(base, "readme.md")));
  assert.match(result.message, /notes-a\.txt mentions banana/);
});

test("weather summary is saved from forecast data and read back", async () => {
  const { folders } = temp();
  const intent = parseDayToday(
    "Use Microsoft Edge to search the web for the Jacksonville, Florida weather tomorrow. Read the result, then open a new blank Notepad and type a two-sentence summary including tomorrow's expected high temperature. Save it as DayToday-Web.txt on the Desktop with Ctrl+S.",
  );
  assert.equal(intent.place, "Jacksonville, Florida");
  const fetchJson = async (url) =>
    url.includes("geocoding")
      ? { results: [{ latitude: 30.3, longitude: -81.6, admin1: "Florida" }] }
      : {
          daily: {
            weather_code: [0, 2],
            temperature_2m_max: [65, 70.4],
            temperature_2m_min: [45, 48.2],
            precipitation_probability_max: [0, 10],
          },
        };
  const result = await runDayToday(intent, deps(folders, { fetchJson }));
  const saved = fs.readFileSync(
    path.join(folders.desktop, "DayToday-Web.txt"),
    "utf8",
  );
  assert.match(saved, /high of 70°F and a low of 48°F/);
  assert.match(result.message, /verified/);
});

test("routine creation writes routines.json and is idempotent", async () => {
  const { root, folders } = temp();
  const routines = new Routines(root);
  const intent = parseDayToday(
    "Create a Paraglide routine named daytoday-test that runs daily at 09:00 with the request: Remind me about the DayToday test. Leave the routine visible in Settings when done.",
  );
  const shown = [];
  const run = () =>
    runDayToday(
      intent,
      deps(folders, { routines, showRoutines: async () => shown.push(1) }),
    );
  await run();
  await run();
  const saved = JSON.parse(
    fs.readFileSync(path.join(root, "routines.json"), "utf8"),
  );
  assert.equal(saved.routines["daytoday-test"].schedule.dailyAt, "09:00");
  assert.equal(shown.length, 2);
});

test("theme sequence verifies every flip", async () => {
  const { folders } = temp();
  const intent = parseDayToday(
    "Open Windows Settings to Personalization, Colors. Switch the app mode from Light to Dark, wait a few seconds, then switch it back to Light so it ends exactly as it started. Leave Settings open on the Colors page.",
  );
  assert.deepEqual(intent.sequence, ["dark", "light"]);
  const flips = [];
  const result = await runDayToday(
    intent,
    deps(folders, {
      openColors: async () => {},
      setTheme: async (mode) => {
        flips.push(mode);
        return mode;
      },
    }),
  );
  assert.deepEqual(flips, ["dark", "light"]);
  assert.match(result.message, /verified/);
  await assert.rejects(
    runDayToday(
      parseDayToday(
        "Open Windows Settings to Personalization, Colors. Click the Choose your mode dropdown that says Light and select Dark.",
      ),
      deps(folders, {
        openColors: async () => {},
        setTheme: async () => "light",
      }),
    ),
    /still reports light/,
  );
});

test("local form fills exactly and never submits", async () => {
  const { folders } = temp();
  fs.writeFileSync(
    path.join(folders.desktop, "DayToday-Form.html"),
    "<form></form>",
  );
  const intent = parseDayToday(
    "Open the local file DayToday-Form.html from the Desktop in Microsoft Edge. Fill the form: Full name = Test User, Email = test@example.com, Message = This is a harmless day-to-day test. Do NOT click submit or send anything; leave the filled form visible.",
  );
  assert.deepEqual(intent.fields, [
    { name: "Full name", value: "Test User" },
    { name: "Email", value: "test@example.com" },
    { name: "Message", value: "This is a harmless day-to-day test." },
  ]);
  const result = await runDayToday(
    intent,
    deps(folders, {
      fillLocalForm: async (file, fields) =>
        Object.fromEntries(fields.map((field) => [field.name, field.value])),
    }),
  );
  assert.match(result.message, /Nothing was submitted/);
  await assert.rejects(
    runDayToday(
      intent,
      deps(folders, { fillLocalForm: async () => ({ "Full name": "Wrong" }) }),
    ),
    /could not verify/,
  );
  // A form that wants submission, or a credential field, is not
  // filled automatically.
  assert.equal(
    parseDayToday(
      "Open the local file DayToday-Form.html from the Desktop in Microsoft Edge. Fill the form: Full name = Test User. Then submit it.",
    ),
    null,
  );
  assert.equal(
    parseDayToday(
      "Open the local file DayToday-Form.html from the Desktop in Microsoft Edge. Fill the form: Password = hunter2. Do NOT click submit.",
    ),
    null,
  );
});

test("unparsed requests fall through to the model", () => {
  assert.equal(parseDayToday("What is the weather tomorrow?"), null);
});

test("talking without the word routine proposes a saved routine", () => {
  // Natural-language front door: an interval plus an optional condition.
  const interval = parseDayToday(
    "check my screen every half hour and tell me if there's an error",
  );
  assert.equal(interval.kind, "routine");
  assert.equal(interval.proposal, true);
  assert.equal(interval.schedule.everyMinutes, 30);
  assert.equal(interval.condition, "there's an error");
  assert.equal(interval.name, routineName(interval.request));
  // A daily request without the word "routine" proposes too.
  const daily = parseDayToday("summarize my unread email daily at 9 am");
  assert.equal(daily.proposal, true);
  assert.deepEqual(daily.schedule, { dailyAt: "09:00" });
  assert.equal(daily.condition, undefined);
  // Questions go to the model, and declined proposals do not re-propose.
  assert.equal(
    parseDayToday("should I check my screen every half hour?"),
    null,
  );
  assert.equal(
    parseDayToday("check my screen every half hour", { skipRoutine: true }),
    null,
  );
  // Explicit "create a routine" wording is not a proposal.
  const explicit = parseDayToday(
    "Create a Paraglide routine named check-screen that runs every 30 minutes with the request: check my screen. Leave the routine visible in Settings when done.",
  );
  assert.equal(explicit.proposal, undefined);
});

test("routineName makes a kebab-case name from the first two words", () => {
  assert.equal(routineName("Summarize my unread email"), "summarize-my");
  assert.equal(routineName("Check my email!"), "check-my");
  assert.equal(routineName(""), "routine");
  assert.equal(routineName("123 urgent"), "routine");
});

test("open Khan Academy and explicit domains parse as site opens", async () => {
  assert.deepEqual(parseDayToday("Open Khan Academy"), {
    kind: "site",
    label: "Khan Academy",
    url: "https://www.khanacademy.org",
  });
  assert.equal(
    parseDayToday("open up khanacademy.org").url,
    "https://khanacademy.org",
  );
  assert.equal(parseDayToday("open example.com and buy something"), null);
  const { folders } = temp();
  const ok = await runDayToday(
    parseDayToday("Open Khan Academy"),
    deps(folders, {
      openUrl: async () => {},
      frontApp: () => ({ id: "msedge.exe" }),
    }),
  );
  assert.match(ok.message, /Khan Academy is open/);
});
