#!/usr/bin/env node
// paraglide-delegate: serve the loopback delegation API, or act as the
// dispatching agent (Jarvis/Muse) from a shell. Tokens come from the
// environment only — never argv, where other processes could read them.
const { serveFromEnv } = require("../app/delegate/server");
const { createClient } = require("../app/delegate/client");

const usage = `Usage: paraglide-delegate <command> [args]

  serve                          Start the loopback API (127.0.0.1 only).
                                 Needs PARAGLIDE_DELEGATE_TOKEN in the env.
  dispatch [--kind screen|form|draft|general] [--dry-run] [--wait]
           [--context <text>] <instruction…>
  status [task-id]               Queue counts, or one task as JSON.
  list [status]                  Recent tasks as JSON.
  cancel <task-id>
  outbox                         Pending help requests from Paraglide.
  answer <help-id> <answer…>     Answer one; its task resumes.
  help                           This text.

Environment: PARAGLIDE_DELEGATE_TOKEN[_FILE], PARAGLIDE_AGENT_TOKEN[_FILE],
PARAGLIDE_DELEGATE_PORT (default 47831), PARAGLIDE_DELEGATE_QUEUE (JSON file),
PARAGLIDE_DELEGATE_PROVIDER / PARAGLIDE_DELEGATE_MODEL (executor provider).
`;

async function main(argv = process.argv.slice(2), env = process.env) {
  const [command, ...rest] = argv;
  if (!command || command === "help" || command === "--help") {
    process.stdout.write(usage);
    return 0;
  }
  if (command === "serve") {
    const app = await serveFromEnv(env);
    process.stderr.write(
      `Paraglide delegation listening on http://127.0.0.1:${app.port}/v1 ` +
        "(loopback only, token required)\n",
    );
    await new Promise((resolve) => {
      process.once("SIGINT", resolve);
      process.once("SIGTERM", resolve);
    });
    await app.close();
    return 0;
  }
  const client = createClient({ env });
  const print = (value) =>
    process.stdout.write(JSON.stringify(value, null, 2) + "\n");
  if (command === "dispatch") {
    const task = { kind: "general" };
    const words = [];
    let wait = false;
    for (let i = 0; i < rest.length; i++) {
      if (rest[i] === "--kind") task.kind = rest[++i];
      else if (rest[i] === "--context") task.context = rest[++i];
      else if (rest[i] === "--dry-run") task.dryRun = true;
      else if (rest[i] === "--wait") wait = true;
      else words.push(rest[i]);
    }
    task.instruction = words.join(" ");
    if (!task.instruction) throw Error("dispatch needs an instruction.");
    const created = await client.dispatch(task);
    print(wait ? await client.wait(created.id) : created);
    return 0;
  }
  if (command === "status")
    return (
      print(rest[0] ? await client.task(rest[0]) : await client.status()),
      0
    );
  if (command === "list") return (print(await client.tasks(rest[0])), 0);
  if (command === "cancel") return (print(await client.cancel(rest[0])), 0);
  if (command === "outbox") return (print(await client.outbox()), 0);
  if (command === "answer")
    return (print(await client.answer(rest[0], rest.slice(1).join(" "))), 0);
  throw Error(`Unknown command ${command}. Run paraglide-delegate help.`);
}

if (require.main === module)
  main().then(
    (code) => process.exit(code),
    (error) => {
      process.stderr.write(error.message + "\n");
      process.exit(1);
    },
  );

module.exports = { main, usage };
