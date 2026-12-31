const test = require("node:test");
const assert = require("node:assert/strict");
const { router } = require("../app/gemini-wire");

// Regression: one malformed tool-call argument string used to throw out of
// read(), and gemini.js turns any read() throw into a fatal "Invalid Gemini
// Live message" that kills the whole OpenRouter Live session. A bad argument
// string now degrades just that call to no arguments, like an incomplete one.
test("a malformed tool-call argument does not kill the Live session", () => {
  const wire = router("key", "model", "");
  const done = (args) =>
    wire.read({
      type: "response.done",
      response: {
        status: "completed",
        output: [
          {
            type: "function_call",
            call_id: "c1",
            name: "desktop",
            status: "completed",
            arguments: args,
          },
        ],
      },
    });

  // Valid arguments still parse into the object the tool needs.
  assert.deepEqual(done('{"x":1,"y":2}').calls, [
    { id: "c1", name: "desktop", args: { x: 1, y: 2 } },
  ]);
  // Truncated / empty / non-JSON arguments degrade to null instead of throwing.
  for (const bad of ['{"x":', "", "not json", "{", "}"]) {
    assert.deepEqual(done(bad).calls, [
      { id: "c1", name: "desktop", args: null },
    ]);
  }
});
