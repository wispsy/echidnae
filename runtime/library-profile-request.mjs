import {compileProfileSource, verifyLibraries} from "./library-profiles.mjs";
import {qualifyLayout} from "./layout-qualification.mjs";
import {ModuleSession} from "./module-session.mjs";
import {compileSelectedModules, compileSourceModules} from "./source-modules.mjs";

export async function runLibraryProfileRequest(request) {
  let registry = null, session = null, stdout = "", response;
  let parked = 0;
  const collections = Object.create(null);
  try {
    const result = request.modules
      ? request.profile === undefined
        ? await compileSourceModules(request.modules, request.compileOptions)
        : await compileSelectedModules(request.modules, await verifyLibraries(request.profile, request.libraries),
          request.compileOptions)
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
      session.memory.collect = (roots, options) => {
        const kind = options?.cleanup ? "cleanup" : options?.probe ? "allocation" :
          options?.replacement ? "mutation" : options?.extraBytes !== undefined ? "lease" :
          roots?.length ? "value" : "roots";
        const measurements = collections[kind] ??= {count: 0, work: 0};
        const before = session.context.work ?? 0;
        try { return collect(roots, options); }
        finally {
          measurements.count++;
          measurements.work += (session.context.work ?? 0) - before;
        }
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
        steps: session.context.steps, work: session.context.work, collections,
        collectionWork: Object.values(collections).reduce((total, item) => total + item.work, 0),
      };
    }
  }
  return response;
}
