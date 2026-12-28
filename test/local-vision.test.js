const test = require("node:test");
const assert = require("node:assert/strict");
const LocalVision = require("../app/local-vision");
const { trouble } = require("../app/trouble");
const { longPause } = require("../app/commands");
const { translate } = require("../app/i18n");

const ok = (data) => ({ ok: true, json: async () => data });
const studioInfo = () =>
  ok({
    data: [
      {
        id: "Qwen 4+test",
        owned_by: "monstarx-studio",
        capabilities: { vision: true },
      },
    ],
  });

function setup(overrides = {}, request) {
  const errors = [];
  const done = [];
  const client = new LocalVision(
    null,
    {
      provider: "studio",
      model: "Qwen 4+test",
      preferences: "",
      arm() {},
      cancel() {},
      status() {},
      frame: async () => "data:image/jpeg;base64,YWJj",
      act: async () => {},
      done: (text) => done.push(text),
      error: (text) => errors.push(text),
      ...overrides,
    },
    request,
  );
  return { client, errors, done };
}

test("LocalVision surfaces clean errors for JSON null and non-JSON 200 responses", async () => {
  for (const [label, response, expected] of [
    ["null json", ok(null), /Missing local model response/],
    [
      "invalid json",
      {
        ok: true,
        json: async () => {
          throw new SyntaxError("Unexpected token <");
        },
      },
      /Invalid local model response/,
    ],
  ]) {
    const { client, errors, done } = setup({}, async (url) =>
      url.endsWith("/v1/models") ? studioInfo() : response,
    );
    await client.ask("describe");
    assert.equal(errors.length, 1, label);
    assert.match(errors[0], expected, label);
    assert.deepEqual(done, []);
  }
});

test("a seeded local conversation continues and is saved back", async () => {
  const saved = [];
  const { client, done } = setup(
    {
      history: [{ role: "user", content: "earlier" }],
      persist: (history) => saved.push(history),
    },
    async (url) =>
      url.endsWith("/v1/models")
        ? studioInfo()
        : ok({ choices: [{ message: { content: "A banana." } }] }),
  );
  await client.ask("explain that answer");
  assert.deepEqual(saved.at(-1), [
    { role: "user", content: "earlier" },
    { role: "user", content: "explain that answer" },
    { role: "assistant", content: "A banana." },
  ]);
  assert.deepEqual(done, ["A banana."]);
});

test("the bar explains when Ollama answered but the model cannot see", async () => {
  const { client, errors } = setup(
    { provider: "ollama", model: "test", frame: assert.fail },
    async () => ok({ capabilities: ["completion"] }),
  );
  await client.ask("Describe this window");
  assert.match(errors[0], /vision support/);
  for (const locale of ["en", "ko", "zh-Hans", "zh-Hant"]) {
    const tr = (text, values) => translate(locale, text, values);
    const options = { connection: "ollama", platform: "win32", tr };
    const page = trouble(errors[0], options);
    assert.equal(page.text, tr(errors[0]));
    if (locale !== "en") assert.notEqual(page.text, errors[0]);
    assert.equal(page.right.act, "setup:ai");
    const other = trouble(errors[0] + " Extra details", options);
    assert.equal(other.id, "server");
    assert.doesNotMatch(other.text, /Extra details/);
  }
});

test("LocalVision explains a local model timeout instead of the abort message", async () => {
  const { client, errors, done } = setup({}, async (url) => {
    if (url.endsWith("/v1/models")) return studioInfo();
    throw new DOMException(
      "The operation was aborted due to timeout",
      "TimeoutError",
    );
  });
  await client.ask("describe");
  assert.equal(errors.length, 1);
  assert.match(errors[0], /local model took more than 300 seconds/);
  assert.deepEqual(done, []);
});

for (const provider of ["ollama", "studio"]) {
  test(
    provider + " reports a timeout while reading a typed reply",
    async (t) => {
      const deadline = new AbortController();
      const timeout = AbortSignal.timeout;
      t.mock.method(AbortSignal, "timeout", (ms) =>
        ms === 300000 ? deadline.signal : timeout(ms),
      );
      let requestSignal;
      const { client, errors, done } = setup(
        { provider, model: provider === "studio" ? "Qwen 4+test" : "test" },
        async (url, options) => {
          if (url.endsWith("/v1/models")) return studioInfo();
          if (url.endsWith("/api/show"))
            return ok({ capabilities: ["vision"] });
          requestSignal = options.signal;
          return {
            ok: true,
            async json() {
              // The body reader can throw AbortError even when the combined
              // request signal still carries the original timeout reason.
              deadline.abort(new DOMException("deadline", "TimeoutError"));
              throw new DOMException("aborted", "AbortError");
            },
          };
        },
      );
      await client.ask("Describe this page");
      assert.equal(requestSignal.reason, deadline.signal.reason);
      assert.equal(errors.length, 1);
      assert.match(errors[0], /local model took more than 300 seconds/);
      const tr = (text, values) => translate("en", text, values);
      const options = { connection: provider, platform: "win32", tr };
      const page = trouble(errors[0], options);
      assert.equal(page.text, errors[0]);
      assert.equal(page.left.act, "setup:ai");
      assert.equal(page.right.act, "retry");
      // The main process remembers the untranslated template for localized errors.
      const original = errors[0].replace("300", "{seconds}");
      const translated = translate("ko", original, { seconds: 300 });
      const localized = trouble(translated, {
        ...options,
        original,
        tr: (text, values) => translate("ko", text, values),
      });
      assert.equal(localized.text, translated);
      assert.equal(trouble(errors[0] + " Extra details", options).id, "server");
      assert.equal(trouble("fetch failed", options).id, "server");
      assert.deepEqual(done, []);
    },
  );
}

