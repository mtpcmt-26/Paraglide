// Serial worker: one delegated task at a time, because there is one screen,
// one pointer and one human approving batches. The executor is injected so
// tests use a mock and production uses app/delegate/executor.js, which runs
// the task through Paraglide's existing headless agent path (same model
// clients, batch validation and human approval as paraglide-cli).
const { envelope, helpQuestion } = require("./policy");

function createWorker({ queue, execute, onError = () => {} }) {
  let running = null; // { id, cancel }
  let pumping = false;

  async function run(task) {
    queue.updateTask(task.id, {
      status: "running",
      startedAt: new Date().toISOString(),
      error: null,
    });
    const controller = new AbortController();
    running = { id: task.id, cancel: () => controller.abort() };
    let timer;
    let timedOut = false;
    try {
      const result = await Promise.race([
        execute(queue.task(task.id), {
          signal: controller.signal,
          instruction: envelope(queue.task(task.id)),
          onEvent: (event) => queue.addEvent(task.id, event),
        }),
        new Promise((_, reject) => {
          timer = setTimeout(() => {
            timedOut = true;
            controller.abort();
            reject(Error(`Timed out after ${task.timeoutMs}ms.`));
          }, task.timeoutMs);
          timer.unref?.();
        }),
      ]);
      if (controller.signal.aborted)
        return queue.updateTask(task.id, {
          status: "cancelled",
          finishedAt: new Date().toISOString(),
        });
      const text = typeof result === "string" ? result : (result?.text ?? "");
      const question = helpQuestion(text);
      if (question) {
        // Paraglide asked the dispatcher for help instead of guessing. Park
        // the task; answering the outbox entry requeues it with the answer.
        const entry = queue.addHelp({
          question,
          context: task.instruction,
          taskId: task.id,
        });
        return queue.updateTask(task.id, {
          status: "waiting",
          result: text,
          helpId: entry.id,
        });
      }
      return queue.updateTask(task.id, {
        status: "done",
        result: text,
        finishedAt: new Date().toISOString(),
      });
    } catch (error) {
      // A timeout aborts the controller too, so aborted alone cannot tell a
      // timeout from a human cancel.
      const cancelled = !timedOut && controller.signal.aborted;
      return queue.updateTask(task.id, {
        status: cancelled ? "cancelled" : "failed",
        error: cancelled ? "Cancelled." : String(error?.message ?? error),
        finishedAt: new Date().toISOString(),
      });
    } finally {
      clearTimeout(timer);
      running = null;
    }
  }

  async function pump() {
    if (pumping) return;
    pumping = true;
    try {
      for (let task = queue.nextQueued(); task; task = queue.nextQueued())
        await run(task).catch(onError);
    } finally {
      pumping = false;
    }
  }

  return {
    // Fire-and-forget kick after a dispatch/answer; safe to call repeatedly.
    kick() {
      pump().catch(onError);
    },
    get busy() {
      return !!running;
    },
    get runningId() {
      return running?.id ?? null;
    },
    // Queued/waiting tasks cancel immediately; a running task is aborted and
    // its executor stops sending input after the step in progress.
    cancel(id) {
      const task = queue.task(id);
      if (!task) return null;
      if (running?.id === id) {
        running.cancel();
        return task;
      }
      if (["queued", "waiting"].includes(task.status))
        return queue.updateTask(id, {
          status: "cancelled",
          finishedAt: new Date().toISOString(),
        });
      return task;
    },
    // Answering a help request requeues its parked task with the answer.
    answerHelp(id, answer) {
      const entry = queue.answerHelp(id, answer);
      if (entry?.taskId) {
        const task = queue.task(entry.taskId);
        if (task?.status === "waiting") {
          queue.updateTask(task.id, {
            status: "queued",
            helpAnswer: answer,
            helpId: null,
          });
          this.kick();
        }
      }
      return entry;
    },
  };
}

module.exports = { createWorker };
