const test = require("node:test");
const assert = require("node:assert/strict");
const { transcribeRetry } = require("../scripts/check-whisper");

// The exact shape local-services throws when a request hits its deadline.
const timeout = () =>
  Object.assign(Error("Local Whisper took more than 30 seconds."), {
    cause: Object.assign(Error("The operation was aborted."), {
      name: "TimeoutError",
    }),
  });

test("a timed-out transcription is retried once and succeeds", async () => {
  let calls = 0;
  const text = await transcribeRetry(
    async () => {
      calls++;
      if (calls === 1) throw timeout();
      return "…ask not what your country can do for you…";
    },
    "clip",
    fetch,
    new AbortController().signal,
    "en",
  );
  assert.match(text, /ask not/);
  assert.equal(calls, 2);
});

test("a failure that is not a timeout is not retried", async () => {
  let calls = 0;
  await assert.rejects(
    transcribeRetry(
      async () => {
        calls++;
        throw Error("Local speech recognition failed.");
      },
      "clip",
      fetch,
      new AbortController().signal,
      "en",
    ),
    /Local speech recognition failed/,
  );
  assert.equal(calls, 1);
});