for (const phase of ["headers", "body"]) {
  test(
    "an expired local model reply cannot move the pointer after late " + phase,
    async (t) => {
      const deadline = new AbortController();
      const timeout = AbortSignal.timeout;
      t.mock.method(AbortSignal, "timeout", (ms) =>
        ms === 300000 ? deadline.signal : timeout(ms),
      );
      const expire = () =>
        deadline.abort(new DOMException("deadline", "TimeoutError"));
      const actions = [];
      let calls = 0,
        reads = 0;
      const { client, errors, done } = setup(
        {
          provider: "ollama",
          model: "test",
          act: (steps) => actions.push(...steps),
        },
        async (url) => {
          if (url.endsWith("/api/show"))
            return ok({ capabilities: ["vision"] });
          // The one timeout retry looks for a faster installed model;
          // there is none here, so it retries the same model smaller.
          if (url.endsWith("/api/tags")) return ok({ models: [] });
          calls++;
          if (phase === "headers") expire();
          return {
            ok: true,
            async json() {
              reads++;
              if (phase === "body") expire();
              const steps = [
                { action: "move", x: 200, y: 300, effect: "none" },
              ];
              return {
                message: { content: JSON.stringify({ answer: "", steps }) },
              };
            },
          };
        },
      );
      await client.ask("Move the mouse");
      assert.deepEqual(actions, []);
      // The expired reply plus its one smaller retry, both expired.
      assert.equal(calls, 2);
      assert.equal(reads, phase === "headers" ? 0 : 1);
      assert.deepEqual(done, []);
      assert.match(errors[0], /local model took more than 300 seconds/);
    },
  );
}

test("LocalVision accepts completed replies with or without a stop reason", async () => {
  const message = { content: "[120,190]" };
  for (const reply of [
    { message, done: true, done_reason: "stop" },
    { message, done: true },
    { choices: [{ message, finish_reason: "stop" }] },
    { choices: [{ message }] },
  ]) {
    const provider = reply.choices ? "studio" : "ollama";
    const { client } = setup({ provider }, async () => ok(reply));
    const result = await client.complete(
      [],
      true,
      new AbortController().signal,
    );
    assert.equal(result, message.content);
  }
});

test("LocalVision ignores parseable steps when generation stopped early", async () => {
  const message = {
    content: JSON.stringify({
      answer: "",
      steps: [{ action: "scroll", effect: "none", dy: 90 }],
    }),
  };
  for (const reply of [
    { message, done: false },
    { message, done: true, done_reason: "length" },
    { choices: [{ message, finish_reason: "length" }] },
    { choices: [{ message, finish_reason: null }] },
    { choices: [{ message, finish_reason: "content_filter" }] },
  ]) {
    const actions = [];
    let frames = 0;
    const { client, errors, done } = setup(
      {
        ...(reply.choices ? {} : { provider: "ollama", model: "test" }),
        frame: async () => {
          frames++;
          return "data:image/jpeg;base64,YWJj";
        },
        act: async (steps) => actions.push(steps),
      },
      async (url) => {
        if (url.endsWith("/v1/models")) return studioInfo();
        if (url.endsWith("/api/show")) return ok({ capabilities: ["vision"] });
        return frames === 1 ? ok(reply) : ok(null);
      },
    );
    await client.ask("show more");
    assert.deepEqual(actions, []);
    assert.equal(frames, 1);
    assert.deepEqual(done, []);
    assert.deepEqual(errors, [
      "The local model stopped before finishing its reply.",
    ]);
  }
});

test("LocalVision rejects missing or malformed screen frames cleanly", async () => {
  for (const badFrame of [null, "", "not-a-data-url"]) {
    const { client, errors } = setup(
      {
        provider: "ollama",
        model: "qwen3-vl:2b-instruct",
        frame: async () => badFrame,
      },
      async (url) => {
        if (url.endsWith("/api/show")) return ok({ capabilities: ["vision"] });
        assert.fail("should not call /api/chat without a valid screen image");
      },
    );
    await client.ask("describe");
    assert.equal(errors.length, 1);
    assert.match(errors[0], /Missing screen image/);
  }
});

