// Clipboard memory: a short, private history of the text recently copied.
//
// Only text is kept (images and files stay in the OS clipboard, where they
// already are), and only what this person copies. The list lives in one
// private JSON file (0600, atomic replace via app/save-file.js) in a
// directory the caller chooses (the app's userData folder), newest copy
// first, and never leaves this computer. Unlike memory, the data is
// disposable: a file that fails to parse starts fresh instead of refusing
// to load, because a lost copy history is not a loss like forgotten facts.
//
// A poller in app/main.js calls poll() about every two seconds with an
// injected reader (Electron has no clipboard change event). The reader
// returns the text now on the clipboard, or null when there is nothing to
// record -- app/main.js skips Paraglide's own paste writes with the MARK
// type from app/paste.js. Consecutive duplicates of the newest entry are
// skipped, so restoring the clipboard after a paste never adds an entry.

const fs = require("node:fs");
const path = require("node:path");
const { saveFile } = require("./save-file");

const KEEP = 50;

function load(file) {
  let parsed;
  try {
    parsed = JSON.parse(fs.readFileSync(file, "utf8"));
  } catch {
    return []; // Missing or unreadable: history starts fresh.
  }
  return Array.isArray(parsed)
    ? parsed.filter((entry) => typeof entry === "string")
    : [];
}

class ClipboardHistory {
  constructor(directory, read) {
    if (!directory) throw Error("Clipboard history needs a directory.");
    this.file = path.join(directory, "clipboard-history.json");
    this.read = read;
    this.entries = load(this.file);
    this.polling = false;
  }
  // One poll. A hung or failing clipboard is skipped; the next poll tries
  // again. The guard keeps a stalled read from piling up behind the timer.
  async poll() {
    if (this.polling) return;
    this.polling = true;
    try {
      const text = await this.read();
      if (text != null) this.add(text);
    } catch {
      // This round recorded nothing.
    } finally {
      this.polling = false;
    }
  }
  add(text) {
    const value = String(text).replace(/\r\n/g, "\n");
    if (!value.trim() || value === this.entries[0]) return;
    this.entries.unshift(value);
    this.entries.length = Math.min(this.entries.length, KEEP);
    this.save();
  }
  save() {
    fs.mkdirSync(path.dirname(this.file), { recursive: true, mode: 0o700 });
    saveFile(this.file, JSON.stringify(this.entries, null, 2) + "\n");
  }
  latest() {
    return this.entries[0] ?? null;
  }
  list(limit = KEEP) {
    return this.entries.slice(0, limit);
  }
  search(query, limit = 10) {
    const needle = String(query).trim().toLowerCase();
    const found = needle
      ? this.entries.filter((entry) => entry.toLowerCase().includes(needle))
      : this.entries;
    return found.slice(0, limit);
  }
}

// The phrases that reach runLocalRequest (app/main.js), kept here so they
// can be tested without Electron. Returns {kind, query} or null; query is
// null when the person asked for the newest entry instead of a match.
const PASTE_SEARCH = [
  // "paste what I copied about invoices"
  /^(?:please\s+)?paste\s+(?:what|whatever|the\s+last\s+thing)\s+(?:i|you)\s+(?:just\s+)?copied\s+(?:about|with|containing|including)(?:\s+the\s+words?)?\s+(.+?)\??\.?$/i,
];
const PASTE = [
  // "paste what I copied" and its earlier/before/just/for-me variants
  /^(?:please\s+)?paste\s+(?:what|whatever)\s+(?:i|you)\s+(?:just\s+)?copied(?:\s+(?:earlier|before|already|for\s+me))?\??\.?$/i,
  // "paste the last thing I copied"
  /^paste\s+(?:the\s+)?(?:last|most\s+recent)\s+(?:thing\s+|text\s+)?(?:i\s+|you\s+)?copied(?:\s+for\s+me)?\??\.?$/i,
  // "paste my clipboard"
  /^(?:please\s+)?paste\s+(?:my|the)\s+(?:latest\s+|recent\s+)?clipboard(?:\s+(?:entry|item|text))?(?:\s+for\s+me)?\??\.?$/i,
];
const LIST_SEARCH = [
  // "what did I copy about invoices"
  /^(?:what|what's)\s+did\s+i\s+(?:just\s+)?cop(?:y|ied)\s+(?:about|with|containing|including)(?:\s+the\s+words?)?\s+(.+?)\??\.?$/i,
  // "clipboard history with invoices"
  /^(?:show\s+|display\s+)?(?:my\s+)?clipboard\s+history\s+(?:about|with|containing|including)(?:\s+the\s+words?)?\s+(.+?)\??\.?$/i,
];
const LIST = [
  /^(?:please\s+)?(?:(?:show|display|see)\s+)?(?:my\s+)?clipboard\s+history\??\.?$/i,
  /^(?:what|what's)\s+did\s+i\s+(?:just\s+)?cop(?:y|ied)(?:\s+(?:last|recently|lately))?\??\.?$/i,
  /^what\s+have\s+i\s+copied(?:\s+(?:recently|lately))?\??\.?$/i,
  /^(?:my\s+)?clipboard\??\.?$/i,
];

function clipboardCommand(input) {
  const text = input.trim();
  for (const pattern of PASTE_SEARCH) {
    const match = pattern.exec(text);
    if (match) return { kind: "paste", query: match[1].trim() };
  }
  for (const pattern of PASTE)
    if (pattern.test(text)) return { kind: "paste", query: null };
  for (const pattern of LIST_SEARCH) {
    const match = pattern.exec(text);
    if (match) return { kind: "list", query: match[1].trim() };
  }
  for (const pattern of LIST)
    if (pattern.test(text)) return { kind: "list", query: null };
  return null;
}

module.exports = { ClipboardHistory, clipboardCommand };
