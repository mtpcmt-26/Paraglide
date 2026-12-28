// Production executor: run a delegated task through Paraglide's existing
// headless agent path (app/headless/cli.js createSession), so delegation
// inherits the same model clients, whole-batch validation, target binding
// and target binding as paraglide-cli. Approval is headless by default:
// the loopback dispatch token is the authorization for ordinary
// click/type batches (there is no terminal to ask on Windows, and the
// person may be away), while Submit/Send/Pay/Delete/Run/Agree steps
// still stop for the human (see headlessApprover). Set
// PARAGLIDE_DELEGATE_HEADLESS_APPROVAL=0 to restore terminal approval.
// Dry-run tasks are previewed batch by batch and send no input at all.
function createExecutor({
  env = process.env,
  provider: providerId = env.PARAGLIDE_DELEGATE_PROVIDER,
  model = env.PARAGLIDE_DELEGATE_MODEL,
  createSession,
  selectProvider,
  takeProviderEnvironment,
  refreshEnvironment,
  headlessApproval = !/^(?:0|false|no)$/i.test(
    String(env.PARAGLIDE_DELEGATE_HEADLESS_APPROVAL ?? ""),
  ),
} = {}) {
  // Required lazily so importing the server/queue never loads model clients
  // or desktop drivers (tests inject a mock executor instead).
  const cli = () => require("../headless/cli");
  let settings = null;
  let environment = null;

  return async function execute(task, { signal, instruction, onEvent }) {
    settings ??= (
      takeProviderEnvironment ?? require("../providers").takeProviderEnvironment
    )(env);
    // A key set with setx after this process launched is not in its
    // environment; re-read the Windows user registry key per task so
    // delegation detects it without a restart (app/provider-env.js).
    environment ??=
      refreshEnvironment ??
      require("../provider-env").createProviderEnvironment(settings);
    await environment.refresh({ force: true }).catch(() => []);
    // Out of the box with no cloud key, delegation runs on the local
    // Ollama floor instead of failing "no provider configured". An
    // explicit provider or a set NVIDIA key still wins; OpenRouter
    // is never picked silently.
    const chosen =
      providerId || (settings.NVIDIA_API_KEY ? undefined : "ollama");
    let provider;
    try {
      provider = (selectProvider ?? cli().selectProvider)(
        { provider: chosen, model },
        settings,
      );
    } catch (error) {
      // No provider configured is a task failure with a clear reason, not a
      // server crash; built-in local commands still run without a model.
      if (!error.unconfigured) throw error;
      provider = { missing: error };
    }
    const session = (createSession ?? cli().createSession)({
      provider,
      emit: onEvent,
      dryRun: task.policy.dryRun,
      ...(headlessApproval
        ? { approve: require("../headless/approve").headlessApprover() }
        : {}),
    });
    const abort = () => session.cancel();
    if (signal.aborted) abort();
    else signal.addEventListener("abort", abort, { once: true });
    try {
      const result = await session.run(instruction);
      if (!result.ok) throw Error(result.message);
      return { text: result.text };
    } finally {
      signal.removeEventListener("abort", abort);
      await session.close();
    }
  };
}

module.exports = { createExecutor };