test("closed LocalVision client ignores ask, audio, and repeated fail calls", async () => {
  let requests = 0;
  const { client, errors } = setup({}, async () => {
    requests++;
    return studioInfo();
  });
  client.close();
  await client.ask("describe");
  for (let i = 0; i < 20; i++) client.audio(Buffer.alloc(640, 20));
  client.fail("late error");
  assert.equal(requests, 0);
  assert.deepEqual(errors, []);
});

test("LocalVision gives the model one retry when Paraglide rejects its steps", async () => {
  const replies = [
    {
      answer: "",
      steps: [{ action: "open", effect: "none", text: "YouTube" }],
    },
    { answer: "", steps: [{ action: "open", effect: "none", text: "Safari" }] },
    { answer: "Opened", steps: [] },
  ];
  const prompts = [];
  const acted = [];
  const { client, errors, done } = setup(
    {
      provider: "ollama",
      model: "qwen3-vl:2b-instruct",
      act: async (steps) => acted.push(steps),
    },
    async (url, init) => {
      if (url.endsWith("/api/show")) return ok({ capabilities: ["vision"] });
      const { messages } = JSON.parse(init.body);
      prompts.push(messages.at(-1).content);
      return ok({ message: { content: JSON.stringify(replies.shift()) } });
    },
  );
  await client.ask("open youtube");
  assert.deepEqual(errors, []);
  assert.deepEqual(done, ["Opened"]);
  assert.deepEqual(acted, [
    [{ action: "open", effect: "none", text: "browser" }],
  ]);
  assert.match(
    prompts[1],
    /rejected those steps before running them: Unsupported app/,
  );
});

test("LocalVision ends the turn on a dry-run preview instead of repeating it", async () => {
  const { dryRunPreview } = require("../app/paraglide");
  let rounds = 0;
  const { client, errors, done } = setup(
    {
      provider: "ollama",
      model: "qwen3-vl:2b-instruct",
      act: async (steps) => dryRunPreview(steps),
    },
    async (url) => {
      if (url.endsWith("/api/show")) return ok({ capabilities: ["vision"] });
      rounds++;
      return ok({
        message: {
          content: JSON.stringify({
            answer: "",
            steps: [
              { action: "click", x: 150, y: 180, effect: "none" },
              { action: "type", text: "Test User", effect: "none" },
            ],
          }),
        },
      });
    },
  );
  await client.ask("fill the form");
  assert.equal(rounds, 1);
  assert.deepEqual(errors, []);
  assert.equal(done.length, 1);
  assert.match(done[0], /Dry run: nothing was clicked or typed/);
  assert.match(done[0], /type "Test User"/);
});

test("LocalVision stops after a second rejected batch without acting", async () => {
  const acted = [];
  const { client, errors } = setup(
    {
      provider: "ollama",
      model: "qwen3-vl:2b-instruct",
      act: async (steps) => acted.push(steps),
    },
    async (url) => {
      if (url.endsWith("/api/show")) return ok({ capabilities: ["vision"] });
      return ok({
        message: {
          content: JSON.stringify({
            answer: "",
            steps: [{ action: "open", effect: "none", text: "YouTube" }],
          }),
        },
      });
    },
  );
  await client.ask("open youtube");
  assert.deepEqual(acted, []);
  assert.deepEqual(errors, ["Unsupported app"]);
});

test("LocalVision keeps a cancelled turn silent and translates timeouts", async () => {
  const timedOut = async (url) => {
    if (url.endsWith("/v1/models")) return studioInfo();
    throw new DOMException(
      "The operation was aborted due to timeout",
      "TimeoutError",
    );
  };
  const { translate } = require("../app/i18n");
  const zh = setup(
    { tr: (text, values) => translate("zh-Hans", text, values) },
    timedOut,
  );
  await zh.client.ask("describe");
  assert.deepEqual(zh.errors, [
    "本地模型超过 300 秒未回复。请换用更小的模型或缩短请求。",
  ]);

  const { client, errors, done } = setup({}, async (url, options) => {
    if (url.endsWith("/v1/models")) return studioInfo();
    client.interrupt();
    assert.equal(options.signal.aborted, true);
    return timedOut(url);
  });
  await client.ask("describe");
  assert.deepEqual(errors, []);
  assert.deepEqual(done, []);
});

// The private model on this computer, with scripted replies and no server.
function onDevice(replies, overrides) {
  const requests = [];
  const actions = [];
  const { client, errors, done } = setup(
    {
      provider: "here",
      model: "qwen3-vl-2b",
      server: async () => "http://127.0.0.1:1/secret",
      act: async (steps) => void actions.push(...steps),
      ...overrides,
    },
    async (url, options) => {
      requests.push({ url, ...JSON.parse(options.body) });
      const content = replies.shift();
      assert.notEqual(content, undefined, "One request too many");
      return ok({
        choices: [
          {
            finish_reason: "stop",
            message: {
              content:
                typeof content === "string" ? content : JSON.stringify(content),
            },
          },
        ],
      });
    },
  );
  return { client, errors, done, requests, actions };
}

