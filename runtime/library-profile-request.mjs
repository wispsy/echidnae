import {compileProfileSource} from "./library-profiles.mjs";
import {qualifyLayout} from "./layout-qualification.mjs";
import {ModuleSession} from "./module-session.mjs";
import {compileSourceModules} from "./source-modules.mjs";

export async function runLibraryProfileRequest(request) {
  let registry = null, session = null, stdout = "", response;
  let parked = 0, collectionWork = 0;
  try {
    const result = request.modules
      ? await compileSourceModules(request.modules, request.compileOptions)
      : await compileProfileSource(request.source, {profile: request.profile,
        libraries: request.libraries, host: request.host, ...request.compileOptions});
    registry = result.registry;
    session = new ModuleSession(registry, {memoryLimits: request.memoryLimits});
    if (request.layoutEntries) {
      const observations = await qualifyLayout(session, request.layoutEntries, request.options);
      response = {ok: true, ...observations};
      return response;
    }
    if (request.measureWork) {
      const collect = session.memory.collect.bind(session.memory);
      session.memory.collect = (...args) => {
        const before = session.context.work;
        try { return collect(...args); }
        finally { collectionWork += session.context.work - before; }
      };
    }
    const activation = session.start(request.options, text => { stdout += text; });
    if (request.quantum) {
      while (activation.advance(request.quantum).state === "parked") {
        session.memory.collect([], {cleanup: true});
        parked++;
      }
    } else {
      activation.drain();
    }
    response = {ok: true, stdout, library: result.library, compilation: result.compilations,
      stats: session.stats(), parked};
  } catch (error) {
    response = {ok: false, stdout, error: {type: error.name, code: error.code || "HOST", message: error.message,
      location: error.location || null, traceback: error.traceback || [],
      ...(error.notes ? {notes: error.notes} : {})}, stats: session?.stats() || null, parked};
  } finally {
    session?.close(); registry?.close();
    if (session) {
      response.closed = session.stats();
      if (request.measureWork) response.measurement = {
        steps: session.context.steps, work: session.context.work, collectionWork,
      };
    }
  }
  return response;
}
