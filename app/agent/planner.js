// Standalone plan -> execute -> verify loop.
//
// The desktop executor already verifies what it can on screen and refuses
// to replay input when an outcome is uncertain (app/controls/guard.js).
// This loop is the layer above it: a plan is only "done" when every step
// was executed AND its verify step passed with evidence. Retries are
// capped, and an uncertain outcome is never retried automatically --
// repeating a click or a command whose effect nobody saw is how agents
// send things twice.

const DEFAULT_RETRY_CAP = 2; // retries after the first attempt
const MAX_STEPS = 50;

function normalizePlan(plan) {
  const steps = Array.isArray(plan) ? plan : plan?.steps;
  if (!Array.isArray(steps) || !steps.length || steps.length > MAX_STEPS)
    throw Error(`A plan needs 1-${MAX_STEPS} steps.`);
  const ids = new Set();
  return steps.map((step, index) => {
    if (!step || typeof step !== "object")
      throw Error(`Plan step ${index + 1} is not an object.`);
    const id = String(step.id || `step-${index + 1}`);
    if (ids.has(id)) throw Error(`Duplicate plan step id: ${id}`);
    ids.add(id);
    if (!step.title && !step.tool)
      throw Error(`Plan step ${id} needs a title or a tool.`);
    return {
      // Executor data passes through (the GUI runs step.steps as desktop
      // actions); the normalized fields below win over anything sent.
      ...step,
      id,
      title: String(step.title || step.tool),
      tool: step.tool || null,
      args: step.args ?? null,
      // A step may declare how it will be checked. Without a verify
      // description (and a verify function at run time) the loop reports
      // "unverified" and stops instead of claiming success.
      verify: step.verify ? String(step.verify) : null,
      retryable: step.retryable !== false,
    };
  });
}

const uncertain = (value) =>
  !!value && (value.uncertain === true || value.unverified === true);

// runPlan(plan, { execute, verify, retryCap, signal, onEvent })
//   execute(step, attempt) -> result (throw {retryable:false} or
//     {uncertain:true} to forbid a retry)
//   verify(step, result, attempt) -> true | { ok, evidence } | false
// Returns { status: "done"|"failed"|"unverified"|"stopped", steps: [...] }.
async function runPlan(plan, options = {}) {
  const { execute, verify, signal, onEvent } = options;
  if (typeof execute !== "function")
    throw Error("runPlan needs an execute(step, attempt) function.");
  const retryCap =
    options.retryCap == null ? DEFAULT_RETRY_CAP : options.retryCap;
  if (!Number.isInteger(retryCap) || retryCap < 0 || retryCap > 5)
    throw Error("retryCap must be a whole number from 0 to 5.");
  const steps = normalizePlan(plan);
  const report = [];
  const emit = (event) => onEvent?.(event);

  for (const step of steps) {
    let attempts = 0;
    for (;;) {
      if (signal?.aborted) {
        report.push({
          id: step.id,
          title: step.title,
          status: "stopped",
          attempts,
        });
        return { status: "stopped", steps: report };
      }
      attempts += 1;
      emit({ type: "execute", step: step.id, attempt: attempts });
      let result;
      try {
        result = await execute(step, attempts);
      } catch (error) {
        const mayRetry =
          step.retryable &&
          error?.retryable !== false &&
          !uncertain(error) &&
          attempts <= retryCap &&
          !signal?.aborted;
        emit({ type: "error", step: step.id, attempt: attempts, mayRetry });
        if (mayRetry) continue;
        report.push({
          id: step.id,
          title: step.title,
          status: uncertain(error) ? "unverified" : "failed",
          attempts,
          error: String(error?.message || error),
        });
        return {
          status: uncertain(error) ? "unverified" : "failed",
          steps: report,
        };
      }
      if (uncertain(result)) {
        // It ran, but nobody saw the effect. Never retry, never claim done.
        report.push({
          id: step.id,
          title: step.title,
          status: "unverified",
          attempts,
          evidence: result.evidence || null,
        });
        return { status: "unverified", steps: report };
      }
      if (!step.verify || typeof verify !== "function") {
        report.push({
          id: step.id,
          title: step.title,
          status: "unverified",
          attempts,
          evidence: null,
        });
        return { status: "unverified", steps: report };
      }
      emit({ type: "verify", step: step.id, attempt: attempts });
      let verdict;
      try {
        verdict = await verify(step, result, attempts);
      } catch (error) {
        verdict = { ok: false, evidence: String(error?.message || error) };
      }
      const ok = verdict === true || verdict?.ok === true;
      const evidence =
        verdict && typeof verdict === "object"
          ? verdict.evidence || null
          : null;
      if (ok) {
        report.push({
          id: step.id,
          title: step.title,
          status: "done",
          attempts,
          evidence,
        });
        break;
      }
      const mayRetry =
        step.retryable && attempts <= retryCap && !signal?.aborted;
      emit({
        type: "verify-failed",
        step: step.id,
        attempt: attempts,
        mayRetry,
      });
      if (!mayRetry) {
        report.push({
          id: step.id,
          title: step.title,
          status: "failed",
          attempts,
          evidence,
        });
        return { status: "failed", steps: report };
      }
    }
  }
  return { status: "done", steps: report };
}

// Turn a form into a plan: one verified step per field, values only from
// the caller (never invented), credential/payment fields handed back to
// the person, and a final confirmation step that is not retryable.
const credentialField =
  /password|passcode|one[- ]?time|otp|verification code|card number|cvv|cvc|pin\b/i;
function formFillPlan(fields) {
  if (!Array.isArray(fields) || !fields.length)
    throw Error("formFillPlan needs at least one field.");
  const steps = fields.map((field, index) => {
    const name = String(field?.name || "").trim();
    if (!name) throw Error(`Form field ${index + 1} needs a name.`);
    if (credentialField.test(name) || field.credential)
      return {
        id: `field-${index + 1}`,
        title: `Hand "${name}" to the user (credential field)`,
        tool: "form.hand-to-user",
        args: { name },
        verify: `The user filled "${name}" themselves`,
        retryable: false,
      };
    if (typeof field.value !== "string" || !field.value)
      throw Error(
        `No value given for "${name}". Paraglide never invents form values; ask the user.`,
      );
    return {
      id: `field-${index + 1}`,
      title: `Fill "${name}"`,
      tool: field.select ? "browser.select" : "browser.type",
      args: { name, text: field.value },
      verify: `"${name}" shows the value that was entered`,
    };
  });
  steps.push({
    id: "confirm-submit",
    title: "Summarise the filled form and ask before submitting",
    tool: "form.confirm-submit",
    args: { fields: fields.map((field) => String(field.name)) },
    verify: "The user confirmed the summary before any Submit/Send/Pay",
    retryable: false,
  });
  return { steps };
}

// The trail is the tool result the model gets back: what actually happened,
// step by step, so it can carry on from the steps that ran instead of
// assuming the whole plan did.
function planTrail({ status, steps }) {
  const lines = steps.map(
    (step, index) =>
      `${index + 1}. ${step.title}: ${step.status}` +
      (step.attempts > 1 ? ` after ${step.attempts} attempts` : "") +
      (step.error
        ? ` — ${step.error}`
        : step.evidence
          ? ` — ${step.evidence}`
          : ""),
  );
  return [`Plan ${status}.`, ...lines].join("\n");
}

module.exports = {
  runPlan,
  normalizePlan,
  formFillPlan,
  planTrail,
  DEFAULT_RETRY_CAP,
};