test("a question to the private model is answered and can never click", async () => {
  // Even a reply that looks like an action stays words on the screen.
  const click = '{"steps":[{"action":"click","x":500,"y":500}]}';
  const { client, errors, done, requests, actions } = onDevice([
    { kind: "answer" },
    click,
  ]);
  await client.ask("Where did I go over budget?");
  assert.deepEqual(errors, []);
  assert.deepEqual(done, [click]);
  assert.deepEqual(actions, []);
  // Sorting the words doesn't need a picture. Answering does.
  const pictures = requests.map((r) =>
    JSON.stringify(r.messages).includes("image_url"),
  );
  assert.deepEqual(pictures, [false, true]);
  assert(requests.every((r) => r.url.startsWith("http://127.0.0.1:1/secret/")));
});

test("the private model learns from examples what it should do and what it should explain", async () => {
  const { client, errors, requests, actions } = onDevice([
    { kind: "do" },
    { steps: [{ action: "click", x: 155, y: 927, effect: "none" }] },
    { answer: "Done" },
  ]);
  await client.ask("Pause the video");
  assert.deepEqual(errors, []);
  assert.equal(actions.length, 1);
  const [sorting, task] = requests;
  const { kind } = sorting.response_format.json_schema.schema.properties;
  // Only the last message is what the person said.
  const [rules, ...examples] = sorting.messages.slice(0, -1);
  assert.deepEqual(sorting.messages.at(-1), {
    role: "user",
    content: "Pause the video",
  });
  assert.equal(rules.role, "system");
  const shown = examples.filter(({ role }) => role === "assistant");
  assert.equal(shown.length, examples.length / 2);
  assert.deepEqual(
    new Set(shown.map(({ content }) => JSON.parse(content).kind)),
    new Set(kind.enum),
  );
  // The examples must not look like earlier requests once it acts.
  assert(!JSON.stringify(task.messages).includes(examples[0].content));
});

test("a computer that reads a picture slowly gets smaller ones from then on", async (t) => {
  const frame = "data:image/jpeg;base64,b2s=";
  const less = "data:image/jpeg;base64,bGVzcw==";
  let clock = 0;
  let pause;
  t.mock.method(performance, "now", () => (clock += pause));
  // The connection closes when nobody uses it. The computer stays the same.
  const pace = {};
  const ask = async (seconds, replies, overrides) => {
    pause = seconds * 1000;
    const { client, requests, errors } = onDevice(replies, {
      frame: async () => frame,
      pace,
      smaller: (picture) => {
        assert.equal(picture, frame);
        return less;
      },
      ...overrides,
    });
    await client.ask("Where did I go over budget?");
    client.close();
    const pictures = requests.flatMap(({ messages }) =>
      messages.flatMap(({ content }) =>
        Array.isArray(content) ? [content[0].image_url.url] : [],
      ),
    );
    return { pictures, errors };
  };
  const question = [{ kind: "answer" }, "In December."];
  const scroll = { steps: [{ action: "scroll", dy: 600, effect: "none" }] };
  const task = [{ kind: "do" }, scroll, { answer: "Done" }];
  assert.deepEqual((await ask(29, question.slice())).pictures, [frame]);
  assert.deepEqual((await ask(29, task.slice())).pictures, [frame, frame]);
  // Sorting the words takes just as long here, but has no picture.
  assert.deepEqual((await ask(31, question.slice())).pictures, [frame]);
  assert.deepEqual((await ask(1, question.slice())).pictures, [less]);
  assert.deepEqual((await ask(1, task.slice())).pictures, [less, less]);
  delete pace.slow;
  assert.deepEqual((await ask(31, task.slice())).pictures, [frame, less]);
});

test("the next picture is smaller after the private model ran out of time", async (t) => {
  let clock = 0;
  t.mock.method(performance, "now", () => (clock += 120000));
  const pace = {};
  const { client } = setup(
    {
      provider: "here",
      model: "qwen3-vl-2b",
      server: async () => "http://127.0.0.1:1",
      pace,
      smaller: (picture) => picture,
    },
    async (_, options) => {
      if (options.body.includes("image_url"))
        throw new DOMException("The operation timed out", "TimeoutError");
      const message = { content: '{"kind":"answer"}' };
      return ok({ choices: [{ finish_reason: "stop", message }] });
    },
  );
  await client.ask("Where did I go over budget?");
  assert.equal(pace.slow, true);
});

