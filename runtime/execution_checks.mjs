// Test harness only; excluded from the pinned application asset closure.
import {compileSourceModules} from './source-modules.mjs';
import {compileProfileSource} from './library-profiles.mjs';
import {ModuleSession} from './module-session.mjs';
import {Execution} from './functions.mjs';

export async function runExecutionRequest(request) {
  let registry = null, session = null, stdout = '', response, compilation = null, boundaries = 0;
  let cancelled = false;
  try {
    const result = request.profile === undefined ?
      await compileSourceModules(request.modules, {entry: request.entry || 'app', ...request.compileOptions}) :
      await compileProfileSource(request.source, {profile: request.profile, libraries: request.libraries, ...request.compileOptions});
    registry = result.registry; compilation = result.compilations;
    session = new ModuleSession(registry, {memoryLimits: request.memoryLimits});
    const context = session.context;
    const options = request.cancelAfter === undefined ? request.options : {
      ...request.options, shouldCancel: () => cancelled,
    };
    context.begin(options || {}, text => { stdout += text; });
    try {
      const execution = Execution.modules(context);
      try {
        do {
          execution.advance(request.quantum || 1); boundaries++;
          if (request.parked && execution.state === 'paused') {
            execution.park();
            if (request.cancelAfter !== undefined && stdout === request.cancelAfter) cancelled = true;
          }
        } while (['paused', 'parked'].includes(execution.state));
      } finally { execution.close(); }
      const name = registry.entry;
      const exports = Object.fromEntries((request.exports || []).map(name => [name, session.read(name)]));
      response = {ok: true, stdout, receipt: {module: name, status: 'ready', bytecode_sha256: registry.record(name).bytecode.sha256},
        exports, compilation, steps: context.steps, work: context.work};
    } finally { context.finish(); }
    response.stats = session.stats();
  } catch (error) {
    response = {ok: false, stdout, compilation, error: {code: error.code || 'HOST', type: error.name,
      phase: error.phase || 'execute', message: error.message, location: error.location || null,
      traceback: error.traceback || [], ...(error.notes ? {notes: error.notes} : {}), context: error.context || null, cause: error.cause || null,
      suppressContext: error.suppressContext === true,
      ...(error.predecessor ? {predecessor: error.predecessor} : {}),
      ...(error.chain ? {chain: error.chain} : {})}, stats: session?.stats() || null,
      steps: session?.context.steps ?? 0, work: session?.context.work ?? 0};
  } finally {
    session?.close(); registry?.close();
    if (session) response.closed = session.stats();
  }
  return {...response, boundaries, transitions: {...session?.context.transitions}};
}