test("the private model never repeats a click, or claims that it worked", async () => {
  const step = {
    steps: [{ action: "click", x: 500, y: 500, effect: "none" }],
  };
  const { client, errors, done, actions } = onDevice([
    { kind: "do" },
    step,
    { steps: [{ ...step.steps[0], x: 510, y: 495 }] },
  ]);
  await client.ask("Open the Share menu");
  assert.deepEqual(errors, []);
  assert.equal(actions.length, 1);
  assert.match(done[0], /can’t tell if it’s finished/);
});

test("the private model looks again after every step", async () => {
  const add = { action: "click", x: 64, y: 252, effect: "none" };
  const { client, requests } = onDevice([
    { kind: "task" },
    { steps: [add] },
    { answer: "Done" },
  ]);
  await client.ask("Add bananas to my cart");
  // Its server only accepts one step, so a list can't hold the same click twice.
  const [, steps] = requests[1].response_format.json_schema.schema.anyOf;
  assert.equal(steps.properties.steps.maxItems, 1);
});

test("the private model stops when it goes back and forth", async () => {
  const click = (x) => ({ action: "click", x, y: 225, effect: "none" });
  const say = { action: "type", text: "The draft is ready.", effect: "none" };
  for (const [one, two] of [
    [click(938), click(905)],
    [say, click(957)],
  ]) {
    const near = two.x ? { ...two, x: two.x + 9 } : two;
    const { client, errors, done, actions } = onDevice([
      { kind: "task" },
      ...[one, two, one, near].map((step) => ({ steps: [step] })),
    ]);
    await client.ask("Make Chrome my default browser");
    assert.deepEqual(errors, []);
    assert.deepEqual(actions, [one, two, one]);
    assert.match(done[0], /can’t tell if it’s finished/);
  }
});

test("the private model can press a key or scroll a few times", async () => {
  const tab = { action: "press", text: "tab", effect: "none" };
  const down = { action: "scroll", dy: 600, effect: "none" };
  for (const step of [tab, down])
    for (const [times, end] of [
      [3, /^Done$/],
      [5, /^Done$/],
      [6, /can’t tell if it’s finished/],
    ]) {
      const { client, errors, done, actions } = onDevice([
        { kind: "task" },
        ...Array(times).fill({ steps: [step] }),
        { answer: "Done" },
      ]);
      await client.ask("Go on");
      assert.deepEqual(errors, []);
      assert.deepEqual(actions, Array(Math.min(times, 5)).fill(step));
      assert.match(done[0], end);
    }
});

test("waiting doesn't let the private model repeat a click", async () => {
  const add = { action: "click", x: 64, y: 252, effect: "none" };
  const wait = { action: "wait", effect: "none" };
  const { client, errors, done, actions } = onDevice([
    { kind: "task" },
    ...[add, wait, wait, add].map((step) => ({ steps: [step] })),
  ]);
  await client.ask("Add bananas to my cart");
  assert.deepEqual(errors, []);
  assert.deepEqual(
    actions.map(({ action }) => action),
    ["click", "wait", "wait"],
  );
  assert.match(done[0], /can’t tell if it’s finished/);
});

test("the private model may come back to a button when something else changed", async () => {
  const step = (x) => ({ action: "click", x, y: 225, effect: "none" });
  const path = [100, 500, 100, 800].map(step);
  const { client, errors, done, actions } = onDevice([
    { kind: "task" },
    ...path.map((step) => ({ steps: [step] })),
    { answer: "Done" },
  ]);
  await client.ask("Turn on both options");
  assert.deepEqual(errors, []);
  assert.deepEqual(actions, path);
  assert.deepEqual(done, ["Done"]);
});

test("the private model may choose a click again that wasn't sent", async () => {
  const reply = {
    steps: [{ action: "click", x: 500, y: 500, effect: "none" }],
  };
  const sent = [];
  let calls = 0;
  const { client, errors, done } = onDevice(
    [{ kind: "do" }, reply, reply, reply],
    {
      observe: async () => "",
      bind: () => {
        const unsent = ++calls === 1;
        return Object.assign(
          async (steps) => {
            if (unsent) return "It was not sent.";
            sent.push(steps);
          },
          { unsent: () => unsent },
        );
      },
    },
  );
  await client.ask("Open the Share menu");
  assert.deepEqual(errors, []);
  assert.equal(sent.length, 1);
  assert.match(done[0], /can’t tell if it’s finished/);
});

test("a rejected plan cannot erase the private model's last click", async () => {
  const step = { action: "click", x: 510, y: 312, effect: "none" };
  const { client, actions, done, errors } = onDevice([
    { kind: "do" },
    { steps: [step] },
    { steps: [{ action: "open", text: "unlisted-app", effect: "none" }] },
    { steps: [step] },
  ]);
  await client.ask("Show the sharing panel");
  assert.deepEqual(errors, []);
  assert.deepEqual(actions, [step]);
  assert.match(done[0], /can’t tell if it’s finished/);
});

test("the private model finishes when it says so", async () => {
  const { client, done, actions } = onDevice([
    { kind: "do" },
    { steps: [{ action: "scroll", dy: 600, effect: "none" }] },
    { answer: "Done" },
  ]);
  await client.ask("Go down a bit on this page");
  assert.equal(actions.length, 1);
  assert.deepEqual(done, ["Done"]);
});

test("Stop during private model startup skips sorting and leaves the next turn alone", async () => {
  const startup = Promise.withResolvers();
  let starts = 0;
  const { client, requests, actions, done, errors } = onDevice(
    [{ kind: "answer" }, "A blank editor."],
    {
      server: () => {
        starts++;
        return startup.promise;
      },
    },
  );
  const first = client.ask("Open the Share menu");
  client.interrupt();
  startup.resolve("http://127.0.0.1:1/secret");
  await first;
  assert.equal(starts, 1);
  assert.deepEqual(requests, []);
  await client.ask("Describe this window");
  assert.deepEqual(done, ["A blank editor."]);
  assert.deepEqual(actions, []);
  assert.deepEqual(errors, []);
});

test("stopping the private model while it sorts prevents everything after it", async () => {
  const { client, requests, actions, done, errors } = onDevice([
    { kind: "do" },
  ]);
  const request = client.request;
  client.request = (...args) => {
    const reply = request(...args);
    client.close();
    return reply;
  };
  await client.ask("Open the Share menu");
  assert.equal(requests.length, 1);
  assert.deepEqual(actions, []);
  assert.deepEqual(done, []);
  assert.deepEqual(errors, []);
});

test("the on-device schema allows references only with sharing, and compares fresh refs by position", async () => {
  const select = (ref) => [{ action: "click_control", ref, effect: "none" }];
  for (const shared of [true, false]) {
    const sent = [];
    const { client, requests, actions, done, errors } = onDevice(
      [
        { kind: "do" },
        { steps: select("c111111111111-1") },
        { steps: select("c222222222222-1") },
      ],
      {
        controlRefs: shared,
        observe: async () => (shared ? "Latest control" : ""),
        bind: () =>
          Object.assign(async (steps) => sent.push(steps), {
            forComparison: () => [
              { action: "click", effect: "none", x: 50, y: 200 },
            ],
          }),
      },
    );
    await client.ask("Open the Share menu");
    const schema = requests[1].response_format.json_schema.schema;
    assert.equal(JSON.stringify(schema).includes("click_control"), shared);
    assert.deepEqual(actions, []);
    assert.deepEqual(sent, shared ? [select("c111111111111-1")] : []);
    if (shared) {
      assert.deepEqual(errors, []);
      assert.match(done[0], /can’t tell if it’s finished/);
    } else {
      assert.deepEqual(errors, ["Unsupported action"]);
      assert.equal(
        requests.length,
        2,
        "a rejected ref cannot trigger a replan",
      );
    }
  }
});

test("a model in Studio pauses after 20 rounds instead of calling it a failure", async () => {
  let calls = 0;
  const acted = [];
  const { client, errors } = setup(
    { act: async (steps) => void acted.push(steps) },
    async (url) => {
      if (url.endsWith("/v1/models")) return studioInfo();
      const steps = [{ action: "click", effect: "none", x: ++calls, y: 5 }];
      return ok({
        choices: [
          { message: { content: JSON.stringify({ answer: "", steps }) } },
        ],
      });
    },
  );
  await client.ask("Play the game");
  assert.equal(acted.length, 20);
  assert.deepEqual(errors, [longPause]);
});

test("local vision timeout defaults to 300s, on-device 120s, and clamps overrides", () => {
  const { visionTimeout, fallbackCandidates, shrink } = LocalVision;
  assert.equal(visionTimeout("ollama", {}, {}), 300000);
  assert.equal(visionTimeout("studio", {}, {}), 300000);
  assert.equal(visionTimeout("here", {}, {}), 120000);
  assert.equal(
    visionTimeout(
      "ollama",
      {},
      { PARAGLIDE_LOCAL_VISION_TIMEOUT_SECONDS: "45" },
    ),
    45000,
  );
  assert.equal(visionTimeout("ollama", { visionTimeoutMs: 1 }, {}), 30000);
  assert.equal(
    visionTimeout("ollama", { visionTimeoutMs: 99999999 }, {}),
    900000,
  );
  assert.equal(
    visionTimeout("ollama", { visionTimeoutMs: "soon" }, {}),
    300000,
  );
  // Faster installed models, in order, never one as big as the primary.
  const primary = "huihui_ai/Qwen4-abliterated:35b-a3b-UD-Q4_K_M";
  assert.deepEqual(
    fallbackCandidates(
      [
        primary,
        "qwen3.5:9b",
        "qwen3-vl:4b-instruct",
        "qwen3-vl:2b-instruct",
        "llama3:70b",
      ],
      primary,
    ),
    ["qwen3-vl:2b-instruct", "qwen3.5:9b", "qwen3-vl:4b-instruct"],
  );
  assert.deepEqual(
    fallbackCandidates(["qwen3-vl:2b-instruct"], "qwen3-vl:2b-instruct"),
    [],
  );
  // A configured fallback is the only candidate, and must be installed.
  assert.deepEqual(
    fallbackCandidates(
      ["qwen3-vl:2b-instruct", "qwen35:9b"],
      primary,
      "qwen35:9b",
    ),
    ["qwen35:9b"],
  );
  assert.deepEqual(
    fallbackCandidates(["qwen3-vl:2b-instruct"], primary, "missing:2b"),
    [],
  );
  // No Electron and no caller shrinker: the capture goes as-is, and a
  // broken shrinker can never replace it with garbage.
  const frame = "data:image/jpeg;base64,YWJj";
  assert.equal(shrink(frame, 1280, 72), frame);
  assert.equal(
    shrink(frame, 1280, 72, () => "nope"),
    frame,
  );
  assert.equal(
    shrink(frame, 768, 60, (picture, edge, quality) => {
      assert.equal(picture, frame);
      assert.deepEqual([edge, quality], [768, 60]);
      return "data:image/jpeg;base64,c21hbGw=";
    }),
    "data:image/jpeg;base64,c21hbGw=",
  );
});

test("a large Ollama model is warmed once, kept alive, context-pinned, and sent capped frames", async () => {
  const calls = [];
  const edges = [];
  const replies = [
    {
      answer: "",
      steps: [
        { action: "click", x: 400, y: 300, effect: "none" },
        { action: "type", text: "Ada", effect: "none" },
      ],
    },
    { answer: "Done", steps: [] },
  ];
  const acted = [];
  const { client, errors, done } = setup(
    {
      provider: "ollama",
      model: "huihui_ai/Qwen4-abliterated:35b-a3b-UD-Q4_K_M",
      smaller: (frame, edge, quality) => {
        edges.push([edge, quality]);
        return "data:image/jpeg;base64,c21hbGw=";
      },
      act: async (steps) => acted.push(steps),
    },
    async (url, init) => {
      if (url.endsWith("/api/show")) return ok({ capabilities: ["vision"] });
      calls.push([url.split("/").at(-1), JSON.parse(init.body)]);
      if (url.endsWith("/api/generate")) return ok({ done: true });
      return ok({
        message: { content: JSON.stringify(replies.shift()) },
        done: true,
        done_reason: "stop",
      });
    },
  );
  await client.ask("fill the name field with Ada");
  assert.deepEqual(errors, []);
  assert.deepEqual(done, ["Done"]);
  // Click and type landed in one batch, so one slow look filled the field.
  assert.equal(acted[0].length, 2);
  assert.deepEqual(
    calls.map(([kind]) => kind),
    ["generate", "chat", "chat"],
  );
  const [, warm] = calls[0];
  assert.equal(warm.keep_alive, "30m");
  assert.equal(warm.options.num_ctx, 8192);
  for (const [, body] of calls.slice(1)) {
    assert.equal(body.keep_alive, "30m");
    assert.equal(body.options.num_ctx, 8192);
    assert.equal(body.think, false);
    assert.deepEqual(body.messages.at(-1).images, ["c21hbGw="]);
  }
  // Both rounds captured identical bytes, so the capped frame is
  // encoded once and reused instead of re-shrunk.
  assert.deepEqual(edges, [[1280, 72]]);
});

test("a timed-out step retries once smaller on a faster installed model, submit still gated", async (t) => {
  const timeouts = [];
  const timeout = AbortSignal.timeout;
  t.mock.method(AbortSignal, "timeout", (ms) => {
    timeouts.push(ms);
    return timeout(ms);
  });
  const primary = "huihui_ai/Qwen4-abliterated:35b-a3b-UD-Q4_K_M";
  const chats = [];
  const edges = [];
  const notices = [];
  const acted = [];
  let chat = 0;
  const { client, errors, done } = setup(
    {
      provider: "ollama",
      model: primary,
      notice: (text) => notices.push(text),
      smaller: (frame, edge, quality) => {
        edges.push([edge, quality]);
        return "data:image/jpeg;base64,c21hbGw=";
      },
      act: async (steps) => acted.push(steps),
    },
    async (url, init) => {
      if (url.endsWith("/api/show")) return ok({ capabilities: ["vision"] });
      if (url.endsWith("/api/generate")) return ok({ done: true });
      if (url.endsWith("/api/tags"))
        return ok({
          models: [
            { name: primary },
            { name: "qwen3.5:9b" },
            { name: "qwen3-vl:2b-instruct" },
          ],
        });
      chats.push(JSON.parse(init.body));
      chat++;
      if (chat === 1)
        throw new DOMException("The operation timed out", "TimeoutError");
      const reply =
        chat === 2
          ? {
              answer: "",
              steps: [{ action: "click", x: 500, y: 900, effect: "send" }],
            }
          : { answer: "Done", steps: [] };
      return ok({
        message: { content: JSON.stringify(reply) },
        done: true,
        done_reason: "stop",
      });
    },
  );
  await client.ask("fill the form and submit it");
  assert.deepEqual(errors, []);
  assert.deepEqual(done, ["Done"]);
  // The fallback's Submit reaches the same act/review path, effect intact.
  assert.deepEqual(acted, [
    [{ action: "click", x: 500, y: 900, effect: "send" }],
  ]);
  assert.deepEqual(
    chats.map(({ model }) => model),
    [primary, "qwen3-vl:2b-instruct", "qwen3-vl:2b-instruct"],
  );
  assert.equal(client.fallbackUsed, "qwen3-vl:2b-instruct");
  assert.match(notices[0], /timed out.*qwen3-vl:2b-instruct/);
  // Full screen capped, retry much smaller, later rounds a tier down.
  assert.deepEqual(edges, [
    [1280, 72],
    [768, 60],
    [1024, 68],
  ]);
  assert.ok(timeouts.includes(300000), "primary budget");
  assert.ok(timeouts.includes(120000), "fallback budget");
});

test("timeout retry can be kept on the same model, and Stop prevents any retry", async () => {
  let tags = 0;
  let chat = 0;
  const same = setup(
    {
      provider: "ollama",
      model: "qwen3-vl:4b-instruct",
      visionFallback: false,
    },
    async (url) => {
      if (url.endsWith("/api/show")) return ok({ capabilities: ["vision"] });
      if (url.endsWith("/api/tags")) {
        tags++;
        return ok({ models: [{ name: "qwen3-vl:2b-instruct" }] });
      }
      if (++chat === 1)
        throw new DOMException("The operation timed out", "TimeoutError");
      return ok({
        message: {
          content: JSON.stringify({ answer: "Done", steps: [] }),
        },
        done: true,
        done_reason: "stop",
      });
    },
  );
  await same.client.ask("describe");
  assert.deepEqual(same.done, ["Done"]);
  assert.equal(tags, 0);
  assert.equal(same.client.model, "qwen3-vl:4b-instruct");

  let calls = 0;
  const stopped = setup(
    { provider: "ollama", model: "qwen3-vl:4b-instruct" },
    async (url) => {
      if (url.endsWith("/api/show")) return ok({ capabilities: ["vision"] });
      calls++;
      stopped.client.interrupt();
      throw new DOMException("The operation timed out", "TimeoutError");
    },
  );
  await stopped.client.ask("describe");
  assert.equal(calls, 1, "no fallback lookup or retry after Stop");
  assert.deepEqual(stopped.errors, []);
  assert.deepEqual(stopped.done, []);
});

test("Ollama form steps can zoom for grounding when the desktop offers it", async () => {
  let body;
  let replies = 0;
  const { client, errors, done } = setup(
    {
      provider: "ollama",
      model: "qwen3-vl:2b-instruct",
      zoom: async () => {
        throw Error("not used");
      },
    },
    async (url, init) => {
      if (url.endsWith("/api/show")) return ok({ capabilities: ["vision"] });
      body = JSON.parse(init.body);
      replies += 1;
      return ok({
        message: {
          content: JSON.stringify(
            replies === 1
              ? {
                  answer: "",
                  steps: [{ action: "click", x: 500, y: 500, effect: "none" }],
                }
              : { answer: "Done", steps: [] },
          ),
        },
        done: true,
        done_reason: "stop",
      });
    },
  );
  await client.ask("fill the form");
  assert.deepEqual(errors, []);
  assert.deepEqual(done, ["Done"]);
  const actions = body.format.properties.steps.items.properties.action.enum;
  assert.ok(actions.includes("zoom"));
  assert.match(body.messages[0].content, /zoom alone first/);
  assert.match(body.messages[0].content, /same steps list/);
});
test("a Done claim with no step run is sent back, then reported honestly", async () => {
  let replies = 0;
  const { client, errors, done } = setup(
    { provider: "ollama", model: "qwen3-vl:2b-instruct" },
    async (url) => {
      if (url.endsWith("/api/show")) return ok({ capabilities: ["vision"] });
      replies += 1;
      return ok({
        message: {
          content: JSON.stringify({
            answer: "Done — moved the files. notes-a.txt mentions banana.",
            steps: [],
          }),
        },
        done: true,
        done_reason: "stop",
      });
    },
  );
  await client.ask("organize the folder and move the files");
  assert.equal(replies, 2, "one correction round, no loop");
  assert.deepEqual(done, []);
  assert.match(errors[0], /could not do that, so nothing was changed/);
});
